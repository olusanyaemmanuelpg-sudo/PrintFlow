const { Router } = require('express');
const {
  listRiderOffers,
  claimDeliveryJob,
  markJobPickedUp,
  recordRiderLocation,
  completeDelivery,
  getRiderEarnings,
} = require('../controllers/riderController');
const { authenticate } = require('../middleware/authenticate');
const {
  requireRider,
  requireAssignedJob,
} = require('../middleware/riderAuthorization');

const router = Router();

router.get('/rider/offers', authenticate, requireRider, listRiderOffers);

router.post(
  '/delivery-jobs/:jobId/claim',
  authenticate,
  requireRider,
  claimDeliveryJob,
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

module.exports = router;
