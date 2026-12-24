const { createShopsRoutes } = require('./internal/shops.routes');
const shopsService = require('./internal/shops.service');
const shopsMiddleware = require('./internal/shops.middleware');

/**
 * Public entrypoint for the shops module.
 */
module.exports = {
  createRoutes: createShopsRoutes,
  requireShopOwner: shopsMiddleware.requireShopOwner,
  requireShopOwnerRole: shopsMiddleware.requireShopOwnerRole,
  canManageShop: shopsService.canManageShop,
  createPendingShop: shopsService.createPendingShop,
  creditOrderEarning: shopsService.creditOrderEarning,
  findApprovedOnlineShopWithPrices:
    shopsService.findApprovedOnlineShopWithPrices,
  verifyShopOpenForOrder: shopsService.verifyShopOpenForOrder,
  updateShopApproval: shopsService.updateShopApproval,
  updatePrices: shopsService.updatePrices,
  transitionOrder: shopsService.transitionOrder,
  isSupportedTransition: shopsService.isSupportedTransition,
};
