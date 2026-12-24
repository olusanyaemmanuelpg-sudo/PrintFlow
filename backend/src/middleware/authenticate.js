const jwt = require('jsonwebtoken');
const { getJwtAccessSecret } = require('../config');
const { setLogContext } = require('../shared/logger');
const usersModule = require('../modules/users');

async function authenticate(req, res, next) {
  const authorization = req.get('authorization') || '';
  const match = authorization.match(/^Bearer ([^\s]+)$/i);

  if (!match) {
    return res.status(401).json({
      error: { code: 'AUTH_REQUIRED', message: 'Sign in to continue.' },
    });
  }

  let claims;
  try {
    claims = jwt.verify(match[1], getJwtAccessSecret(), {
      algorithms: ['HS256'],
    });
  } catch {
    return res.status(401).json({
      error: { code: 'AUTH_INVALID', message: 'Your session is invalid or expired.' },
    });
  }

  if (!claims.sub || !claims.sid) {
    return res.status(401).json({
      error: { code: 'AUTH_INVALID', message: 'Your session is invalid or expired.' },
    });
  }

  try {
    const user = await usersModule.findAuthenticatedUser(claims.sid, claims.sub);

    if (!user) {
      return res.status(401).json({
        error: { code: 'AUTH_INVALID', message: 'Your session is invalid or expired.' },
      });
    }
    if (
      user.roles?.includes('staff') &&
      !claims.amr?.includes('totp')
    ) {
      return res.status(401).json({
        error: {
          code: 'STAFF_MFA_REQUIRED',
          message: 'Sign in with staff multi-factor authentication.',
        },
      });
    }

    req.authUser = user;
    req.sessionId = claims.sid;
    setLogContext({ user_id: user.id });
    return next();
  } catch (error) {
    return next(error);
  }
}

module.exports = { authenticate };
