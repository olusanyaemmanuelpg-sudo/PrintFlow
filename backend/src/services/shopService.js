const { pool } = require('../database/pool');
const shopModel = require('../models/shopModel');

const SHOP_TRANSITIONS = {
  accepted: ['placed', 'paid'],
  printing: ['accepted'],
  ready: ['printing'],
  handed_to_rider: ['ready'],
  collected: ['ready', 'handed_to_rider'],
  cancelled: ['placed', 'paid', 'accepted'],
};

function isSupportedTransition(status) {
  return Object.hasOwn(SHOP_TRANSITIONS, status);
}

async function updatePrices({ shopId, prices, userId }) {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const shopExists = await shopModel.lockShopForPriceUpdate(client, shopId);
    if (!shopExists) {
      await client.query('ROLLBACK');
      return null;
    }
    const version = await shopModel.findNextPriceVersion(client, shopId);
    const insertedPrices = await shopModel.insertPrices(client, {
      shopId,
      version,
      prices,
      userId,
    });
    await client.query('COMMIT');
    return insertedPrices;
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }
}

async function transitionOrder({ orderId, userId, nextStatus, reason }) {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const order = await shopModel.findManagedOrderForUpdate(
      client,
      orderId,
      userId,
    );
    if (!order) {
      await client.query('ROLLBACK');
      return { kind: 'forbidden' };
    }
    if (!SHOP_TRANSITIONS[nextStatus].includes(order.status)) {
      await client.query('ROLLBACK');
      return { kind: 'invalid_transition', currentStatus: order.status };
    }
    if (nextStatus === 'cancelled' && order.payment_status === 'paid') {
      await client.query('ROLLBACK');
      return { kind: 'payment_review_required' };
    }
    if (
      nextStatus !== 'cancelled' &&
      order.payment_status !== 'paid'
    ) {
      await client.query('ROLLBACK');
      return { kind: 'payment_required' };
    }
    if (
      nextStatus === 'handed_to_rider' &&
      order.fulfillment_mode &&
      order.fulfillment_mode !== 'delivery'
    ) {
      await client.query('ROLLBACK');
      return { kind: 'invalid_transition', currentStatus: order.status };
    }
    if (
      nextStatus === 'collected' &&
      order.fulfillment_mode &&
      order.fulfillment_mode !== 'pickup'
    ) {
      await client.query('ROLLBACK');
      return { kind: 'invalid_transition', currentStatus: order.status };
    }

    await shopModel.updateOrderStatus(client, order.id, nextStatus);
    await shopModel.insertOrderStatusEvent(client, {
      orderId: order.id,
      previousStatus: order.status,
      newStatus: nextStatus,
      userId,
      reason,
    });
    if (
      nextStatus === 'collected' &&
      order.payment_status === 'paid' &&
      order.subtotal_kobo &&
      BigInt(order.subtotal_kobo) > 0n
    ) {
      await shopModel.creditOrderEarning(client, {
        shopId: order.shop_id,
        orderId: order.id,
        amountKobo: order.subtotal_kobo,
      });
    }
    await client.query('COMMIT');
    return { kind: 'updated', order: { id: order.id, status: nextStatus } };
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }
}

module.exports = { isSupportedTransition, transitionOrder, updatePrices };
