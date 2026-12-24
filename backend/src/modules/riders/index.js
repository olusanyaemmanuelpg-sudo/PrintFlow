const { createRidersRoutes } = require('./internal/riders.routes');
const ridersService = require('./internal/riders.service');
const ridersMiddleware = require('./internal/riders.middleware');

/**
 * Public entrypoint for the riders (delivery) module.
 */
module.exports = {
  createRoutes: createRidersRoutes,
  requireRider: ridersMiddleware.requireRider,
  requireAssignedJob: ridersMiddleware.requireAssignedJob,
  createDeliveryJobForOrder: ridersService.createDeliveryJobForOrder,
  cleanupExpiredLocations: ridersService.cleanupExpiredLocations,
  claimDeliveryJob: ridersService.claimDeliveryJob,
  completeDelivery: ridersService.completeDelivery,
  recordLocation: ridersService.recordLocation,
  recordPayout: ridersService.recordPayout,
  setAvailability: ridersService.setAvailability,
  updateLocationConsent: ridersService.updateLocationConsent,
  validateDeliveryTicket: ridersService.validateDeliveryTicket,
  getEarnings: ridersService.getEarnings,
  listOffers: ridersService.listOffers,
};
