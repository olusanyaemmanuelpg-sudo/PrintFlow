const { pool } = require('../../../database/pool');

async function listApprovedShops() {
  const result = await pool.query(`
    SELECT id, name, address, phone, rating_sum, rating_count,
           availability_status, latitude, longitude, seo_title, seo_description
    FROM shops
    WHERE approval_status = 'approved'
    ORDER BY name
  `);
  return result.rows;
}

async function listManagedShops(userId) {
  const result = await pool.query(
    `SELECT DISTINCT s.id, s.name, s.address, s.phone,
           s.approval_status, s.availability_status, s.latitude, s.longitude,
           s.seo_title, s.seo_description
     FROM shops s
     LEFT JOIN shop_members sm
       ON sm.shop_id = s.id AND sm.user_id = $1 AND sm.revoked_at IS NULL
     WHERE s.owner_user_id = $1 OR sm.user_id IS NOT NULL
     ORDER BY s.name`,
    [userId],
  );
  return result.rows;
}

async function findApprovedShop(shopId) {
  const result = await pool.query(
    `SELECT id, name, address, phone, rating_sum, rating_count,
            availability_status, latitude, longitude, seo_title, seo_description
     FROM shops
     WHERE id = $1 AND approval_status = 'approved'`,
    [shopId],
  );
  return result.rows[0] || null;
}

async function findApprovedOnlineShopWithPrices(shopId) {
  const result = await pool.query(
    `SELECT s.id AS shop_id, s.name AS shop_name, p.version,
            p.black_white_per_page_kobo, p.colour_per_page_kobo,
            p.spiral_per_copy_kobo, p.hardcover_per_copy_kobo
     FROM shops s
     JOIN LATERAL (
       SELECT version, black_white_per_page_kobo, colour_per_page_kobo,
              spiral_per_copy_kobo, hardcover_per_copy_kobo
       FROM shop_prices
       WHERE shop_id = s.id
       ORDER BY version DESC
       LIMIT 1
     ) p ON true
     WHERE s.id = $1
       AND s.approval_status = 'approved'
       AND s.availability_status = 'online'`,
    [shopId],
  );
  return result.rows[0] || null;
}

async function findCurrentPriceVersion(client, shopId) {
  const result = await client.query(
    `SELECT s.approval_status, s.availability_status,
            (SELECT MAX(version) FROM shop_prices WHERE shop_id = s.id) AS version
     FROM shops s
     WHERE s.id = $1`,
    [shopId],
  );
  return result.rows[0] || null;
}

async function lockShopForShare(client, shopId) {
  await client.query('SELECT id FROM shops WHERE id = $1 FOR SHARE', [shopId]);
}

async function findLatestPrices(shopId) {
  const result = await pool.query(
    `SELECT id, version, black_white_per_page_kobo, colour_per_page_kobo,
            spiral_per_copy_kobo, hardcover_per_copy_kobo, effective_at
     FROM shop_prices
     WHERE shop_id = $1
     ORDER BY version DESC
     LIMIT 1`,
    [shopId],
  );
  return result.rows[0] || null;
}

async function canManageShop(shopId, userId) {
  const result = await pool.query(
    `SELECT 1
     FROM shops s
     LEFT JOIN shop_members sm
       ON sm.shop_id = s.id AND sm.user_id = $2 AND sm.revoked_at IS NULL
     WHERE s.id = $1 AND (s.owner_user_id = $2 OR sm.user_id IS NOT NULL)`,
    [shopId, userId],
  );
  return Boolean(result.rows[0]);
}

async function insertPrices(
  client,
  { shopId, version, prices, userId },
) {
  const result = await client.query(
    `INSERT INTO shop_prices (
      shop_id, version, black_white_per_page_kobo, colour_per_page_kobo,
      spiral_per_copy_kobo, hardcover_per_copy_kobo, updated_by
    ) VALUES ($1,$2,$3,$4,$5,$6,$7)
    RETURNING *`,
    [shopId, version, ...prices, userId],
  );
  return result.rows[0];
}

async function findNextPriceVersion(client, shopId) {
  const result = await client.query(
    'SELECT COALESCE(MAX(version), 0) + 1 AS version FROM shop_prices WHERE shop_id = $1',
    [shopId],
  );
  return result.rows[0].version;
}

async function lockShopForPriceUpdate(client, shopId) {
  const result = await client.query(
    'SELECT id FROM shops WHERE id = $1 FOR UPDATE',
    [shopId],
  );
  return Boolean(result.rows[0]);
}

async function setAvailability(shopId, status) {
  await pool.query(
    'UPDATE shops SET availability_status = $2, updated_at = now() WHERE id = $1',
    [shopId, status],
  );
}

async function updateShopProfile({
  shopId,
  hasSeoTitle,
  seoTitle,
  hasSeoDescription,
  seoDescription,
  hasLocation,
  latitude,
  longitude,
}) {
  const result = await pool.query(
    `UPDATE shops
     SET seo_title = CASE WHEN $2 THEN $3 ELSE seo_title END,
         seo_description = CASE WHEN $4 THEN $5 ELSE seo_description END,
         latitude = CASE WHEN $6 THEN $7 ELSE latitude END,
         longitude = CASE WHEN $6 THEN $8 ELSE longitude END,
         updated_at = now()
     WHERE id = $1
     RETURNING id, name, address, latitude, longitude, seo_title, seo_description`,
    [
      shopId,
      hasSeoTitle,
      seoTitle,
      hasSeoDescription,
      seoDescription,
      hasLocation,
      latitude,
      longitude,
    ],
  );
  return result.rows[0] || null;
}

async function createPendingShop(client, { ownerUserId, name, address, phone }) {
  const result = await client.query(
    `INSERT INTO shops (owner_user_id, name, address, phone, approval_status)
     VALUES ($1, $2, $3, $4, 'pending')
     RETURNING id`,
    [ownerUserId, name, address, phone],
  );
  return result.rows[0].id;
}

async function updateShopApproval(client, shopId, status) {
  if (!shopId) return;
  await client.query(
    `UPDATE shops
     SET approval_status = $2::varchar,
         availability_status = CASE WHEN $2::varchar = 'approved' THEN 'offline'
                                    ELSE availability_status END,
         updated_at = now()
     WHERE id = $1`,
    [shopId, status],
  );
}

async function listOrders(shopId) {
  const result = await pool.query(
    `SELECT id, order_number, user_id, upload_id, status, payment_status,
            subtotal_kobo, delivery_fee_kobo, total_kobo, currency,
            fulfillment_mode, destination, specs, created_at, updated_at
     FROM orders
     WHERE shop_id = $1
     ORDER BY created_at DESC
     LIMIT 200`,
    [shopId],
  );
  return result.rows;
}

async function getDashboard(shopId) {
  const result = await pool.query(
    `SELECT
       COUNT(*)::integer AS order_count,
       COUNT(*) FILTER (WHERE status IN ('placed','paid','accepted','printing','ready','handed_to_rider'))::integer AS active_orders,
       COUNT(*) FILTER (WHERE status IN ('delivered','collected'))::integer AS completed_orders,
       COALESCE(SUM(subtotal_kobo) FILTER (WHERE payment_status = 'paid'), 0)::bigint AS paid_revenue_kobo,
       COALESCE(
         SUM(subtotal_kobo) FILTER (
           WHERE payment_status = 'paid'
             AND status NOT IN ('delivered', 'collected', 'cancelled')
         ),
         0
       )::bigint AS pending_balance_kobo,
       COALESCE(
         (SELECT balance_kobo FROM shop_ledger_accounts WHERE shop_id = $1),
         0
       )::bigint AS available_balance_kobo,
       COALESCE(
         (SELECT SUM(amount_kobo) FROM shop_ledger_entries
          WHERE shop_id = $1 AND entry_type = 'withdrawal'),
         0
       )::bigint AS withdrawn_kobo
     FROM orders
     WHERE shop_id = $1`,
    [shopId],
  );
  return result.rows[0];
}

async function findManagedOrderForUpdate(client, orderId, userId) {
  const result = await client.query(
    `SELECT o.id, o.status, o.shop_id, o.payment_status,
            o.fulfillment_mode, o.subtotal_kobo
     FROM orders o
     JOIN shops s ON s.id = o.shop_id
     LEFT JOIN shop_members sm
       ON sm.shop_id = s.id AND sm.user_id = $2 AND sm.revoked_at IS NULL
     WHERE o.id = $1
       AND (s.owner_user_id = $2 OR sm.user_id IS NOT NULL)
     FOR UPDATE OF o`,
    [orderId, userId],
  );
  return result.rows[0] || null;
}

async function creditOrderEarning(client, { shopId, orderId, amountKobo }) {
  if (BigInt(amountKobo) <= 0n) return false;
  await client.query(
    `INSERT INTO shop_ledger_accounts (shop_id)
     VALUES ($1) ON CONFLICT (shop_id) DO NOTHING`,
    [shopId],
  );
  await client.query(
    'SELECT balance_kobo FROM shop_ledger_accounts WHERE shop_id = $1 FOR UPDATE',
    [shopId],
  );
  const inserted = await client.query(
    `INSERT INTO shop_ledger_entries (shop_id, entry_type, amount_kobo, order_id)
     VALUES ($1, 'earning', $2, $3)
     ON CONFLICT DO NOTHING
     RETURNING id`,
    [shopId, amountKobo, orderId],
  );
  if (!inserted.rowCount) return false;

  await client.query(
    `UPDATE shop_ledger_accounts
     SET balance_kobo = balance_kobo + $2, updated_at = now()
     WHERE shop_id = $1`,
    [shopId, amountKobo],
  );
  return true;
}

async function updateOrderStatus(client, orderId, status) {
  await client.query(
    'UPDATE orders SET status = $2, version = version + 1, updated_at = now() WHERE id = $1',
    [orderId, status],
  );
}

async function insertOrderStatusEvent(
  client,
  { orderId, previousStatus, newStatus, userId, reason },
) {
  await client.query(
    `INSERT INTO order_status_events
     (order_id, previous_status, new_status, actor_user_id, reason)
     VALUES ($1,$2,$3,$4,$5)`,
    [orderId, previousStatus, newStatus, userId, reason],
  );
}

module.exports = {
  canManageShop,
  createPendingShop,
  creditOrderEarning,
  findApprovedOnlineShopWithPrices,
  findApprovedShop,
  findCurrentPriceVersion,
  findLatestPrices,
  findManagedOrderForUpdate,
  findNextPriceVersion,
  getDashboard,
  insertOrderStatusEvent,
  insertPrices,
  listApprovedShops,
  listManagedShops,
  listOrders,
  lockShopForPriceUpdate,
  lockShopForShare,
  setAvailability,
  updateOrderStatus,
  updateShopProfile,
  updateShopApproval,
};
