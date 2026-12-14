const staffModel = require('../models/staffModel');

const STAFF_ROLE_PERMISSIONS = {
  administrator: new Set([
    'application_review',
    'users_read',
    'orders_read',
    'analytics_read',
    'support_manage',
    'staff_manage',
  ]),
  reviewer: new Set(['application_review']),
  support: new Set(['orders_read', 'support_manage']),
};

function requireStaffPermission(permission) {
  return async function staffPermission(req, res, next) {
    if (!req.authUser.roles?.includes('staff')) {
      return res.status(403).json({
        error: { code: 'STAFF_REQUIRED', message: 'Staff access required.' },
      });
    }

    try {
      const membership = await staffModel.findMembership(req.authUser.id);
      if (!membership) {
        return res.status(403).json({
          error: {
            code: 'STAFF_PERMISSION_REQUIRED',
            message: 'Your staff account has no assigned permissions.',
          },
        });
      }
      if (!STAFF_ROLE_PERMISSIONS[membership.staff_role]?.has(permission)) {
        return res.status(403).json({
          error: {
            code: 'STAFF_PERMISSION_REQUIRED',
            message: 'You do not have permission to perform this action.',
          },
        });
      }

      req.staffRole = membership.staff_role;
      return next();
    } catch (error) {
      return next(error);
    }
  };
}

module.exports = { requireStaffPermission };
