const crypto = require('node:crypto');
const { pool } = require('../database/pool');
const riderModel = require('../models/riderModel');
const { encryptDeliveryCode } = require('./deliveryCodeEncryption');

async function claimDeliveryJob({ jobId, riderId, idempotencyKey }) {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const existing = await riderModel.findClaimByIdempotencyKey(
      client,
      jobId,
      idempotencyKey,
    );
    if (existing?.rider_user_id === riderId) {
      await client.query('COMMIT');
      return { kind: 'claimed', deliveryJob: { id: jobId, status: 'claimed' } };
    }

    const code = String(crypto.randomInt(100000, 1000000));
    const codeHash = crypto.createHash('sha256').update(code).digest('hex');
    const deliveryJob = await riderModel.claimAvailableJob(client, {
      jobId,
      riderId,
      key: idempotencyKey,
      codeHash,
      codeCiphertext: encryptDeliveryCode(code),
    });
    await client.query('COMMIT');
    return deliveryJob
      ? { kind: 'claimed', deliveryJob }
      : { kind: 'conflict' };
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }
}

async function recordLocation(jobId, riderId, location) {
  if (!(await riderModel.isJobActive(jobId, riderId))) {
    return false;
  }
  await riderModel.insertLocation(jobId, riderId, location);
  return true;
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

    await riderModel.completeJob(client, jobId);
    await client.query('COMMIT');
    return { kind: 'completed' };
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }
}

module.exports = {
  claimDeliveryJob,
  completeDelivery,
  recordLocation,
};
