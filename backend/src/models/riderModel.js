const { pool } = require('../database/pool');

async function listOffers() {
  const result = await pool.query(`
    SELECT j.id, j.order_id, j.status, j.pickup_address, j.destination,
           j.rider_payout_kobo, j.created_at
    FROM delivery_jobs j
    WHERE j.status = 'offered' AND j.rider_user_id IS NULL
    ORDER BY j.created_at
    LIMIT 100
  `);
  return result.rows;
}

async function findClaimByIdempotencyKey(client, jobId, key) {
  const result = await client.query(
    'SELECT rider_user_id FROM delivery_jobs WHERE id = $1 AND claim_idempotency_key = $2',
    [jobId, key],
  );
  return result.rows[0] || null;
}

async function claimAvailableJob(
  client,
  { jobId, riderId, key, codeHash, codeCiphertext },
) {
  const result = await client.query(
    `UPDATE delivery_jobs
     SET status = 'claimed', rider_user_id = $2,
         claim_idempotency_key = $3, claimed_at = now(),
         delivery_code_hash = $4,
         delivery_code_ciphertext = $5,
         delivery_code_expires_at = now() + interval '24 hours',
         failed_attempt_count = 0, version = version + 1
     WHERE id = $1 AND status = 'offered' AND rider_user_id IS NULL
     RETURNING id, status, claimed_at`,
    [jobId, riderId, key, codeHash, codeCiphertext],
  );
  return result.rows[0] || null;
}

async function isJobAssigned(jobId, riderId) {
  const result = await pool.query(
    'SELECT id FROM delivery_jobs WHERE id = $1 AND rider_user_id = $2',
    [jobId, riderId],
  );
  return Boolean(result.rows[0]);
}

async function markJobPickedUp(jobId) {
  const result = await pool.query(
    `UPDATE delivery_jobs
     SET status = 'picked_up', picked_up_at = now(), version = version + 1
     WHERE id = $1 AND status = 'claimed'
     RETURNING id, status, picked_up_at`,
    [jobId],
  );
  return result.rows[0] || null;
}

async function isJobActive(jobId, riderId) {
  const result = await pool.query(
    `SELECT 1 FROM delivery_jobs
     WHERE id = $1 AND rider_user_id = $2
       AND status IN ('claimed', 'picked_up', 'delivering')`,
    [jobId, riderId],
  );
  return Boolean(result.rows[0]);
}

async function insertLocation(
  jobId,
  riderId,
  { latitude, longitude, accuracy },
) {
  await pool.query(
    `INSERT INTO delivery_locations (job_id, rider_user_id, latitude, longitude, accuracy)
     VALUES ($1,$2,$3,$4,$5)`,
    [jobId, riderId, latitude, longitude, accuracy],
  );
  await pool.query(
    `UPDATE delivery_jobs SET status = 'delivering', version = version + 1
     WHERE id = $1 AND status IN ('claimed', 'picked_up')`,
    [jobId],
  );
}

async function findActiveJobForUpdate(client, jobId, riderId) {
  const result = await client.query(
    `SELECT delivery_code_hash, delivery_code_expires_at, failed_attempt_count, status
     FROM delivery_jobs
     WHERE id = $1 AND rider_user_id = $2
     FOR UPDATE`,
    [jobId, riderId],
  );
  return result.rows[0] || null;
}

async function incrementCodeFailures(client, jobId) {
  await client.query(
    'UPDATE delivery_jobs SET failed_attempt_count = failed_attempt_count + 1 WHERE id = $1',
    [jobId],
  );
}

async function completeJob(client, jobId) {
  await client.query(
    `UPDATE delivery_jobs
     SET status = 'completed', completed_at = now(),
         delivery_code_hash = NULL, delivery_code_ciphertext = NULL,
         delivery_code_expires_at = NULL,
         version = version + 1
     WHERE id = $1`,
    [jobId],
  );
}

async function getEarnings(riderId) {
  const result = await pool.query(
    `SELECT COALESCE(SUM(rider_payout_kobo), 0)::bigint AS earnings_kobo,
            COUNT(*) FILTER (WHERE status = 'completed')::integer AS completed_jobs
     FROM delivery_jobs
     WHERE rider_user_id = $1`,
    [riderId],
  );
  return result.rows[0];
}

module.exports = {
  claimAvailableJob,
  completeJob,
  findActiveJobForUpdate,
  findClaimByIdempotencyKey,
  getEarnings,
  incrementCodeFailures,
  insertLocation,
  isJobActive,
  isJobAssigned,
  listOffers,
  markJobPickedUp,
};
