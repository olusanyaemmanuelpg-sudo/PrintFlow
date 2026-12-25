const { pool } = require('../../../database/pool');
const shopsRepository = require('./shops.repository');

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
    const shopExists = await shopsRepository.lockShopForPriceUpdate(
      client,
      shopId,
    );
    if (!shopExists) {
      await client.query('ROLLBACK');
      return null;
    }
    const version = await shopsRepository.findNextPriceVersion(client, shopId);
    const insertedPrices = await shopsRepository.insertPrices(client, {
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
    const order = await shopsRepository.findManagedOrderForUpdate(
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

    await shopsRepository.updateOrderStatus(client, order.id, nextStatus);
    await shopsRepository.insertOrderStatusEvent(client, {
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
      await shopsRepository.creditOrderEarning(client, {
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

function listApprovedShops() {
  return shopsRepository.listApprovedShops();
}

function listManagedShops(userId) {
  return shopsRepository.listManagedShops(userId);
}

function findApprovedShop(shopId) {
  return shopsRepository.findApprovedShop(shopId);
}

function findLatestPrices(shopId) {
  return shopsRepository.findLatestPrices(shopId);
}

function setAvailability(shopId, status) {
  return shopsRepository.setAvailability(shopId, status);
}

function updateShopProfile(payload) {
  return shopsRepository.updateShopProfile(payload);
}

function listShopOrders(shopId) {
  return shopsRepository.listOrders(shopId);
}

function getShopDashboard(shopId) {
  return shopsRepository.getDashboard(shopId);
}

function canManageShop(shopId, userId) {
  return shopsRepository.canManageShop(shopId, userId);
}

function findApprovedOnlineShopWithPrices(shopId) {
  return shopsRepository.findApprovedOnlineShopWithPrices(shopId);
}

async function verifyShopOpenForOrder(client, shopId) {
  await shopsRepository.lockShopForShare(client, shopId);
  return shopsRepository.findCurrentPriceVersion(client, shopId);
}

function creditOrderEarning(client, payload) {
  return shopsRepository.creditOrderEarning(client, payload);
}

function createPendingShop(client, payload) {
  return shopsRepository.createPendingShop(client, payload);
}

function updateShopApproval(client, shopId, status) {
  return shopsRepository.updateShopApproval(client, shopId, status);
}

module.exports = {
  canManageShop,
  createPendingShop,
  creditOrderEarning,
  findApprovedOnlineShopWithPrices,
  findApprovedShop,
  findLatestPrices,
  getShopDashboard,
  isSupportedTransition,
  listApprovedShops,
  listManagedShops,
  listShopOrders,
  setAvailability,
  transitionOrder,
  updatePrices,
  updateShopProfile,
  updateShopApproval,
  verifyShopOpenForOrder,
};
