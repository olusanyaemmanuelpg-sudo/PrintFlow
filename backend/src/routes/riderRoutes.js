const { Router } = require('express');
const {
  claimDeliveryJob,
  completeDelivery,
  getActiveRiderJob,
  getMyActiveRiderJob,
  getRiderAvailability,
  getRiderCompletedDeliveries,
  getRiderEarnings,
  listRiderOffers,
  markJobPickedUp,
  recordRiderLocation,
  recordRiderPayout,
  setRiderAvailability,
  updateLocationConsent,
  validateDeliveryTicket,
} = require('../controllers/riderController');
const {
  createRiderWithdrawal,
  listRiderWithdrawals,
} = require('../controllers/withdrawalController');
const { authenticate } = require('../middleware/authenticate');
const {
  requireAssignedJob,
  requireRider,
} = require('../middleware/riderAuthorization');
const { requireStaffPermission } = require('../middleware/staffAuthorization');

const router = Router();

router.get(
  '/riders/me/availability',
  authenticate,
  requireRider,
  getRiderAvailability,
);
router.get(
  '/riders/me/active-job',
  authenticate,
  requireRider,
  getMyActiveRiderJob,
);
router.patch(
  '/riders/me/availability',
  authenticate,
  requireRider,
  setRiderAvailability,
);
router.get('/rider/offers', authenticate, requireRider, listRiderOffers);

router.post(
  '/delivery-jobs/:jobId/claim',
  authenticate,
  requireRider,
  claimDeliveryJob,
);

router.get(
  '/delivery-jobs/:jobId',
  authenticate,
  requireRider,
  requireAssignedJob,
  getActiveRiderJob,
);

router.patch(
  '/delivery-jobs/:jobId/location-consent',
  authenticate,
  requireRider,
  requireAssignedJob,
  updateLocationConsent,
);

router.post(
  '/delivery-jobs/:jobId/pickup',
  authenticate,
  requireRider,
  requireAssignedJob,
  markJobPickedUp,
);

router.post(
  '/delivery-jobs/:jobId/location',
  authenticate,
  requireRider,
  requireAssignedJob,
  recordRiderLocation,
);

router.post(
  '/delivery-jobs/:jobId/complete',
  authenticate,
  requireRider,
  requireAssignedJob,
  completeDelivery,
);
router.post(
  '/delivery-jobs/:jobId/validate-ticket',
  authenticate,
  requireRider,
  requireAssignedJob,
  validateDeliveryTicket,
);

router.get('/riders/me/earnings', authenticate, requireRider, getRiderEarnings);
router.get(
  '/riders/me/deliveries',
  authenticate,
  requireRider,
  getRiderCompletedDeliveries,
);
router.get(
  '/riders/me/withdrawals',
  authenticate,
  requireRider,
  listRiderWithdrawals,
);
router.post(
  '/riders/me/withdrawals',
  authenticate,
  requireRider,
  createRiderWithdrawal,
);
router.post(
  '/riders/:riderId/payouts',
  authenticate,
  requireStaffPermission('staff_manage'),
  recordRiderPayout,
);

module.exports = router;
