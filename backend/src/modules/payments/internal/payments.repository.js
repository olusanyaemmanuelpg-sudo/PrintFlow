async function findPaymentByIdempotencyKey(client, userId, key) {
  const result = await client.query(
    `SELECT id, order_id, transaction_reference, checkout_url, status,
            created_at
     FROM payments
     WHERE user_id = $1 AND idempotency_key = $2
     FOR UPDATE`,
    [userId, key],
  );
  return result.rows[0] || null;
}

async function findActivePayment(client, orderId) {
  const result = await client.query(
    `SELECT id, order_id, transaction_reference, checkout_url, status,
            created_at
     FROM payments
     WHERE order_id = $1
       AND status IN ('initiating', 'pending', 'verification_pending')
     ORDER BY created_at DESC
     LIMIT 1
     FOR UPDATE`,
    [orderId],
  );
  return result.rows[0] || null;
}

async function findLatestPayment(client, orderId) {
  const result = await client.query(
    `SELECT id, order_id, transaction_reference, checkout_url, status,
            created_at
     FROM payments
     WHERE order_id = $1
     ORDER BY created_at DESC, id DESC
     LIMIT 1
     FOR UPDATE`,
    [orderId],
  );
  return result.rows[0] || null;
}

async function insertPayment(
  client,
  { orderId, userId, transactionReference, idempotencyKey, amountKobo },
) {
  const result = await client.query(
    `INSERT INTO payments (
       order_id, user_id, transaction_reference, idempotency_key,
       amount_kobo, currency, status
     )
     VALUES ($1, $2, $3, $4, $5, 'NGN', 'initiating')
     RETURNING id, order_id, transaction_reference, checkout_url, status`,
    [orderId, userId, transactionReference, idempotencyKey, amountKobo],
  );
  return result.rows[0];
}

async function saveCheckout(client, paymentId, checkoutUrl) {
  const result = await client.query(
    `UPDATE payments
     SET status = 'pending', checkout_url = $2, updated_at = now()
     WHERE id = $1 AND status = 'initiating'
     RETURNING id`,
    [paymentId, checkoutUrl],
  );
  return result.rowCount === 1;
}

async function markInitiationFailed(client, paymentId) {
  const result = await client.query(
    `UPDATE payments
     SET status = 'initiation_failed', updated_at = now()
     WHERE id = $1 AND status = 'initiating'
     RETURNING order_id`,
    [paymentId],
  );
  return result.rows[0]?.order_id || null;
}

async function findPaymentForOrder(client, orderId, userId) {
  const result = await client.query(
    `SELECT p.id, p.order_id, p.transaction_reference, p.amount_kobo,
            p.currency, p.status, p.checkout_url
     FROM payments p
     JOIN orders o ON o.id = p.order_id
     WHERE o.id = $1 AND o.user_id = $2
     ORDER BY p.created_at DESC, p.id DESC
     LIMIT 1`,
    [orderId, userId],
  );
  return result.rows[0] || null;
}

async function findPaymentByReference(client, transactionReference) {
  const result = await client.query(
    `SELECT p.id, p.order_id, p.transaction_reference, p.amount_kobo,
            p.currency, p.status, p.provider_transaction_id,
            o.payment_status AS order_payment_status,
            o.status AS order_status, o.fulfillment_mode,
            o.delivery_fee_kobo
     FROM payments p
     JOIN orders o ON o.id = p.order_id
     WHERE p.transaction_reference = $1
     FOR UPDATE OF p, o`,
    [transactionReference],
  );
  return result.rows[0] || null;
}

async function recordProviderEvent(client, paymentId, status) {
  const result = await client.query(
    `INSERT INTO payment_provider_events (payment_id, event_status)
     VALUES ($1, $2)
     ON CONFLICT (payment_id, event_status) DO NOTHING
     RETURNING id`,
    [paymentId, status],
  );
  return result.rowCount === 1;
}

async function updatePaymentFromProvider(
  client,
  paymentId,
  { status, providerTransactionId },
) {
  await client.query(
    `UPDATE payments
     SET status = $2,
         provider_transaction_id = COALESCE($3, provider_transaction_id),
         verified_at = now(),
         updated_at = now()
     WHERE id = $1`,
    [paymentId, status, providerTransactionId],
  );
}

async function markDuplicateSuccess(client, paymentId) {
  await client.query(
    `UPDATE payments
     SET status = 'duplicate_success', verified_at = now(), updated_at = now()
     WHERE id = $1`,
    [paymentId],
  );
}

async function supersedeOtherActivePayments(client, orderId, paymentId) {
  await client.query(
    `UPDATE payments
     SET status = 'superseded', updated_at = now()
     WHERE order_id = $1 AND id <> $2
       AND status IN ('initiating', 'pending', 'verification_pending')`,
    [orderId, paymentId],
  );
}

module.exports = {
  findActivePayment,
  findLatestPayment,
  findPaymentByIdempotencyKey,
  findPaymentByReference,
  findPaymentForOrder,
  insertPayment,
  markDuplicateSuccess,
  markInitiationFailed,
  recordProviderEvent,
  saveCheckout,
  supersedeOtherActivePayments,
  updatePaymentFromProvider,
};
