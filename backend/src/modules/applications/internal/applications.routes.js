const { Router } = require('express');
const {
  decideApplication,
  listApplications,
  listMyApplications,
  submitRiderApplication,
  submitShopApplication,
} = require('./applications.controller');

/**
 * Builds the HTTP router for shop and rider applications.
 */
function createApplicationsRoutes({ authenticate, requireStaffPermission }) {
  const router = Router();

  router.post('/applications/riders', authenticate, submitRiderApplication);
  router.post('/applications/shops', authenticate, submitShopApplication);
  router.get('/applications/me', authenticate, listMyApplications);
  router.get(
    '/admin/applications',
    authenticate,
    requireStaffPermission('application_review'),
    listApplications,
  );
  router.post(
    '/admin/applications/:applicationId/decision',
    authenticate,
    requireStaffPermission('application_review'),
    decideApplication,
  );

  return router;
}

module.exports = { createApplicationsRoutes };
