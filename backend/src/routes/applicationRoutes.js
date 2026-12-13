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
const { requireStaff } = require('../middleware/riderAuthorization');

const router = Router();

router.post('/applications/riders', authenticate, submitRiderApplication);
router.post('/applications/shops', authenticate, submitShopApplication);
router.get('/applications/me', authenticate, listMyApplications);
router.get('/admin/users', authenticate, requireStaff, listUsers);
router.get('/admin/applications', authenticate, requireStaff, listApplications);
router.post(
  '/admin/applications/:applicationId/decision',
  authenticate,
  requireStaff,
  decideApplication,
);

module.exports = router;
