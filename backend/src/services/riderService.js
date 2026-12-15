const crypto = require('node:crypto');
const { pool } = require('../database/pool');
const riderModel = require('../models/riderModel');
const shopModel = require('../models/shopModel');
const { encryptDeliveryCode } = require('./deliveryCodeEncryption');
const { verifyDeliveryTicketToken } = require('./deliveryTicket');

async function setAvailability(riderId, online) {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    await riderModel.ensureRiderProfile(client, riderId);
    await riderModel.findRiderProfileForUpdate(client, riderId);
    if (!online && (await riderModel.hasActiveDelivery(client, riderId))) {
      await client.query('ROLLBACK');
      return { kind: 'active_delivery' };
    }

    const availability = await riderModel.setAvailability(
      client,
      riderId,
      online ? 'online' : 'offline',
    );
    await client.query('COMMIT');
    return { kind: 'updated', availability };
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }
}

async function claimDeliveryJob({
  jobId,
  riderId,
  idempotencyKey,
  shareLocation,
}) {
  if (!shareLocation) return { kind: 'location_consent_required' };

  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const existing = await riderModel.findClaimByIdempotencyKey(
      client,
      idempotencyKey,
    );
    if (existing) {
      await client.query('COMMIT');
      return existing.rider_user_id === riderId && existing.id === jobId
        ? {
            kind: 'claimed',
            deliveryJob: { id: jobId, status: existing.status },
          }
        : { kind: 'conflict' };
    }

    await riderModel.ensureRiderProfile(client, riderId);
    const profile = await riderModel.findRiderProfileForUpdate(
      client,
      riderId,
    );
    const retry = await riderModel.findClaimByIdempotencyKey(
      client,
      idempotencyKey,
    );
    if (retry) {
      await client.query('COMMIT');
      return retry.rider_user_id === riderId && retry.id === jobId
        ? {
            kind: 'claimed',
            deliveryJob: { id: jobId, status: retry.status },
          }
        : { kind: 'conflict' };
    }
    if (profile?.availability_status !== 'online') {
      await client.query('ROLLBACK');
      return { kind: 'offline' };
    }
    if (await riderModel.hasActiveDelivery(client, riderId)) {
      await client.query('ROLLBACK');
      return { kind: 'active_delivery' };
    }

    const code = String(crypto.randomInt(100000, 1000000));
    const codeHash = crypto.createHash('sha256').update(code).digest('hex');
    const deliveryJob = await riderModel.claimAvailableJob(client, {
      jobId,
      riderId,
      key: idempotencyKey,
      codeHash,
      codeCiphertext: encryptDeliveryCode(code),
      shareLocation,
    });
    await client.query('COMMIT');
    return deliveryJob
      ? { kind: 'claimed', deliveryJob }
      : { kind: 'conflict' };
  } catch (error) {
    await client.query('ROLLBACK');
    if (
      error.code === '23505' &&
      [
        'delivery_claim_key_idx',
        'delivery_jobs_one_active_per_rider_idx',
      ].includes(error.constraint)
    ) {
      return { kind: 'conflict' };
    }
    throw error;
  } finally {
    client.release();
  }
}

async function recordLocation(jobId, riderId, location) {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const job = await riderModel.findLocationJobForUpdate(
      client,
      jobId,
      riderId,
    );
    if (
      !job ||
      !['claimed', 'picked_up', 'delivering'].includes(job.status)
    ) {
      await client.query('ROLLBACK');
      return { kind: 'inactive' };
    }
    if (!job.location_sharing_consent_at) {
      await client.query('ROLLBACK');
      return { kind: 'not_consented' };
    }
    if (job.rate_limited) {
      await client.query('ROLLBACK');
      return { kind: 'rate_limited' };
    }

    await riderModel.insertLocation(
      client,
      jobId,
      riderId,
      location,
    );
    await client.query(
      'DELETE FROM delivery_locations WHERE expires_at <= now()',
    );
    await client.query('COMMIT');
    return { kind: 'recorded' };
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }
}

async function updateLocationConsent(jobId, riderId, sharing) {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const job = await riderModel.findLocationJobForUpdate(
      client,
      jobId,
      riderId,
    );
    if (
      !job ||
      !['claimed', 'picked_up', 'delivering'].includes(job.status)
    ) {
      await client.query('ROLLBACK');
      return { kind: 'inactive' };
    }

    await riderModel.setLocationConsent(client, jobId, riderId, sharing);
    await client.query('COMMIT');
    return { kind: 'updated', sharing };
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }
}

async function completeDelivery(jobId, riderId, code) {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const job = await riderModel.findActiveJobForUpdate(
      client,
      jobId,
      riderId,
    );
    if (!job || !['claimed', 'picked_up', 'delivering'].includes(job.status)) {
      await client.query('ROLLBACK');
      return { kind: 'inactive' };
    }
    if (job.payment_status !== 'paid') {
      await client.query('ROLLBACK');
      return { kind: 'payment_required' };
    }
    if (!job.ticket_validated_at) {
      await client.query('ROLLBACK');
      return { kind: 'ticket_required' };
    }
    if (
      !job.delivery_code_hash ||
      !job.delivery_code_expires_at ||
      job.failed_attempt_count >= 5 ||
      new Date(job.delivery_code_expires_at) <= new Date()
    ) {
      await client.query('ROLLBACK');
      return { kind: 'locked' };
    }

    const suppliedHash = crypto.createHash('sha256').update(code).digest('hex');
    if (
      !crypto.timingSafeEqual(
        Buffer.from(suppliedHash),
        Buffer.from(job.delivery_code_hash),
      )
    ) {
      await riderModel.incrementCodeFailures(client, jobId);
      await client.query('COMMIT');
      return { kind: 'invalid_code' };
    }

    if (BigInt(job.rider_payout_kobo) > 0n) {
      await riderModel.ensureLedgerAccount(client, riderId);
      await riderModel.findLedgerAccountForUpdate(client, riderId);
      await riderModel.addEarning(
        client,
        riderId,
        jobId,
        job.rider_payout_kobo,
      );
    }
    if (job.shop_id && job.subtotal_kobo && BigInt(job.subtotal_kobo) > 0n) {
      await shopModel.creditOrderEarning(client, {
        shopId: job.shop_id,
        orderId: job.order_id,
        amountKobo: job.subtotal_kobo,
      });
    }
    await riderModel.completeJob(client, jobId);
    await riderModel.markOrderDelivered(client, {
      orderId: job.order_id,
      previousStatus: job.order_status,
      riderId,
    });
    await client.query('COMMIT');
    return { kind: 'completed' };
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }
}

async function validateDeliveryTicket(jobId, riderId, token) {
  const ticket = verifyDeliveryTicketToken(token, jobId);
  if (!ticket) return { kind: 'invalid_ticket' };

  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const job = await riderModel.findDeliveryTicketForUpdate(
      client,
      jobId,
      riderId,
    );
    if (!job || !['claimed', 'picked_up', 'delivering'].includes(job.status)) {
      await client.query('ROLLBACK');
      return { kind: 'inactive' };
    }
    if (job.payment_status !== 'paid') {
      await client.query('ROLLBACK');
      return { kind: 'payment_required' };
    }
    if (job.order_id !== ticket.orderId) {
      await client.query('ROLLBACK');
      return { kind: 'invalid_ticket' };
    }
    if (job.ticket_validated_at) {
      await client.query('COMMIT');
      return { kind: 'validated' };
    }

    await riderModel.markDeliveryTicketValidated(client, jobId);
    await client.query('COMMIT');
    return { kind: 'validated' };
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }
}

async function recordPayout({ riderId, staffId, amountKobo, reference }) {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    if (!(await riderModel.isRider(client, riderId))) {
      await client.query('ROLLBACK');
      return { kind: 'rider_not_found' };
    }

    await riderModel.ensureLedgerAccount(client, riderId);
    const account = await riderModel.findLedgerAccountForUpdate(
      client,
      riderId,
    );
    if (BigInt(account.balance_kobo) < BigInt(amountKobo)) {
      await client.query('ROLLBACK');
      return { kind: 'insufficient_balance' };
    }

    const payout = await riderModel.addPayout(client, {
      riderId,
      staffId,
      amountKobo,
      reference,
    });
    await client.query('COMMIT');
    return {
      kind: 'recorded',
      payout,
      balanceKobo: String(BigInt(account.balance_kobo) - BigInt(amountKobo)),
    };
  } catch (error) {
    await client.query('ROLLBACK');
    if (
      error.code === '23505' &&
      error.constraint === 'rider_ledger_payout_reference_unique'
    ) {
      return { kind: 'duplicate_reference' };
    }
    throw error;
  } finally {
    client.release();
  }
}

module.exports = {
  claimDeliveryJob,
  completeDelivery,
  recordLocation,
  recordPayout,
  setAvailability,
  updateLocationConsent,
  validateDeliveryTicket,
};
