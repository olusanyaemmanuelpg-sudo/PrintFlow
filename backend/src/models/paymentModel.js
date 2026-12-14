async function findOrderForPayment(client, orderId, userId) {
  const result = await client.query(
    `SELECT o.id, o.order_number, o.status, o.payment_status,
            o.total_kobo, o.delivery_fee_kobo, o.currency,
            o.fulfillment_mode, u.full_name, u.email, u.phone
     FROM orders o
     JOIN users u ON u.id = o.user_id
     WHERE o.id = $1 AND o.user_id = $2
     FOR UPDATE OF o`,
    [orderId, userId],
  );
  return result.rows[0] || null;
}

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

async function markOrderPaymentPending(client, orderId) {
  await client.query(
    `UPDATE orders
     SET payment_status = 'pending', updated_at = now()
    WHERE id = $1
      AND payment_status NOT IN ('paid', 'refunded', 'review_required')`,
    [orderId],
  );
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
  if (result.rowCount) {
    await client.query(
      `UPDATE orders
       SET payment_status = 'failed', updated_at = now()
       WHERE id = $1 AND payment_status = 'pending'
         AND NOT EXISTS (
           SELECT 1 FROM payments
           WHERE order_id = $1
             AND status IN ('initiating', 'pending', 'verification_pending')
         )`,
      [result.rows[0].order_id],
    );
  }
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

async function markOrderPaid(client, orderId) {
  const result = await client.query(
    `UPDATE orders
     SET status = 'paid', payment_status = 'paid', updated_at = now()
     WHERE id = $1 AND payment_status <> 'paid'
     RETURNING status`,
    [orderId],
  );
  return result.rowCount === 1;
}

async function insertPaidOrderEvent(client, orderId, previousStatus) {
  await client.query(
    `INSERT INTO order_status_events (
       order_id, previous_status, new_status, reason
     )
     VALUES ($1, $2, 'paid', 'Payment confirmed by Novac test transaction verification')`,
    [orderId, previousStatus],
  );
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

async function markOrderPaymentReversed(client, orderId, paymentId) {
  await client.query(
    `UPDATE orders
     SET payment_status = 'refunded', updated_at = now()
     WHERE id = $1 AND payment_status IN ('paid', 'review_required')
       AND NOT EXISTS (
         SELECT 1 FROM payments
         WHERE order_id = $1 AND id <> $2 AND status = 'successful'
       )`,
    [orderId, paymentId],
  );
}

async function markOrderPaymentReviewRequired(client, orderId) {
  await client.query(
    `UPDATE orders
     SET payment_status = 'review_required', updated_at = now()
     WHERE id = $1 AND status = 'cancelled'`,
    [orderId],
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

async function markOrderPaymentFailedIfNoActive(client, orderId) {
  await client.query(
    `UPDATE orders
     SET payment_status = 'failed', updated_at = now()
     WHERE id = $1
       AND payment_status NOT IN ('paid', 'refunded', 'review_required')
       AND NOT EXISTS (
         SELECT 1 FROM payments
         WHERE order_id = $1
           AND status IN ('initiating', 'pending', 'verification_pending')
       )`,
    [orderId],
  );
}

module.exports = {
  createDeliveryJobForOrder,
  findActivePayment,
  findLatestPayment,
  findOrderForPayment,
  findPaymentByIdempotencyKey,
  findPaymentByReference,
  findPaymentForOrder,
  insertPaidOrderEvent,
  insertPayment,
  markDuplicateSuccess,
  markInitiationFailed,
  markOrderPaid,
  markOrderPaymentFailedIfNoActive,
  markOrderPaymentPending,
  markOrderPaymentReviewRequired,
  markOrderPaymentReversed,
  recordProviderEvent,
  saveCheckout,
  supersedeOtherActivePayments,
  updatePaymentFromProvider,
};
