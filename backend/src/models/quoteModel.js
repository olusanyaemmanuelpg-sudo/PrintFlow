const { pool } = require('../database/pool');

async function findShopPrices(shopId) {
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

async function findCleanUpload(userId, uploadId) {
  const result = await pool.query(
    `SELECT id
     FROM uploads
     WHERE id = $1 AND user_id = $2
       AND scan_status = 'clean'
       AND lifecycle_status = 'ready'
       AND expires_at > now()
       AND deleted_at IS NULL`,
    [uploadId, userId],
  );
  return result.rows[0] || null;
}

async function insertQuote({
  userId,
  shopId,
  priceVersion,
  specs,
  subtotalKobo,
  deliveryFeeKobo,
  totalKobo,
  expiresAt,
}) {
  const result = await pool.query(
    `INSERT INTO quotes (
       user_id, shop_id, shop_price_version, specs,
       subtotal_kobo, delivery_fee_kobo, total_kobo, expires_at
     )
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8)
     RETURNING id, user_id, shop_id, shop_price_version, specs,
               subtotal_kobo, delivery_fee_kobo, total_kobo, currency,
               expires_at, created_at`,
    [
      userId,
      shopId,
      priceVersion,
      specs,
      subtotalKobo,
      deliveryFeeKobo,
      totalKobo,
      expiresAt,
    ],
  );
  return result.rows[0];
}

module.exports = { findCleanUpload, findShopPrices, insertQuote };
