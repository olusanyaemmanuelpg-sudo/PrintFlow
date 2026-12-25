const { Router } = require('express');
const {
  createOrder,
  createSupportReport,
  getOrder,
  getOrderTracking,
  listOrderEvents,
  listOrders,
  listNotifications,
  markAllNotificationsRead,
  markNotificationRead,
  listSupportReports,
} = require('./orders.controller');

/**
 * Builds the HTTP router for the orders domain with injected auth middleware.
 */
function createOrdersRoutes({ authenticate }) {
  const router = Router();

  router.get('/notifications', authenticate, listNotifications);
  router.patch('/notifications/read-all', authenticate, markAllNotificationsRead);
  router.patch('/notifications/:notificationId/read', authenticate, markNotificationRead);
  router.get('/orders', authenticate, listOrders);
  router.post('/orders', authenticate, createOrder);
  router.get('/orders/:orderId/reports', authenticate, listSupportReports);
  router.post('/orders/:orderId/reports', authenticate, createSupportReport);
  router.get('/orders/:orderId/events', authenticate, listOrderEvents);
  router.get('/orders/:orderId/tracking', authenticate, getOrderTracking);
  router.get('/orders/:orderId', authenticate, getOrder);

  return router;
}

module.exports = { createOrdersRoutes };
