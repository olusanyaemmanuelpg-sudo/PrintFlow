const { Router } = require('express');
const {
  listShops,
  listMyShops,
  getShop,
  getShopPrices,
  updateShopPrices,
  updateShopAvailability,
  listShopOrders,
  getShopDashboard,
  transitionShopOrder,
} = require('../controllers/shopController');
const {
  createShopWithdrawal,
  listShopWithdrawals,
} = require('../controllers/withdrawalController');
const { authenticate } = require('../middleware/authenticate');
const {
  requireShopOwner,
  requireShopOwnerRole,
} = require('../middleware/shopAuthorization');

const router = Router();

router.get('/shops', listShops);
router.get('/shops/me', authenticate, requireShopOwnerRole, listMyShops);
router.get('/shops/:shopId', getShop);

router.get('/shops/:shopId/prices', getShopPrices);

router.put('/shops/:shopId/prices', authenticate, requireShopOwner, updateShopPrices);

router.patch('/shops/:shopId/availability', authenticate, requireShopOwner, updateShopAvailability);

router.get('/shops/:shopId/orders', authenticate, requireShopOwner, listShopOrders);

router.get('/shops/:shopId/dashboard', authenticate, requireShopOwner, getShopDashboard);

router.get('/shops/:shopId/withdrawals', authenticate, requireShopOwner, listShopWithdrawals);
router.post('/shops/:shopId/withdrawals', authenticate, requireShopOwner, createShopWithdrawal);

router.post('/orders/:orderId/transitions', authenticate, transitionShopOrder);

module.exports = router;
