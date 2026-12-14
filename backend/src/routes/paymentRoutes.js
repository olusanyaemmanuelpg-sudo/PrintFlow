const { Router } = require('express');
const { rateLimit } = require('express-rate-limit');
const {
  createOrderPayment,
  novacWebhook,
  verifyOrderPayment,
} = require('../controllers/paymentController');
const { authenticate } = require('../middleware/authenticate');

const router = Router();
const customerPaymentLimit = rateLimit({
  windowMs: 60 * 1000,
  limit: 10,
  standardHeaders: true,
  legacyHeaders: false,
});
const webhookLimit = rateLimit({
  windowMs: 60 * 1000,
  limit: 30,
  standardHeaders: true,
  legacyHeaders: false,
});

router.post(
  '/orders/:orderId/payments',
  authenticate,
  customerPaymentLimit,
  createOrderPayment,
);
router.post(
  '/orders/:orderId/payments/verify',
  authenticate,
  customerPaymentLimit,
  verifyOrderPayment,
);
router.post('/payments/novac/webhook', webhookLimit, novacWebhook);

module.exports = router;
