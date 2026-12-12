const { pool } = require('../database/pool');

async function findOrderForUser(client, orderId, userId) {
  const result = await client.query(
    `SELECT id, order_number, status, payment_status, total_kobo,
            currency, fulfillment_mode, created_at, updated_at
     FROM orders
     WHERE id = $1 AND user_id = $2`,
    [orderId, userId],
  );
  return result.rows[0] || null;
}

async function findDeliveryJobForOrder(client, orderId) {
  const result = await client.query(
    `SELECT id, status, delivery_code_hash, delivery_code_ciphertext,
            delivery_code_expires_at, failed_attempt_count
     FROM delivery_jobs
     WHERE order_id = $1
     FOR UPDATE`,
    [orderId],
  );
  return result.rows[0] || null;
}

async function updateDeliveryCode(
  client,
  jobId,
  { codeHash, codeCiphertext },
) {
  await client.query(
    `UPDATE delivery_jobs
     SET delivery_code_hash = $2,
         delivery_code_ciphertext = $3,
         delivery_code_expires_at = now() + interval '24 hours',
         failed_attempt_count = 0,
         version = version + 1
     WHERE id = $1`,
    [jobId, codeHash, codeCiphertext],
  );
}

async function findTrackingForOrder(orderId, ownerId) {
  const result = await pool.query(
    `SELECT o.id AS order_id, j.id AS delivery_job_id, j.status,
            j.location_sharing_consent_at IS NOT NULL AS sharing,
            l.latitude, l.longitude, l.accuracy, l.observed_at
     FROM orders o
     LEFT JOIN delivery_jobs j ON j.order_id = o.id
     LEFT JOIN delivery_locations l ON l.job_id = j.id
       AND l.expires_at > now()
       AND l.observed_at > now() - interval '90 seconds'
     WHERE o.id = $1 AND o.user_id = $2`,
    [orderId, ownerId],
  );
  const row = result.rows[0];
  if (!row) return null;
  if (
    !row.delivery_job_id ||
    !['claimed', 'picked_up', 'delivering'].includes(row.status)
  ) {
    return { order_id: row.order_id, tracking: null };
  }

  return {
    order_id: row.order_id,
    tracking: {
      status: row.status,
      sharing: row.sharing,
      location:
        row.sharing && row.latitude !== null
          ? {
              latitude: row.latitude,
              longitude: row.longitude,
              accuracy: row.accuracy,
              observed_at: row.observed_at,
            }
          : null,
    },
  };
}

module.exports = {
  findDeliveryJobForOrder,
  findOrderForUser,
  findTrackingForOrder,
  updateDeliveryCode,
};
