const { createAdminRoutes } = require('./internal/admin.routes');
const adminService = require('./internal/admin.service');
const staffService = require('./internal/staff.service');
const staffMiddleware = require('./internal/staff.middleware');

/**
 * Public entrypoint for the admin & staff governance module.
 */
module.exports = {
  createRoutes: createAdminRoutes,
  requireStaff: staffMiddleware.requireStaff,
  requireStaffPermission: staffMiddleware.requireStaffPermission,
  acceptStaffInvitation: staffService.acceptInvitation,
  createStaffInvitation: staffService.createInvitation,
  findStaffMembership: staffService.findMembership,
  resetStaffMfa: staffService.resetStaffMfa,
  findOrderHistoryForStaff: adminService.findOrderHistoryForStaff,
  getAnalytics: adminService.getAnalytics,
  listOrdersForStaff: adminService.listOrdersForStaff,
  listSupportReports: adminService.listSupportReports,
  updateSupportReport: adminService.updateSupportReport,
};
