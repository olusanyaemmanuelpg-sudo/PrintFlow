const { pool } = require('../../../database/pool');

async function findOrderForUser(client, orderId, userId) {
  const result = await client.query(
    `SELECT o.id, o.order_number, o.status, o.payment_status,
            o.total_kobo, o.subtotal_kobo, o.delivery_fee_kobo,
            o.currency, o.fulfillment_mode, o.destination, o.specs,
            o.created_at, o.updated_at, s.name AS shop_name
     FROM orders o
     JOIN shops s ON s.id = o.shop_id
     WHERE o.id = $1 AND o.user_id = $2`,
    [orderId, userId],
  );
  return result.rows[0] || null;
}

async function findOrderRowForPayment(client, orderId, userId) {
  const result = await client.query(
    `SELECT id, user_id, order_number, status, payment_status,
            total_kobo, delivery_fee_kobo, currency, fulfillment_mode
     FROM orders
     WHERE id = $1 AND user_id = $2
     FOR UPDATE`,
    [orderId, userId],
  );
  return result.rows[0] || null;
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

async function markOrderPaymentReversed(client, orderId, excludePaymentId) {
  await client.query(
    `UPDATE orders
     SET payment_status = 'refunded', updated_at = now()
     WHERE id = $1 AND payment_status IN ('paid', 'review_required')
       AND NOT EXISTS (
         SELECT 1 FROM payments
         WHERE order_id = $1 AND id <> $2 AND status = 'successful'
       )`,
    [orderId, excludePaymentId],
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

async function findIdempotencyRecord(client, userId, key) {
  const result = await client.query(
    `SELECT i.request_hash, i.order_id, o.id, o.order_number, o.status,
            o.payment_status, o.total_kobo, o.currency,
            o.fulfillment_mode, o.created_at
     FROM order_idempotency_keys i
     LEFT JOIN orders o ON o.id = i.order_id
     WHERE i.user_id = $1 AND i.idempotency_key = $2
     FOR UPDATE OF i`,
    [userId, key],
  );
  return result.rows[0] || null;
}

async function insertIdempotencyRecord(client, userId, key, requestHash) {
  const result = await client.query(
    `INSERT INTO order_idempotency_keys (user_id, idempotency_key, request_hash)
     VALUES ($1, $2, $3)
     ON CONFLICT (user_id, idempotency_key) DO NOTHING
     RETURNING user_id`,
    [userId, key, requestHash],
  );
  return result.rowCount === 1;
}

async function findOrderByQuote(client, quoteId) {
  const result = await client.query(
    `SELECT id, order_number, status, payment_status, total_kobo,
            currency, created_at
     FROM orders
     WHERE quote_id = $1`,
    [quoteId],
  );
  return result.rows[0] || null;
}

async function insertOrder(client, order) {
  const result = await client.query(
    `INSERT INTO orders (
       order_number, user_id, shop_id, upload_id, quote_id, specs,
       subtotal_kobo, delivery_fee_kobo, total_kobo, currency,
       fulfillment_mode, destination, status, payment_status
     )
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,'placed','unpaid')
     RETURNING id, order_number, status, payment_status, total_kobo,
               currency, fulfillment_mode, created_at`,
    [
      order.orderNumber,
      order.userId,
      order.shopId,
      order.uploadId,
      order.quoteId,
      order.specs,
      order.subtotalKobo,
      order.deliveryFeeKobo,
      order.totalKobo,
      order.currency,
      order.fulfillmentMode,
      order.destination,
    ],
  );
  return result.rows[0];
}

async function linkIdempotencyRecord(client, userId, key, orderId) {
  await client.query(
    `UPDATE order_idempotency_keys SET order_id = $3
     WHERE user_id = $1 AND idempotency_key = $2`,
    [userId, key, orderId],
  );
}

async function insertInitialStatusEvent(client, orderId, userId) {
  await client.query(
    `INSERT INTO order_status_events (order_id, previous_status, new_status, actor_user_id)
     VALUES ($1, NULL, 'placed', $2)`,
    [orderId, userId],
  );
}

async function listOrdersForUser(userId, { limit, cursor }) {
  const result = await pool.query(
    `SELECT o.id, o.order_number, o.status, o.payment_status, o.total_kobo,
            o.subtotal_kobo, o.delivery_fee_kobo, o.currency,
            o.fulfillment_mode, o.destination, o.specs, o.created_at,
            s.name AS shop_name
     FROM orders o
     JOIN shops s ON s.id = o.shop_id
     WHERE o.user_id = $1
       AND ($2::timestamptz IS NULL OR (o.created_at, o.id) < ($2, $3::uuid))
     ORDER BY o.created_at DESC, o.id DESC
     LIMIT $4`,
    [userId, cursor?.createdAt || null, cursor?.id || null, limit],
  );
  return result.rows;
}

async function createSupportReport({ orderId, userId, category, message }) {
  const result = await pool.query(
    `INSERT INTO support_reports (order_id, user_id, category, message)
     SELECT o.id, o.user_id, $3, $4
     FROM orders o
     WHERE o.id = $1 AND o.user_id = $2
     RETURNING id, order_id, category, status, created_at`,
    [orderId, userId, category, message],
  );
  return result.rows[0] || null;
}

async function listSupportReports(orderId, userId) {
  const result = await pool.query(
    `SELECT r.id, r.category, r.message, r.status, r.created_at, r.resolved_at
     FROM support_reports r
     WHERE r.order_id = $1 AND r.user_id = $2
     ORDER BY r.created_at DESC`,
    [orderId, userId],
  );
  return result.rows;
}

async function listOrderEvents(orderId, userId) {
  const result = await pool.query(
    `SELECT e.id, e.previous_status, e.new_status, e.reason, e.created_at
     FROM order_status_events e
     JOIN orders o ON o.id = e.order_id
     WHERE o.id = $1 AND o.user_id = $2
     ORDER BY e.created_at ASC, e.id ASC`,
    [orderId, userId],
  );
  return result.rows;
}

async function findDeliveryJobForOrder(client, orderId) {
  const result = await client.query(
    `SELECT id, status, delivery_code_hash, delivery_code_ciphertext,
            delivery_code_expires_at, failed_attempt_count,
            ticket_validated_at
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

async function listNotifications(userId) {
  const [notifications, unreadCount] = await Promise.all([
    pool.query(
      `SELECT id, order_id, title, body, created_at, read_at
       FROM user_notifications
       WHERE user_id = $1
       ORDER BY created_at DESC
       LIMIT 50`,
      [userId],
    ),
    pool.query(
      `SELECT COUNT(*)::integer AS count
       FROM user_notifications
       WHERE user_id = $1 AND read_at IS NULL`,
      [userId],
    ),
  ]);
  return {
    notifications: notifications.rows,
    unreadCount: unreadCount.rows[0].count,
  };
}

async function markNotificationRead(notificationId, userId) {
  const result = await pool.query(
    `UPDATE user_notifications
     SET read_at = COALESCE(read_at, now())
     WHERE id = $1 AND user_id = $2
     RETURNING id, order_id, title, body, created_at, read_at`,
    [notificationId, userId],
  );
  return result.rows[0] || null;
}

async function markAllNotificationsRead(userId) {
  await pool.query(
    `UPDATE user_notifications
     SET read_at = now()
     WHERE user_id = $1 AND read_at IS NULL`,
    [userId],
  );
}

module.exports = {
  createSupportReport,
  findDeliveryJobForOrder,
  findIdempotencyRecord,
  findOrderByQuote,
  findOrderForUser,
  findOrderRowForPayment,
  findTrackingForOrder,
  insertIdempotencyRecord,
  insertInitialStatusEvent,
  insertOrder,
  insertPaidOrderEvent,
  linkIdempotencyRecord,
  listOrderEvents,
  listOrdersForUser,
  listNotifications,
  listSupportReports,
  markAllNotificationsRead,
  markNotificationRead,
  markOrderPaid,
  markOrderPaymentFailedIfNoActive,
  markOrderPaymentPending,
  markOrderPaymentReversed,
  markOrderPaymentReviewRequired,
  updateDeliveryCode,
};
