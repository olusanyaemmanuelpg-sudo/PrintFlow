const { createOrdersRoutes } = require('./internal/orders.routes');
const ordersService = require('./internal/orders.service');

/**
 * Public entrypoint for the orders module.
 */
module.exports = {
  createRoutes: createOrdersRoutes,
  createOrder: ordersService.createOrder,
  createSupportReport: ordersService.createSupportReport,
  findOrderForPayment: ordersService.findOrderForPayment,
  getOrderForUser: ordersService.getOrderForUser,
  getTrackingForOrder: ordersService.getTrackingForOrder,
  listOrderEvents: ordersService.listOrderEvents,
  listOrdersForUser: ordersService.listOrdersForUser,
  listSupportReports: ordersService.listSupportReports,
  markOrderPaidAndRecordEvent: ordersService.markOrderPaidAndRecordEvent,
  markOrderPaymentFailedIfNoActive:
    ordersService.markOrderPaymentFailedIfNoActive,
  markOrderPaymentPending: ordersService.markOrderPaymentPending,
  markOrderPaymentReversed: ordersService.markOrderPaymentReversed,
  markOrderPaymentReviewRequired: ordersService.markOrderPaymentReviewRequired,
};
