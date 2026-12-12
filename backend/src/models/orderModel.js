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

module.exports = {
  findDeliveryJobForOrder,
  findOrderForUser,
  updateDeliveryCode,
};
