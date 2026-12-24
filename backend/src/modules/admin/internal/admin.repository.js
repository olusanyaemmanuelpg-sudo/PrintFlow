const { pool } = require('../../../database/pool');

function searchPattern(search) {
  return search
    ? `%${search.replace(/[\\%_]/g, '\\$&')}%`
    : null;
}

async function listOrdersForStaff({
  search,
  status,
  paymentStatus,
  limit,
  offset,
}) {
  const values = [searchPattern(search), status, paymentStatus];
  const [ordersResult, countResult] = await Promise.all([
    pool.query(
      `SELECT o.id, o.order_number, o.status, o.payment_status,
              o.total_kobo, o.currency, o.fulfillment_mode, o.created_at,
              u.id AS user_id, u.full_name AS user_name, u.email AS user_email,
              s.name AS shop_name, ru.full_name AS rider_name
       FROM orders o
       JOIN users u ON u.id = o.user_id
       JOIN shops s ON s.id = o.shop_id
       LEFT JOIN delivery_jobs j ON j.order_id = o.id
       LEFT JOIN users ru ON ru.id = j.rider_user_id
       WHERE ($1::text IS NULL OR
              o.order_number ILIKE $1 ESCAPE '\\' OR
              u.full_name ILIKE $1 ESCAPE '\\' OR
              u.email ILIKE $1 ESCAPE '\\' OR
              s.name ILIKE $1 ESCAPE '\\')
         AND ($2::text IS NULL OR o.status = $2)
         AND ($3::text IS NULL OR o.payment_status = $3)
       ORDER BY o.created_at DESC, o.id DESC
       LIMIT $4 OFFSET $5`,
      [...values, limit, offset],
    ),
    pool.query(
      `SELECT count(*)::int AS total
       FROM orders o
       JOIN users u ON u.id = o.user_id
       JOIN shops s ON s.id = o.shop_id
       WHERE ($1::text IS NULL OR
              o.order_number ILIKE $1 ESCAPE '\\' OR
              u.full_name ILIKE $1 ESCAPE '\\' OR
              u.email ILIKE $1 ESCAPE '\\' OR
              s.name ILIKE $1 ESCAPE '\\')
         AND ($2::text IS NULL OR o.status = $2)
         AND ($3::text IS NULL OR o.payment_status = $3)`,
      values,
    ),
  ]);
  return {
    orders: ordersResult.rows,
    total: countResult.rows[0].total,
  };
}

async function findOrderHistoryForStaff(orderId, actorUserId) {
  const orderResult = await pool.query(
    `SELECT o.id, o.order_number, o.status, o.payment_status,
            o.total_kobo, o.subtotal_kobo, o.delivery_fee_kobo,
            o.currency, o.fulfillment_mode, o.destination, o.specs,
            o.created_at, o.updated_at,
            u.id AS user_id, u.full_name AS user_name, u.email AS user_email,
            s.id AS shop_id, s.name AS shop_name
     FROM orders o
     JOIN users u ON u.id = o.user_id
     JOIN shops s ON s.id = o.shop_id
     WHERE o.id = $1`,
    [orderId],
  );
  const order = orderResult.rows[0];
  if (!order) return null;

  const eventsResult = await pool.query(
    `SELECT id, previous_status, new_status, actor_user_id, reason, created_at
     FROM order_status_events
     WHERE order_id = $1
     ORDER BY created_at ASC, id ASC`,
    [orderId],
  );
  await pool.query(
    `INSERT INTO audit_events (
       actor_user_id, action, resource_type, resource_id
     )
     VALUES ($1, 'admin.order_history.viewed', 'order', $2)`,
    [actorUserId, orderId],
  );
  return { ...order, events: eventsResult.rows };
}

async function getAnalytics() {
  const [summaryResult, dailyResult, shopsResult] = await Promise.all([
    pool.query(
      `SELECT count(*)::int AS order_count,
              count(*) FILTER (WHERE payment_status = 'unpaid')::int AS unpaid_orders,
              count(*) FILTER (
                WHERE status IN ('placed', 'paid', 'accepted', 'printing',
                                 'ready', 'handed_to_rider')
              )::int AS active_orders,
              count(*) FILTER (
                WHERE status IN ('delivered', 'collected')
              )::int AS completed_orders,
              count(*) FILTER (WHERE payment_status = 'paid')::int AS paid_orders,
              COALESCE(
                sum(total_kobo) FILTER (WHERE payment_status = 'paid'),
                0
              )::text AS verified_paid_order_value_kobo
       FROM orders`,
    ),
    pool.query(
      `SELECT days.day::date AS day,
              count(o.id)::int AS order_count,
              COALESCE(
                sum(o.total_kobo) FILTER (WHERE o.payment_status = 'paid'),
                0
              )::text AS verified_paid_order_value_kobo
       FROM generate_series(
         current_date - interval '6 days',
         current_date,
         interval '1 day'
       ) AS days(day)
       LEFT JOIN orders o ON o.created_at::date = days.day::date
       GROUP BY days.day
       ORDER BY days.day`,
    ),
    pool.query(
      `SELECT s.id AS shop_id, s.name AS shop_name,
              count(o.id)::int AS order_count
       FROM shops s
       LEFT JOIN orders o ON o.shop_id = s.id
       GROUP BY s.id
       ORDER BY count(o.id) DESC, s.name
       LIMIT 10`,
    ),
  ]);
  return {
    summary: summaryResult.rows[0],
    daily: dailyResult.rows,
    shops: shopsResult.rows,
  };
}

async function listSupportReports({
  search,
  status,
  limit,
  offset,
}) {
  const values = [searchPattern(search), status];
  const [reportsResult, countResult] = await Promise.all([
    pool.query(
      `SELECT r.id, r.category, r.message, r.status, r.resolution_note,
              r.assigned_to_user_id, r.created_at, r.updated_at, r.resolved_at,
              o.id AS order_id, o.order_number, o.status AS order_status,
              o.payment_status, u.full_name AS user_name, u.email AS user_email,
              s.name AS shop_name
       FROM support_reports r
       JOIN orders o ON o.id = r.order_id
       JOIN users u ON u.id = r.user_id
       JOIN shops s ON s.id = o.shop_id
       WHERE ($1::text IS NULL OR
              r.message ILIKE $1 ESCAPE '\\' OR
              o.order_number ILIKE $1 ESCAPE '\\' OR
              u.full_name ILIKE $1 ESCAPE '\\' OR
              u.email ILIKE $1 ESCAPE '\\')
         AND ($2::text IS NULL OR r.status = $2)
       ORDER BY
         CASE r.status WHEN 'open' THEN 0 WHEN 'in_progress' THEN 1 ELSE 2 END,
         r.created_at DESC
       LIMIT $3 OFFSET $4`,
      [...values, limit, offset],
    ),
    pool.query(
      `SELECT count(*)::int AS total
       FROM support_reports r
       JOIN orders o ON o.id = r.order_id
       JOIN users u ON u.id = r.user_id
       WHERE ($1::text IS NULL OR
              r.message ILIKE $1 ESCAPE '\\' OR
              o.order_number ILIKE $1 ESCAPE '\\' OR
              u.full_name ILIKE $1 ESCAPE '\\' OR
              u.email ILIKE $1 ESCAPE '\\')
         AND ($2::text IS NULL OR r.status = $2)`,
      values,
    ),
  ]);
  return {
    reports: reportsResult.rows,
    total: countResult.rows[0].total,
  };
}

async function updateSupportReport({
  reportId,
  actorUserId,
  status,
  resolutionNote,
}) {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const reportResult = await client.query(
      `SELECT id, status
       FROM support_reports
       WHERE id = $1
       FOR UPDATE`,
      [reportId],
    );
    const report = reportResult.rows[0];
    if (!report) {
      await client.query('ROLLBACK');
      return null;
    }

    const updatedResult = await client.query(
      `UPDATE support_reports
       SET status = $2,
           resolution_note = CASE WHEN $2 = 'resolved' THEN $3 ELSE NULL END,
           assigned_to_user_id = CASE
             WHEN $2 = 'in_progress' THEN $4
             WHEN $2 = 'open' THEN NULL
             ELSE assigned_to_user_id
           END,
           resolved_by_user_id = CASE
             WHEN $2 = 'resolved' THEN $4
             WHEN $2 = 'open' THEN NULL
             ELSE resolved_by_user_id
           END,
           resolved_at = CASE
             WHEN $2 = 'resolved' THEN now()
             WHEN $2 = 'open' THEN NULL
             ELSE resolved_at
           END,
           updated_at = now()
       WHERE id = $1
       RETURNING id, status, resolution_note, assigned_to_user_id,
                 resolved_by_user_id, resolved_at, updated_at`,
      [reportId, status, resolutionNote, actorUserId],
    );
    await client.query(
      `INSERT INTO audit_events (
         actor_user_id, action, resource_type, resource_id, metadata
       )
       VALUES ($1, 'support_report.status_changed', 'support_report', $2, $3)`,
      [
        actorUserId,
        reportId,
        { previous_status: report.status, new_status: status },
      ],
    );
    await client.query('COMMIT');
    return updatedResult.rows[0];
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }
}

module.exports = {
  findOrderHistoryForStaff,
  getAnalytics,
  listOrdersForStaff,
  listSupportReports,
  updateSupportReport,
};
