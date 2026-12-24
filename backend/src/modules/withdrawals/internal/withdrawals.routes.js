const { Router } = require('express');
const {
  createRiderWithdrawal,
  createShopWithdrawal,
  listRiderWithdrawals,
  listShopWithdrawals,
} = require('./withdrawals.controller');

/**
 * Builds the HTTP router for rider and shop withdrawals with injected auth/ownership guards.
 */
function createWithdrawalsRoutes({
  authenticate,
  requireRider,
  requireShopOwner,
}) {
  const router = Router();

  router.get('/riders/me/withdrawals', authenticate, requireRider, listRiderWithdrawals);
  router.post('/riders/me/withdrawals', authenticate, requireRider, createRiderWithdrawal);
  router.get('/shops/:shopId/withdrawals', authenticate, requireShopOwner, listShopWithdrawals);
  router.post('/shops/:shopId/withdrawals', authenticate, requireShopOwner, createShopWithdrawal);

  return router;
}

module.exports = { createWithdrawalsRoutes };
