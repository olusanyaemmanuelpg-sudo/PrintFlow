const { getClientOrigin } = require('../config');

function requireSameOrigin(req, res, next) {
  if (req.get('origin') !== getClientOrigin()) {
    return res.status(403).json({
      error: {
        code: 'ORIGIN_NOT_ALLOWED',
        message: 'Request origin is not allowed.',
      },
    });
  }

  return next();
}

module.exports = { requireSameOrigin };
