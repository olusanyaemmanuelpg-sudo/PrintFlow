const { Router } = require('express');
const {
  acceptStaffInvitation,
  createStaffInvitation,
  decideWithdrawal,
  getAnalytics,
  getOrderHistory,
  getStaffProfile,
  listOrders,
  listSupportReports,
  listUsers,
  listWithdrawals,
  resetStaffMfa,
  updateSupportReport,
} = require('./admin.controller');
const { requireStaff, requireStaffPermission } = require('./staff.middleware');

/**
 * Builds the HTTP router for admin, staff, support, and payout governance endpoints.
 */
function createAdminRoutes({ authenticate }) {
  const router = Router();

  router.post('/admin/staff-invitations/accept', authenticate, acceptStaffInvitation);
  router.get('/admin/staff/me', authenticate, requireStaff, getStaffProfile);
  router.get(
    '/admin/users',
    authenticate,
    requireStaffPermission('users_read'),
    listUsers,
  );
  router.post(
    '/admin/staff/invitations',
    authenticate,
    requireStaffPermission('staff_manage'),
    createStaffInvitation,
  );
  router.post(
    '/admin/staff/mfa-reset',
    authenticate,
    requireStaffPermission('staff_manage'),
    resetStaffMfa,
  );
  router.get(
    '/admin/orders',
    authenticate,
    requireStaffPermission('orders_read'),
    listOrders,
  );
  router.get(
    '/admin/orders/:orderId',
    authenticate,
    requireStaffPermission('orders_read'),
    getOrderHistory,
  );
  router.get(
    '/admin/analytics',
    authenticate,
    requireStaffPermission('analytics_read'),
    getAnalytics,
  );
  router.get(
    '/admin/withdrawals',
    authenticate,
    requireStaffPermission('analytics_read'),
    listWithdrawals,
  );
  router.post(
    '/admin/withdrawals/:withdrawalId/decision',
    authenticate,
    requireStaffPermission('analytics_read'),
    decideWithdrawal,
  );
  router.get(
    '/admin/support/reports',
    authenticate,
    requireStaffPermission('support_manage'),
    listSupportReports,
  );
  router.patch(
    '/admin/support/reports/:reportId',
    authenticate,
    requireStaffPermission('support_manage'),
    updateSupportReport,
  );

  return router;
}

module.exports = { createAdminRoutes };
