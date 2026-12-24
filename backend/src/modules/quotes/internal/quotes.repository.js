const { pool } = require('../../../database/pool');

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

async function findQuoteForOrder(client, quoteId, userId) {
  const result = await client.query(
    `SELECT id, user_id, shop_id, shop_price_version, specs,
            subtotal_kobo, delivery_fee_kobo, total_kobo, currency,
            expires_at > now() AS is_valid
     FROM quotes
     WHERE id = $1 AND user_id = $2
     FOR UPDATE`,
    [quoteId, userId],
  );
  return result.rows[0] || null;
}

module.exports = { findQuoteForOrder, insertQuote };
