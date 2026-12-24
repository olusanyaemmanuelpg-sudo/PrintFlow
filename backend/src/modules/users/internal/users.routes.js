const { Router } = require('express');
const { getMe, updateMe, verifyPhoneChange } = require('./users.controller');

/**
 * Builds the HTTP router for the users domain with injected auth middleware.
 */
function createUsersRoutes({ authenticate }) {
  const router = Router();

  router.get('/me', authenticate, getMe);
  router.patch('/me', authenticate, updateMe);
  router.post('/me/phone/verify', authenticate, verifyPhoneChange);

  return router;
}

module.exports = { createUsersRoutes };
