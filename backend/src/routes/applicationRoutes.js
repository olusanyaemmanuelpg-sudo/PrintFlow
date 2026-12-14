const { Router } = require('express');
const { listUsers } = require('../controllers/adminController');
const {
  decideApplication,
  listApplications,
  listMyApplications,
  submitRiderApplication,
  submitShopApplication,
} = require('../controllers/applicationController');
const { authenticate } = require('../middleware/authenticate');
const { requireStaffPermission } = require('../middleware/staffAuthorization');

const router = Router();

router.post('/applications/riders', authenticate, submitRiderApplication);
router.post('/applications/shops', authenticate, submitShopApplication);
router.get('/applications/me', authenticate, listMyApplications);
router.get(
  '/admin/users',
  authenticate,
  requireStaffPermission('users_read'),
  listUsers,
);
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

module.exports = router;
