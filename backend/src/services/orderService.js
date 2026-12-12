const crypto = require('node:crypto');
const { pool } = require('../database/pool');
const orderModel = require('../models/orderModel');
const {
  decryptDeliveryCode,
  encryptDeliveryCode,
} = require('./deliveryCodeEncryption');

const ACTIVE_DELIVERY_STATUSES = new Set([
  'claimed',
  'picked_up',
  'delivering',
]);

async function getOrderForUser(orderId, userId) {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const order = await orderModel.findOrderForUser(
      client,
      orderId,
      userId,
    );
    if (!order) {
      await client.query('COMMIT');
      return null;
    }

    const job = await orderModel.findDeliveryJobForOrder(client, order.id);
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
          await orderModel.updateDeliveryCode(client, job.id, {
            codeHash,
            codeCiphertext: encryptDeliveryCode(deliveryCode),
          });
        } else {
          deliveryCode = decryptDeliveryCode(job.delivery_code_ciphertext);
        }
      }
    }

    await client.query('COMMIT');
    return {
      ...order,
      delivery_status: job?.status || null,
      delivery_code: deliveryCode,
    };
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }
}

async function getTrackingForOrder(orderId, userId) {
  return orderModel.findTrackingForOrder(orderId, userId);
}

module.exports = {
  getOrderForUser,
  getTrackingForOrder,
};
