const shopsService = require('./shops.service');

async function listShops(req, res, next) {
  try {
    const shops = await shopsService.listApprovedShops();
    return res.json({ shops });
  } catch (error) {
    return next(error);
  }
}

async function listMyShops(req, res, next) {
  try {
    const shops = await shopsService.listManagedShops(req.authUser.id);
    return res.json({ shops });
  } catch (error) {
    return next(error);
  }
}

async function getShop(req, res, next) {
  try {
    const shop = await shopsService.findApprovedShop(req.params.shopId);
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
    const prices = await shopsService.findLatestPrices(req.params.shopId);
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
    const savedPrices = await shopsService.updatePrices({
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
    await shopsService.setAvailability(req.params.shopId, status);
    return res.json({ availability_status: status });
  } catch (error) {
    return next(error);
  }
}

async function updateShopProfile(req, res, next) {
  const body = req.body || {};
  const hasSeoTitle = Object.hasOwn(body, 'seo_title');
  const hasSeoDescription = Object.hasOwn(body, 'seo_description');
  const hasLatitude = Object.hasOwn(body, 'latitude');
  const hasLongitude = Object.hasOwn(body, 'longitude');
  const seoTitle = req.body?.seo_title;
  const seoDescription = req.body?.seo_description;
  const { latitude, longitude } = body;
  const validText =
    (!hasSeoTitle ||
      seoTitle == null ||
      (typeof seoTitle === 'string' && seoTitle.length <= 70)) &&
    (!hasSeoDescription ||
      seoDescription == null ||
      (typeof seoDescription === 'string' && seoDescription.length <= 160));
  const validCoordinates =
    hasLatitude === hasLongitude &&
    (!hasLatitude ||
      (latitude == null && longitude == null) ||
      (typeof latitude === 'number' &&
        typeof longitude === 'number' &&
        Number.isFinite(latitude) &&
        Number.isFinite(longitude) &&
        latitude >= -90 &&
        latitude <= 90 &&
        longitude >= -180 &&
        longitude <= 180));
  if ((!hasSeoTitle && !hasSeoDescription && !hasLatitude) || !validText || !validCoordinates) {
    return res.status(400).json({
      error: {
        code: 'INVALID_SHOP_PROFILE',
        message: 'SEO text or location coordinates are invalid.',
      },
    });
  }
  try {
    const shop = await shopsService.updateShopProfile({
      shopId: req.params.shopId,
      hasSeoTitle,
      seoTitle: seoTitle?.trim() || null,
      hasSeoDescription,
      seoDescription: seoDescription?.trim() || null,
      hasLocation: hasLatitude,
      latitude: latitude == null ? null : latitude,
      longitude: longitude == null ? null : longitude,
    });
    return res.json({ shop });
  } catch (error) {
    return next(error);
  }
}

async function listShopOrders(req, res, next) {
  try {
    const orders = await shopsService.listShopOrders(req.params.shopId);
    return res.json({ orders });
  } catch (error) {
    return next(error);
  }
}

async function getShopDashboard(req, res, next) {
  try {
    const dashboard = await shopsService.getShopDashboard(req.params.shopId);
    return res.json({ dashboard });
  } catch (error) {
    return next(error);
  }
}

async function transitionShopOrder(req, res, next) {
  const nextStatus = req.body?.status;
  if (!shopsService.isSupportedTransition(nextStatus)) {
    return res.status(400).json({
      error: {
        code: 'INVALID_TRANSITION',
        message: 'Invalid shop status transition.',
      },
    });
  }

  try {
    const result = await shopsService.transitionOrder({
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
  listMyShops,
  listShopOrders,
  listShops,
  transitionShopOrder,
  updateShopAvailability,
  updateShopProfile,
  updateShopPrices,
};
