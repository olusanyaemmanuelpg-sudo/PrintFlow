const { pool } = require('../../../database/pool');

async function listOffers(riderId) {
  const result = await pool.query(
    `SELECT j.id, j.order_id, o.order_number, o.status AS order_status,
            j.status, j.pickup_address,
            j.rider_payout_kobo, j.destination, j.created_at
     FROM delivery_jobs j
     JOIN orders o ON o.id = j.order_id
     JOIN rider_profiles rp ON rp.rider_user_id = $1
       AND rp.availability_status = 'online'
     WHERE j.status = 'offered'
       AND j.rider_user_id IS NULL
       AND o.payment_status = 'paid'
       AND o.fulfillment_mode = 'delivery'
     ORDER BY j.created_at
     LIMIT 100`,
    [riderId],
  );
  return result.rows;
}

async function getActiveJob(jobId, riderId) {
  const result = await pool.query(
    `SELECT j.id, j.order_id, o.order_number, o.status AS order_status,
            j.status, j.pickup_address, j.destination,
            j.rider_payout_kobo, j.claimed_at, j.picked_up_at,
            j.ticket_validated_at,
            j.location_sharing_consent_at IS NOT NULL AS sharing
     FROM delivery_jobs j
     JOIN orders o ON o.id = j.order_id
     WHERE j.id = $1 AND j.rider_user_id = $2
       AND j.status IN ('claimed', 'picked_up', 'delivering')
       AND o.payment_status = 'paid'
       AND o.fulfillment_mode = 'delivery'`,
    [jobId, riderId],
  );
  return result.rows[0] || null;
}

async function getActiveJobForRider(riderId) {
  const result = await pool.query(
    `SELECT j.id, j.order_id, o.order_number, o.status AS order_status,
            j.status, j.pickup_address, j.destination,
            j.rider_payout_kobo, j.claimed_at, j.picked_up_at,
            j.ticket_validated_at,
            j.location_sharing_consent_at IS NOT NULL AS sharing
     FROM delivery_jobs j
     JOIN orders o ON o.id = j.order_id
     WHERE j.rider_user_id = $1
       AND j.status IN ('claimed', 'picked_up', 'delivering')
       AND o.payment_status = 'paid'
       AND o.fulfillment_mode = 'delivery'
     LIMIT 1`,
    [riderId],
  );
  return result.rows[0] || null;
}

async function getAvailability(riderId) {
  const result = await pool.query(
    `SELECT availability_status
     FROM rider_profiles
     WHERE rider_user_id = $1`,
    [riderId],
  );
  return result.rows[0]?.availability_status || 'offline';
}

async function ensureRiderProfile(client, riderId) {
  await client.query(
    `INSERT INTO rider_profiles (rider_user_id)
     VALUES ($1) ON CONFLICT (rider_user_id) DO NOTHING`,
    [riderId],
  );
}

async function findRiderProfileForUpdate(client, riderId) {
  const result = await client.query(
    `SELECT availability_status
     FROM rider_profiles
     WHERE rider_user_id = $1
     FOR UPDATE`,
    [riderId],
  );
  return result.rows[0] || null;
}

async function setAvailability(client, riderId, status) {
  const result = await client.query(
    `UPDATE rider_profiles
     SET availability_status = $2, updated_at = now()
     WHERE rider_user_id = $1
     RETURNING availability_status`,
    [riderId, status],
  );
  return result.rows[0]?.availability_status || null;
}

async function hasActiveDelivery(client, riderId) {
  const result = await client.query(
    `SELECT 1 FROM delivery_jobs
     WHERE rider_user_id = $1
       AND status IN ('claimed', 'picked_up', 'delivering')
     LIMIT 1`,
    [riderId],
  );
  return Boolean(result.rows[0]);
}

async function findClaimByIdempotencyKey(client, key) {
  const result = await client.query(
    `SELECT id, rider_user_id, status
     FROM delivery_jobs
     WHERE claim_idempotency_key = $1`,
    [key],
  );
  return result.rows[0] || null;
}

async function createDeliveryJobForOrder(client, orderId) {
  await client.query(
    `INSERT INTO delivery_jobs (
       order_id, rider_payout_kobo, pickup_address, destination
     )
     SELECT o.id, o.delivery_fee_kobo, s.address, o.destination
     FROM orders o
     JOIN shops s ON s.id = o.shop_id
     WHERE o.id = $1 AND o.fulfillment_mode = 'delivery'
     ON CONFLICT (order_id) DO NOTHING`,
    [orderId],
  );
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
         location_sharing_consent_at = now(),
         ticket_validated_at = NULL,
         failed_attempt_count = 0, version = version + 1
     WHERE id = $1 AND status = 'offered' AND rider_user_id IS NULL
       AND EXISTS (
         SELECT 1 FROM orders o
         WHERE o.id = delivery_jobs.order_id
           AND o.payment_status = 'paid'
           AND o.fulfillment_mode = 'delivery'
       )
     RETURNING id, status, claimed_at`,
    [jobId, riderId, key, codeHash, codeCiphertext],
  );
  return result.rows[0] || null;
}

async function isJobAssigned(jobId, riderId) {
  const result = await pool.query(
    `SELECT id FROM delivery_jobs
     WHERE id = $1 AND rider_user_id = $2`,
    [jobId, riderId],
  );
  return Boolean(result.rows[0]);
}

async function markJobPickedUp(jobId) {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const result = await client.query(
      `UPDATE delivery_jobs
       SET status = 'picked_up', picked_up_at = now(), version = version + 1
       WHERE id = $1 AND status = 'claimed'
       RETURNING id, order_id, rider_user_id, status, picked_up_at`,
      [jobId],
    );
    const job = result.rows[0] || null;
    if (!job) {
      await client.query('ROLLBACK');
      return null;
    }

    const orderResult = await client.query(
      `SELECT id, status
       FROM orders
       WHERE id = $1
       FOR UPDATE`,
      [job.order_id],
    );
    const order = orderResult.rows[0];
    if (
      order &&
      ['paid', 'accepted', 'printing', 'ready'].includes(order.status)
    ) {
      await client.query(
        `UPDATE orders
         SET status = 'handed_to_rider', version = version + 1, updated_at = now()
         WHERE id = $1`,
        [order.id],
      );
      await client.query(
        `INSERT INTO order_status_events (
           order_id, previous_status, new_status, actor_user_id, reason
         )
         VALUES ($1, $2, 'handed_to_rider', $3, 'Picked up by campus rider')`,
        [order.id, order.status, job.rider_user_id],
      );
    }

    await client.query('COMMIT');
    return {
      id: job.id,
      status: job.status,
      picked_up_at: job.picked_up_at,
    };
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }
}

async function findLocationJobForUpdate(client, jobId, riderId) {
  const result = await client.query(
    `SELECT j.status, j.location_sharing_consent_at, l.observed_at,
            l.observed_at > now() - interval '5 seconds' AS rate_limited
     FROM delivery_jobs j
     LEFT JOIN delivery_locations l ON l.job_id = j.id
     WHERE j.id = $1 AND j.rider_user_id = $2
     FOR UPDATE OF j`,
    [jobId, riderId],
  );
  return result.rows[0] || null;
}

async function insertLocation(
  client,
  jobId,
  riderId,
  { latitude, longitude, accuracy },
) {
  const result = await client.query(
    `INSERT INTO delivery_locations (
       job_id, rider_user_id, latitude, longitude, accuracy, expires_at
     )
     VALUES ($1, $2, $3, $4, $5, now() + interval '24 hours')
     ON CONFLICT (job_id) DO UPDATE
     SET rider_user_id = EXCLUDED.rider_user_id,
         latitude = EXCLUDED.latitude,
         longitude = EXCLUDED.longitude,
         accuracy = EXCLUDED.accuracy,
         observed_at = now(),
         expires_at = now() + interval '24 hours'
     RETURNING observed_at`,
    [jobId, riderId, latitude, longitude, accuracy],
  );
  await client.query(
    `UPDATE delivery_jobs
     SET status = 'delivering', version = version + 1
     WHERE id = $1 AND status = 'picked_up'`,
    [jobId],
  );
  return result.rows[0] || null;
}

async function setLocationConsent(client, jobId, riderId, sharing) {
  const result = await client.query(
    `UPDATE delivery_jobs
     SET location_sharing_consent_at =
           CASE WHEN $3 THEN COALESCE(location_sharing_consent_at, now()) ELSE NULL END,
         version = version + 1
     WHERE id = $1 AND rider_user_id = $2
       AND status IN ('claimed', 'picked_up', 'delivering')
     RETURNING id`,
    [jobId, riderId, sharing],
  );
  if (!result.rowCount || sharing) return Boolean(result.rowCount);

  await client.query('DELETE FROM delivery_locations WHERE job_id = $1', [
    jobId,
  ]);
  return true;
}

async function findActiveJobForUpdate(client, jobId, riderId) {
  const result = await client.query(
    `SELECT j.delivery_code_hash, j.delivery_code_expires_at,
            j.failed_attempt_count, j.status, j.rider_payout_kobo,
            j.ticket_validated_at, o.id AS order_id, o.shop_id,
            o.subtotal_kobo, o.status AS order_status, o.payment_status
     FROM delivery_jobs j
     JOIN orders o ON o.id = j.order_id
     WHERE j.id = $1 AND j.rider_user_id = $2
     FOR UPDATE OF j, o`,
    [jobId, riderId],
  );
  return result.rows[0] || null;
}

async function findDeliveryTicketForUpdate(client, jobId, riderId) {
  const result = await client.query(
    `SELECT j.status, j.ticket_validated_at, o.payment_status,
            o.id AS order_id
     FROM delivery_jobs j
     JOIN orders o ON o.id = j.order_id
     WHERE j.id = $1 AND j.rider_user_id = $2
     FOR UPDATE OF j, o`,
    [jobId, riderId],
  );
  return result.rows[0] || null;
}

async function markDeliveryTicketValidated(client, jobId) {
  const result = await client.query(
    `UPDATE delivery_jobs
     SET ticket_validated_at = now(), version = version + 1
     WHERE id = $1
       AND ticket_validated_at IS NULL
       AND status IN ('claimed', 'picked_up', 'delivering')
     RETURNING ticket_validated_at`,
    [jobId],
  );
  return result.rows[0] || null;
}

async function incrementCodeFailures(client, jobId) {
  await client.query(
    `UPDATE delivery_jobs
     SET failed_attempt_count = failed_attempt_count + 1
     WHERE id = $1`,
    [jobId],
  );
}

async function completeJob(client, jobId) {
  await client.query(
    `UPDATE delivery_jobs
     SET status = 'completed', completed_at = now(),
         delivery_code_hash = NULL, delivery_code_ciphertext = NULL,
         delivery_code_expires_at = NULL,
         ticket_validated_at = NULL,
         location_sharing_consent_at = NULL,
         version = version + 1
     WHERE id = $1`,
    [jobId],
  );
  await client.query('DELETE FROM delivery_locations WHERE job_id = $1', [
    jobId,
  ]);
}

async function markOrderDelivered(client, { orderId, previousStatus, riderId }) {
  if (!orderId || ['delivered', 'collected', 'cancelled'].includes(previousStatus)) {
    return;
  }
  await client.query(
    `UPDATE orders
     SET status = 'delivered', version = version + 1, updated_at = now()
     WHERE id = $1`,
    [orderId],
  );
  await client.query(
    `INSERT INTO order_status_events (
       order_id, previous_status, new_status, actor_user_id, reason
     )
     VALUES ($1, $2, 'delivered', $3, 'Delivered and verified with student code')`,
    [orderId, previousStatus, riderId],
  );
}

async function ensureLedgerAccount(client, riderId) {
  await client.query(
    `INSERT INTO rider_ledger_accounts (rider_user_id)
     VALUES ($1) ON CONFLICT (rider_user_id) DO NOTHING`,
    [riderId],
  );
}

async function findLedgerAccountForUpdate(client, riderId) {
  const result = await client.query(
    `SELECT balance_kobo
     FROM rider_ledger_accounts
     WHERE rider_user_id = $1
     FOR UPDATE`,
    [riderId],
  );
  return result.rows[0] || null;
}

async function addEarning(client, riderId, jobId, amountKobo) {
  if (BigInt(amountKobo) <= 0n) return false;
  const result = await client.query(
    `INSERT INTO rider_ledger_entries (
       rider_user_id, entry_type, amount_kobo, delivery_job_id
     )
     VALUES ($1, 'earning', $2, $3)
     ON CONFLICT DO NOTHING
     RETURNING id`,
    [riderId, amountKobo, jobId],
  );
  if (!result.rowCount) return false;

  await client.query(
    `UPDATE rider_ledger_accounts
     SET balance_kobo = balance_kobo + $2, updated_at = now()
     WHERE rider_user_id = $1`,
    [riderId, amountKobo],
  );
  return true;
}

async function addPayout(client, { riderId, staffId, amountKobo, reference }) {
  const result = await client.query(
    `INSERT INTO rider_ledger_entries (
       rider_user_id, entry_type, amount_kobo, payout_reference, created_by
     )
     VALUES ($1, 'payout', $2, $3, $4)
     RETURNING id, entry_type, amount_kobo, payout_reference, created_at`,
    [riderId, amountKobo, reference, staffId],
  );
  await client.query(
    `UPDATE rider_ledger_accounts
     SET balance_kobo = balance_kobo - $2, updated_at = now()
     WHERE rider_user_id = $1`,
    [riderId, amountKobo],
  );
  return result.rows[0];
}

async function getEarnings(riderId) {
  const result = await pool.query(
    `SELECT COALESCE(
              (SELECT balance_kobo FROM rider_ledger_accounts WHERE rider_user_id = $1),
              0
            )::text AS balance_kobo,
            COALESCE(
              (SELECT SUM(amount_kobo) FROM rider_ledger_entries
               WHERE rider_user_id = $1 AND entry_type = 'earning'),
              0
            )::text AS earned_kobo,
            COALESCE(
              (SELECT SUM(amount_kobo) FROM rider_ledger_entries
               WHERE rider_user_id = $1 AND entry_type = 'payout'),
              0
            )::text AS paid_kobo,
            (
              SELECT COUNT(*)::integer FROM delivery_jobs j
              WHERE j.rider_user_id = $1 AND j.status = 'completed'
            ) AS completed_jobs`,
    [riderId],
  );
  return result.rows[0];
}

async function listCompletedDeliveries(riderId) {
  const result = await pool.query(
    `SELECT j.id, j.order_id, o.order_number, j.pickup_address,
            j.destination, j.rider_payout_kobo, j.completed_at
     FROM delivery_jobs j
     JOIN orders o ON o.id = j.order_id
     WHERE j.rider_user_id = $1 AND j.status = 'completed'
     ORDER BY j.completed_at DESC NULLS LAST, j.created_at DESC
     LIMIT 50`,
    [riderId],
  );
  return result.rows;
}

async function cleanupExpiredLocations() {
  const result = await pool.query(
    'DELETE FROM delivery_locations WHERE expires_at <= now()',
  );
  return result.rowCount;
}

module.exports = {
  addEarning,
  addPayout,
  claimAvailableJob,
  cleanupExpiredLocations,
  completeJob,
  createDeliveryJobForOrder,
  ensureLedgerAccount,
  ensureRiderProfile,
  findActiveJobForUpdate,
  findClaimByIdempotencyKey,
  findDeliveryTicketForUpdate,
  findLedgerAccountForUpdate,
  findLocationJobForUpdate,
  findRiderProfileForUpdate,
  getActiveJob,
  getActiveJobForRider,
  getAvailability,
  getEarnings,
  hasActiveDelivery,
  incrementCodeFailures,
  insertLocation,
  isJobAssigned,
  listCompletedDeliveries,
  listOffers,
  markDeliveryTicketValidated,
  markJobPickedUp,
  markOrderDelivered,
  setAvailability,
  setLocationConsent,
};
