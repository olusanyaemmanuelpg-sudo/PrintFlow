const { Router } = require('express');
const {
  claimDeliveryJob,
  completeDelivery,
  getActiveRiderJob,
  getRiderAvailability,
  getRiderEarnings,
  listRiderOffers,
  markJobPickedUp,
  recordRiderLocation,
  recordRiderPayout,
  setRiderAvailability,
  updateLocationConsent,
} = require('../controllers/riderController');
const { authenticate } = require('../middleware/authenticate');
const {
  requireAssignedJob,
  requireRider,
  requireStaff,
} = require('../middleware/riderAuthorization');

const router = Router();

router.get(
  '/riders/me/availability',
  authenticate,
  requireRider,
  getRiderAvailability,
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

router.get('/riders/me/earnings', authenticate, requireRider, getRiderEarnings);
router.post(
  '/riders/:riderId/payouts',
  authenticate,
  requireStaff,
  recordRiderPayout,
);

module.exports = router;
