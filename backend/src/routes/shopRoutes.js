const { Router } = require('express');
const { authenticate } = require('../middleware/authenticate');
const { pool } = require('../database/pool');

const router = Router();

router.get('/shops', async (req, res, next) => {
  try {
    const result = await pool.query(`
      SELECT id, name, address, phone, rating_sum, rating_count,
             availability_status
      FROM shops
      WHERE approval_status = 'approved'
      ORDER BY name
    `);
    res.json({ shops: result.rows });
  } catch (error) {
    next(error);
  }
});

router.get('/shops/:shopId', async (req, res, next) => {
  try {
    const result = await pool.query(
      `SELECT id, name, address, phone, rating_sum, rating_count,
              availability_status
       FROM shops
       WHERE id = $1 AND approval_status = 'approved'`,
      [req.params.shopId],
    );
    if (!result.rows[0]) {
      return res.status(404).json({ error: { code: 'SHOP_NOT_FOUND', message: 'Shop not found.' } });
    }
    return res.json({ shop: result.rows[0] });
  } catch (error) {
    return next(error);
  }
});

router.get('/shops/:shopId/prices', async (req, res, next) => {
  try {
    const result = await pool.query(
      `SELECT id, version, black_white_per_page_kobo, colour_per_page_kobo,
              spiral_per_copy_kobo, hardcover_per_copy_kobo, effective_at
       FROM shop_prices
       WHERE shop_id = $1
       ORDER BY version DESC
       LIMIT 1`,
      [req.params.shopId],
    );
    res.json({ prices: result.rows[0] || null });
  } catch (error) {
    next(error);
  }
});

async function requireShopOwner(req, res, next) {
  const result = await pool.query(
    `SELECT 1
     FROM shops s
     LEFT JOIN shop_members sm
       ON sm.shop_id = s.id AND sm.user_id = $2 AND sm.revoked_at IS NULL
     WHERE s.id = $1 AND (s.owner_user_id = $2 OR sm.user_id IS NOT NULL)`,
    [req.params.shopId, req.authUser.id],
  );
  if (!result.rows[0]) {
    return res.status(403).json({ error: { code: 'SHOP_FORBIDDEN', message: 'You cannot manage this shop.' } });
  }
  return next();
}

router.put('/shops/:shopId/prices', authenticate, requireShopOwner, async (req, res, next) => {
  const fields = [
    'black_white_per_page_kobo',
    'colour_per_page_kobo',
    'spiral_per_copy_kobo',
    'hardcover_per_copy_kobo',
  ];
  const values = fields.map((field) => req.body?.[field]);
  if (values.some((value) => !Number.isSafeInteger(value) || value < 0)) {
    return res.status(400).json({ error: { code: 'INVALID_PRICES', message: 'Prices must be non-negative integer kobo values.' } });
  }

  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const versionResult = await client.query(
      'SELECT COALESCE(MAX(version), 0) + 1 AS version FROM shop_prices WHERE shop_id = $1',
      [req.params.shopId],
    );
    const version = versionResult.rows[0].version;
    const result = await client.query(
      `INSERT INTO shop_prices (
        shop_id, version, black_white_per_page_kobo, colour_per_page_kobo,
        spiral_per_copy_kobo, hardcover_per_copy_kobo, updated_by
      ) VALUES ($1,$2,$3,$4,$5,$6,$7)
      RETURNING *`,
      [req.params.shopId, version, ...values, req.authUser.id],
    );
    await client.query('COMMIT');
    return res.status(201).json({ prices: result.rows[0] });
  } catch (error) {
    await client.query('ROLLBACK');
    return next(error);
  } finally {
    client.release();
  }
});

router.patch('/shops/:shopId/availability', authenticate, requireShopOwner, async (req, res, next) => {
  const status = req.body?.availability_status;
  if (!['online', 'offline'].includes(status)) {
    return res.status(400).json({ error: { code: 'INVALID_AVAILABILITY', message: 'Availability must be online or offline.' } });
  }
  try {
    await pool.query(
      'UPDATE shops SET availability_status = $2, updated_at = now() WHERE id = $1',
      [req.params.shopId, status],
    );
    res.json({ availability_status: status });
  } catch (error) {
    next(error);
  }
});

router.get('/shops/:shopId/orders', authenticate, requireShopOwner, async (req, res, next) => {
  try {
    const result = await pool.query(
      `SELECT id, order_number, user_id, status, payment_status, total_kobo,
              currency, fulfillment_mode, created_at, updated_at
       FROM orders
       WHERE shop_id = $1
       ORDER BY created_at DESC
       LIMIT 200`,
      [req.params.shopId],
    );
    res.json({ orders: result.rows });
  } catch (error) {
    next(error);
  }
});

router.get('/shops/:shopId/dashboard', authenticate, requireShopOwner, async (req, res, next) => {
  try {
    const result = await pool.query(
      `SELECT
         COUNT(*)::integer AS order_count,
         COUNT(*) FILTER (WHERE status IN ('placed','paid','accepted','printing','ready','handed_to_rider'))::integer AS active_orders,
         COUNT(*) FILTER (WHERE status IN ('delivered','collected'))::integer AS completed_orders,
         COALESCE(SUM(total_kobo) FILTER (WHERE payment_status = 'paid'), 0)::bigint AS paid_revenue_kobo
       FROM orders
       WHERE shop_id = $1`,
      [req.params.shopId],
    );
    res.json({ dashboard: result.rows[0] });
  } catch (error) {
    next(error);
  }
});

const SHOP_TRANSITIONS = {
  accepted: ['placed', 'paid'],
  printing: ['accepted'],
  ready: ['printing'],
  handed_to_rider: ['ready'],
  collected: ['ready', 'handed_to_rider'],
  cancelled: ['placed', 'paid', 'accepted'],
};

router.post('/orders/:orderId/transitions', authenticate, async (req, res, next) => {
  const nextStatus = req.body?.status;
  if (!Object.hasOwn(SHOP_TRANSITIONS, nextStatus)) {
    return res.status(400).json({ error: { code: 'INVALID_TRANSITION', message: 'Invalid shop status transition.' } });
  }

  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const orderResult = await client.query(
      `SELECT o.id, o.status, o.shop_id, o.payment_status
       FROM orders o
       JOIN shops s ON s.id = o.shop_id
       LEFT JOIN shop_members sm
         ON sm.shop_id = s.id AND sm.user_id = $2 AND sm.revoked_at IS NULL
       WHERE o.id = $1
         AND (s.owner_user_id = $2 OR sm.user_id IS NOT NULL)
       FOR UPDATE OF o`,
      [req.params.orderId, req.authUser.id],
    );
    const order = orderResult.rows[0];
    if (!order) {
      await client.query('ROLLBACK');
      return res.status(403).json({ error: { code: 'ORDER_FORBIDDEN', message: 'You cannot manage this order.' } });
    }
    if (!SHOP_TRANSITIONS[nextStatus].includes(order.status)) {
      await client.query('ROLLBACK');
      return res.status(409).json({ error: { code: 'INVALID_TRANSITION', message: `Cannot transition from ${order.status}.` } });
    }
    if (['accepted', 'printing'].includes(nextStatus) && order.payment_status !== 'paid') {
      await client.query('ROLLBACK');
      return res.status(409).json({ error: { code: 'PAYMENT_REQUIRED', message: 'Payment must be confirmed before fulfillment.' } });
    }

    await client.query(
      'UPDATE orders SET status = $2, version = version + 1, updated_at = now() WHERE id = $1',
      [order.id, nextStatus],
    );
    await client.query(
      `INSERT INTO order_status_events
       (order_id, previous_status, new_status, actor_user_id, reason)
       VALUES ($1,$2,$3,$4,$5)`,
      [order.id, order.status, nextStatus, req.authUser.id, req.body?.reason || null],
    );
    await client.query('COMMIT');
    return res.json({ order: { id: order.id, status: nextStatus } });
  } catch (error) {
    await client.query('ROLLBACK');
    return next(error);
  } finally {
    client.release();
  }
});

module.exports = router;
