const { Router } = require('express');
const {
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
} = require('./shops.controller');
const {
  requireShopOwner,
  requireShopOwnerRole,
} = require('./shops.middleware');

/**
 * Builds the HTTP router for the shops domain with injected auth middleware.
 */
function createShopsRoutes({ authenticate }) {
  const router = Router();

  router.get('/shops', listShops);
  router.get('/shops/me', authenticate, requireShopOwnerRole, listMyShops);
  router.get('/shops/:shopId', getShop);
  router.get('/shops/:shopId/prices', getShopPrices);
  router.patch('/shops/:shopId/profile', authenticate, requireShopOwner, updateShopProfile);
  router.put('/shops/:shopId/prices', authenticate, requireShopOwner, updateShopPrices);
  router.patch('/shops/:shopId/availability', authenticate, requireShopOwner, updateShopAvailability);
  router.get('/shops/:shopId/orders', authenticate, requireShopOwner, listShopOrders);
  router.get('/shops/:shopId/dashboard', authenticate, requireShopOwner, getShopDashboard);
  router.post('/orders/:orderId/transitions', authenticate, transitionShopOrder);

  return router;
}

module.exports = { createShopsRoutes };
