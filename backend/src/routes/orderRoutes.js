const { Router } = require('express');
const { getOrder } = require('../controllers/orderController');
const { authenticate } = require('../middleware/authenticate');

const router = Router();

router.get('/orders/:orderId', authenticate, getOrder);

module.exports = router;
