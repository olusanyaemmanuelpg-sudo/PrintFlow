const userModel = require('../models/userModel');

const USER_ROLES = new Set(['student', 'rider', 'shop_owner', 'staff']);

async function listUsers(req, res, next) {
  const search = typeof req.query.search === 'string' ? req.query.search.trim() : '';
  const role = req.query.role || null;
  const limit = Number(req.query.limit || 25);
  const offset = Number(req.query.offset || 0);

  if (search.length > 100) {
    return res.status(400).json({
      error: { code: 'INVALID_SEARCH', message: 'Search must be 100 characters or fewer.' },
    });
  }
  if (role && !USER_ROLES.has(role)) {
    return res.status(400).json({
      error: { code: 'INVALID_USER_ROLE', message: 'Choose a supported user role.' },
    });
  }
  if (!Number.isInteger(limit) || limit < 1 || limit > 100) {
    return res.status(400).json({
      error: { code: 'INVALID_LIMIT', message: 'Limit must be between 1 and 100.' },
    });
  }
  if (!Number.isInteger(offset) || offset < 0 || offset > 1_000_000) {
    return res.status(400).json({
      error: { code: 'INVALID_OFFSET', message: 'Offset must be between 0 and 1000000.' },
    });
  }

  try {
    const result = await userModel.listUsersForStaff({
      search,
      role,
      limit,
      offset,
    });
    return res.json({
      users: result.users,
      pagination: { total: result.total, limit, offset },
    });
  } catch (error) {
    return next(error);
  }
}

module.exports = { listUsers };
