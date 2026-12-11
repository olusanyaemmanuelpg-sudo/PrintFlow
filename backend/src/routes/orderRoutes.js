const crypto = require('node:crypto');
const { Router } = require('express');
const { authenticate } = require('../middleware/authenticate');
const { pool } = require('../database/pool');
const {
  decryptDeliveryCode,
  encryptDeliveryCode,
} = require('../services/deliveryCodeEncryption');

const router = Router();
const ACTIVE_DELIVERY_STATUSES = new Set([
  'claimed',
  'picked_up',
  'delivering',
]);

router.get('/orders/:orderId', authenticate, async (req, res, next) => {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const result = await client.query(
      `SELECT id, order_number, status, payment_status, total_kobo,
              currency, fulfillment_mode, created_at, updated_at
       FROM orders
       WHERE id = $1 AND user_id = $2`,
      [req.params.orderId, req.authUser.id],
    );
    const order = result.rows[0];
    if (!order) {
      await client.query('COMMIT');
      return res.status(404).json({
        error: { code: 'ORDER_NOT_FOUND', message: 'Order not found.' },
      });
    }

    const jobResult = await client.query(
      `SELECT id, status, delivery_code_hash, delivery_code_ciphertext,
              delivery_code_expires_at, failed_attempt_count
       FROM delivery_jobs
       WHERE order_id = $1
       FOR UPDATE`,
      [order.id],
    );
    const job = jobResult.rows[0];
    let deliveryCode = null;

    if (job && ACTIVE_DELIVERY_STATUSES.has(job.status)) {
      if (job.failed_attempt_count < 5) {
        const codeExpired =
          !job.delivery_code_expires_at ||
          new Date(job.delivery_code_expires_at) <= new Date();
        if (
          !job.delivery_code_hash ||
          !job.delivery_code_ciphertext ||
          codeExpired
        ) {
          deliveryCode = String(crypto.randomInt(100000, 1000000));
          const codeHash = crypto
            .createHash('sha256')
            .update(deliveryCode)
            .digest('hex');
          await client.query(
            `UPDATE delivery_jobs
             SET delivery_code_hash = $2,
                 delivery_code_ciphertext = $3,
                 delivery_code_expires_at = now() + interval '24 hours',
                 failed_attempt_count = 0,
                 version = version + 1
             WHERE id = $1`,
            [job.id, codeHash, encryptDeliveryCode(deliveryCode)],
          );
        } else {
          deliveryCode = decryptDeliveryCode(job.delivery_code_ciphertext);
        }
      }
    }

    await client.query('COMMIT');
    return res.json({
      order: {
        ...order,
        delivery_status: job?.status || null,
        delivery_code: deliveryCode,
      },
    });
  } catch (error) {
    await client.query('ROLLBACK');
    return next(error);
  } finally {
    client.release();
  }
});

module.exports = router;
