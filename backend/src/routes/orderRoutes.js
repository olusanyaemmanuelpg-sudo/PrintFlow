const { Router } = require('express');
const {
  getOrder,
  getOrderTracking,
} = require('../controllers/orderController');
const { authenticate } = require('../middleware/authenticate');

const router = Router();

router.get('/orders/:orderId/tracking', authenticate, getOrderTracking);
router.get('/orders/:orderId', authenticate, getOrder);

module.exports = router;
