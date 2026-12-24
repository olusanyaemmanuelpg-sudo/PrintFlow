const crypto = require('node:crypto');
const { pool } = require('../../../database/pool');
const { encryptDeliveryCode } = require('../../../shared/deliveryCodeEncryption');
const { verifyDeliveryTicketToken } = require('../../../shared/deliveryTicket');
const shopsModule = require('../../shops');
const usersModule = require('../../users');
const ridersRepository = require('./riders.repository');

async function setAvailability(riderId, online) {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    await ridersRepository.ensureRiderProfile(client, riderId);
    await ridersRepository.findRiderProfileForUpdate(client, riderId);
    if (!online && (await ridersRepository.hasActiveDelivery(client, riderId))) {
      await client.query('ROLLBACK');
      return { kind: 'active_delivery' };
    }

    const availability = await ridersRepository.setAvailability(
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
    const existing = await ridersRepository.findClaimByIdempotencyKey(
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

    await ridersRepository.ensureRiderProfile(client, riderId);
    const profile = await ridersRepository.findRiderProfileForUpdate(
      client,
      riderId,
    );
    const retry = await ridersRepository.findClaimByIdempotencyKey(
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
    if (await ridersRepository.hasActiveDelivery(client, riderId)) {
      await client.query('ROLLBACK');
      return { kind: 'active_delivery' };
    }

    const code = String(crypto.randomInt(100000, 1000000));
    const codeHash = crypto.createHash('sha256').update(code).digest('hex');
    const deliveryJob = await ridersRepository.claimAvailableJob(client, {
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
    const job = await ridersRepository.findLocationJobForUpdate(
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

    await ridersRepository.insertLocation(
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
    const job = await ridersRepository.findLocationJobForUpdate(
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

    await ridersRepository.setLocationConsent(client, jobId, riderId, sharing);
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
    const job = await ridersRepository.findActiveJobForUpdate(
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
      await ridersRepository.incrementCodeFailures(client, jobId);
      await client.query('COMMIT');
      return { kind: 'invalid_code' };
    }

    if (BigInt(job.rider_payout_kobo) > 0n) {
      await ridersRepository.ensureLedgerAccount(client, riderId);
      await ridersRepository.findLedgerAccountForUpdate(client, riderId);
      await ridersRepository.addEarning(
        client,
        riderId,
        jobId,
        job.rider_payout_kobo,
      );
    }
    if (job.shop_id && job.subtotal_kobo && BigInt(job.subtotal_kobo) > 0n) {
      await shopsModule.creditOrderEarning(client, {
        shopId: job.shop_id,
        orderId: job.order_id,
        amountKobo: job.subtotal_kobo,
      });
    }
    await ridersRepository.completeJob(client, jobId);
    await ridersRepository.markOrderDelivered(client, {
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
    const job = await ridersRepository.findDeliveryTicketForUpdate(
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

    await ridersRepository.markDeliveryTicketValidated(client, jobId);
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
    if (!(await usersModule.hasRole(riderId, 'rider', { tx: client }))) {
      await client.query('ROLLBACK');
      return { kind: 'rider_not_found' };
    }

    await ridersRepository.ensureLedgerAccount(client, riderId);
    const account = await ridersRepository.findLedgerAccountForUpdate(
      client,
      riderId,
    );
    if (BigInt(account.balance_kobo) < BigInt(amountKobo)) {
      await client.query('ROLLBACK');
      return { kind: 'insufficient_balance' };
    }

    const payout = await ridersRepository.addPayout(client, {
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

function listOffers(riderId) {
  return ridersRepository.listOffers(riderId);
}

function getAvailability(riderId) {
  return ridersRepository.getAvailability(riderId);
}

function getActiveJob(jobId, riderId) {
  return ridersRepository.getActiveJob(jobId, riderId);
}

function getActiveJobForRider(riderId) {
  return ridersRepository.getActiveJobForRider(riderId);
}

function markJobPickedUp(jobId) {
  return ridersRepository.markJobPickedUp(jobId);
}

function getEarnings(riderId) {
  return ridersRepository.getEarnings(riderId);
}

function listCompletedDeliveries(riderId) {
  return ridersRepository.listCompletedDeliveries(riderId);
}

function isJobAssigned(jobId, riderId) {
  return ridersRepository.isJobAssigned(jobId, riderId);
}

function createDeliveryJobForOrder(client, orderId) {
  return ridersRepository.createDeliveryJobForOrder(client, orderId);
}

function cleanupExpiredLocations() {
  return ridersRepository.cleanupExpiredLocations();
}

module.exports = {
  claimDeliveryJob,
  cleanupExpiredLocations,
  completeDelivery,
  createDeliveryJobForOrder,
  getActiveJob,
  getActiveJobForRider,
  getAvailability,
  getEarnings,
  isJobAssigned,
  listCompletedDeliveries,
  listOffers,
  markJobPickedUp,
  recordLocation,
  recordPayout,
  setAvailability,
  updateLocationConsent,
  validateDeliveryTicket,
};
