const { Router } = require('express');
const {
  createOrder,
  createSupportReport,
  getOrder,
  getOrderTracking,
  listOrders,
  listOrderEvents,
  listSupportReports,
} = require('../controllers/orderController');
const { createQuote } = require('../controllers/quoteController');
const { authenticate } = require('../middleware/authenticate');

const router = Router();

router.post('/quotes', authenticate, createQuote);
router.get('/orders', authenticate, listOrders);
router.post('/orders', authenticate, createOrder);
router.get('/orders/:orderId/reports', authenticate, listSupportReports);
router.post('/orders/:orderId/reports', authenticate, createSupportReport);
router.get('/orders/:orderId/events', authenticate, listOrderEvents);
router.get('/orders/:orderId/tracking', authenticate, getOrderTracking);
router.get('/orders/:orderId', authenticate, getOrder);

module.exports = router;
