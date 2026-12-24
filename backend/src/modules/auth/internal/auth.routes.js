const { Router } = require('express');
const {
  demoLogin,
  forgotPassword,
  getDemoAccounts,
  login,
  logout,
  refresh,
  register,
  resendPhoneVerification,
  resetPassword,
  verifyPhone,
} = require('./auth.controller');

/**
 * Builds the HTTP router for the auth domain with injected guard middleware.
 */
function createAuthRoutes({ authenticate, requireSameOrigin }) {
  const router = Router();

  router.post('/register', register);
  router.post('/verify-phone', verifyPhone);
  router.post('/verify-phone/resend', resendPhoneVerification);
  router.post('/login', login);
  router.get('/demo-accounts', getDemoAccounts);
  router.post('/demo-login', demoLogin);
  router.post('/password/forgot', forgotPassword);
  router.post('/password/reset', resetPassword);
  router.post('/refresh', requireSameOrigin, refresh);
  router.post('/logout', authenticate, logout);

  return router;
}

module.exports = { createAuthRoutes };
