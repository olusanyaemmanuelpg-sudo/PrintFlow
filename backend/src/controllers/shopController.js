const shopModel = require('../models/shopModel');
const shopService = require('../services/shopService');

async function listShops(req, res, next) {
  try {
    const shops = await shopModel.listApprovedShops();
    return res.json({ shops });
  } catch (error) {
    return next(error);
  }
}

async function listMyShops(req, res, next) {
  try {
    const shops = await shopModel.listManagedShops(req.authUser.id);
    return res.json({ shops });
  } catch (error) {
    return next(error);
  }
}

async function getShop(req, res, next) {
  try {
    const shop = await shopModel.findApprovedShop(req.params.shopId);
    if (!shop) {
      return res.status(404).json({
        error: { code: 'SHOP_NOT_FOUND', message: 'Shop not found.' },
      });
    }
    return res.json({ shop });
  } catch (error) {
    return next(error);
  }
}

async function getShopPrices(req, res, next) {
  try {
    const prices = await shopModel.findLatestPrices(req.params.shopId);
    return res.json({ prices });
  } catch (error) {
    return next(error);
  }
}

async function updateShopPrices(req, res, next) {
  const fields = [
    'black_white_per_page_kobo',
    'colour_per_page_kobo',
    'spiral_per_copy_kobo',
    'hardcover_per_copy_kobo',
  ];
  const prices = fields.map((field) => req.body?.[field]);
  if (prices.some((price) => !Number.isSafeInteger(price) || price < 0)) {
    return res.status(400).json({
      error: {
        code: 'INVALID_PRICES',
        message: 'Prices must be non-negative integer kobo values.',
      },
    });
  }

  try {
    const savedPrices = await shopService.updatePrices({
      shopId: req.params.shopId,
      prices,
      userId: req.authUser.id,
    });
    return res.status(201).json({ prices: savedPrices });
  } catch (error) {
    return next(error);
  }
}

async function updateShopAvailability(req, res, next) {
  const status = req.body?.availability_status;
  if (!['online', 'offline'].includes(status)) {
    return res.status(400).json({
      error: {
        code: 'INVALID_AVAILABILITY',
        message: 'Availability must be online or offline.',
      },
    });
  }
  try {
    await shopModel.setAvailability(req.params.shopId, status);
    return res.json({ availability_status: status });
  } catch (error) {
    return next(error);
  }
}

async function listShopOrders(req, res, next) {
  try {
    const orders = await shopModel.listOrders(req.params.shopId);
    return res.json({ orders });
  } catch (error) {
    return next(error);
  }
}

async function getShopDashboard(req, res, next) {
  try {
    const dashboard = await shopModel.getDashboard(req.params.shopId);
    return res.json({ dashboard });
  } catch (error) {
    return next(error);
  }
}

async function transitionShopOrder(req, res, next) {
  const nextStatus = req.body?.status;
  if (!shopService.isSupportedTransition(nextStatus)) {
    return res.status(400).json({
      error: {
        code: 'INVALID_TRANSITION',
        message: 'Invalid shop status transition.',
      },
    });
  }

  try {
    const result = await shopService.transitionOrder({
      orderId: req.params.orderId,
      userId: req.authUser.id,
      nextStatus,
      reason: req.body?.reason || null,
    });
    if (result.kind === 'forbidden') {
      return res.status(403).json({
        error: {
          code: 'ORDER_FORBIDDEN',
          message: 'You cannot manage this order.',
        },
      });
    }
    if (result.kind === 'invalid_transition') {
      return res.status(409).json({
        error: {
          code: 'INVALID_TRANSITION',
          message: `Cannot transition from ${result.currentStatus}.`,
        },
      });
    }
    if (result.kind === 'payment_required') {
      return res.status(409).json({
        error: {
          code: 'PAYMENT_REQUIRED',
          message: 'Payment must be confirmed before fulfillment.',
        },
      });
    }
    if (result.kind === 'payment_review_required') {
      return res.status(409).json({
        error: {
          code: 'PAYMENT_REVIEW_REQUIRED',
          message: 'A paid order cannot be cancelled until a refund process is available.',
        },
      });
    }
    return res.json({ order: result.order });
  } catch (error) {
    return next(error);
  }
}

module.exports = {
  getShop,
  getShopDashboard,
  getShopPrices,
  listShopOrders,
  listMyShops,
  listShops,
  transitionShopOrder,
  updateShopAvailability,
  updateShopPrices,
};
