const paymentService = require('../services/paymentService');
const { config } = require('../config');

const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const NOVAC_REFERENCE_PATTERN = /^PF-[a-f0-9]{36}$/;

function paymentError(res, status, code, message) {
  return res.status(status).json({ error: { code, message } });
}

function handleProviderError(error, res) {
  if (!String(error.code || '').startsWith('NOVAC_')) return false;
  const status = error.code === 'NOVAC_CONFIGURATION_MISSING' ||
    error.code === 'NOVAC_TEST_KEYS_REQUIRED'
    ? 503
    : error.status || 502;
  paymentError(
    res,
    status,
    error.code,
    status === 503
      ? 'Novac sandbox payment is not configured on the backend.'
      : 'Novac payment services are temporarily unavailable.',
  );
  return true;
}

async function createOrderPayment(req, res, next) {
  const idempotencyKey = req.get('idempotency-key');
  if (
    !UUID_PATTERN.test(req.params.orderId || '') ||
    !idempotencyKey ||
    idempotencyKey.length > 200
  ) {
    return paymentError(
      res,
      400,
      'INVALID_PAYMENT_REQUEST',
      'Provide a valid order ID and Idempotency-Key header.',
    );
  }

  try {
    const result = await paymentService.createCheckout({
      orderId: req.params.orderId,
      userId: req.authUser.id,
      idempotencyKey,
    });
    if (result.kind === 'checkout') {
      return res.json({
        payment_url: result.payment.checkout_url,
        payment_status: result.payment.status,
        transaction_reference: result.payment.transaction_reference,
      });
    }
    if (result.kind === 'already_paid') {
      return paymentError(res, 409, 'ORDER_ALREADY_PAID', 'This order is already paid.');
    }
    const errors = {
      order_not_found: [404, 'ORDER_NOT_FOUND', 'Order not found.'],
      order_cancelled: [409, 'ORDER_CANCELLED', 'A cancelled order cannot be paid.'],
      payment_reversed: [409, 'PAYMENT_REVERSED', 'This order has a reversed payment. Contact support.'],
      payment_review_required: [409, 'PAYMENT_REVIEW_REQUIRED', 'Payment was received after cancellation and requires support review.'],
      invalid_amount: [409, 'INVALID_PAYMENT_AMOUNT', 'This order cannot be paid with the current total or currency.'],
      idempotency_conflict: [409, 'IDEMPOTENCY_CONFLICT', 'This idempotency key was already used for a different order.'],
      processing: [409, 'PAYMENT_PROCESSING', 'Payment checkout is still being prepared. Try again shortly.'],
      payment_in_progress: [409, 'PAYMENT_IN_PROGRESS', 'A payment for this order is still being verified. Check the order ticket shortly.'],
      verification_required: [409, 'PAYMENT_VERIFICATION_REQUIRED', 'The previous payment could not be verified. Check its status before trying again.'],
      retry_with_new_key: [409, 'PAYMENT_RETRY_WITH_NEW_KEY', 'Use a new payment attempt to retry this order.'],
    };
    const [status, code, message] = errors[result.kind] || [
      409,
      'PAYMENT_CONFLICT',
      'The payment could not be started.',
    ];
    return paymentError(res, status, code, message);
  } catch (error) {
    if (error.code === 'INVALID_PAYMENT_AMOUNT') {
      return paymentError(
        res,
        409,
        error.code,
        'The order total is outside the supported payment range.',
      );
    }
    if (handleProviderError(error, res)) return undefined;
    return next(error);
  }
}

async function verifyOrderPayment(req, res, next) {
  if (!UUID_PATTERN.test(req.params.orderId || '')) {
    return paymentError(res, 400, 'INVALID_ORDER_ID', 'The order ID is invalid.');
  }
  try {
    const result = await paymentService.verifyLatestPayment({
      orderId: req.params.orderId,
      userId: req.authUser.id,
    });
    if (result.kind === 'no_payment') {
      return res.json({ payment_status: 'unpaid' });
    }
    if (result.kind === 'not_found') {
      return paymentError(res, 404, 'ORDER_NOT_FOUND', 'Order not found.');
    }
    if (result.kind === 'mismatch') {
      return paymentError(
        res,
        502,
        'PAYMENT_VERIFICATION_MISMATCH',
        'Payment details could not be verified. Contact support.',
      );
    }
    return res.json({ payment_status: result.status || 'pending' });
  } catch (error) {
    if (handleProviderError(error, res)) return undefined;
    return next(error);
  }
}

async function novacWebhook(req, res, next) {
  const clientIp = (req.ip || '').replace(/^::ffff:/, '');
  if (!config.novac.webhookAllowedIps.includes(clientIp)) {
    console.warn(
      JSON.stringify({
        event: 'novac_webhook_source_ip_rejected',
        request_id: req.requestId,
        source_ip: clientIp || 'unknown',
      }),
    );
    return paymentError(res, 403, 'WEBHOOK_FORBIDDEN', 'Webhook source is not allowed.');
  }

  const reference = req.body?.data?.transactionReference;
  if (
    req.body?.notify !== 'transaction' ||
    typeof reference !== 'string' ||
    !NOVAC_REFERENCE_PATTERN.test(reference)
  ) {
    return paymentError(res, 400, 'INVALID_WEBHOOK', 'The Novac event is invalid.');
  }

  try {
    const result = await paymentService.handleWebhook(reference);
    if (result.kind === 'not_found') {
      return res.status(200).json({ received: true });
    }
    if (result.kind === 'mismatch') {
      return paymentError(
        res,
        400,
        'PAYMENT_VERIFICATION_MISMATCH',
        'The Novac transaction did not match the stored order.',
      );
    }
    if (['duplicate_success', 'review_required'].includes(result.kind)) {
      console.warn(
        JSON.stringify({
          event: result.kind === 'review_required'
            ? 'payment_review_required'
            : 'duplicate_payment_success',
          provider: 'novac',
          transaction_reference: reference,
        }),
      );
    }
    return res.status(200).json({
      received: true,
      duplicate_success: result.kind === 'duplicate_success',
      review_required: result.kind === 'review_required',
    });
  } catch (error) {
    if (handleProviderError(error, res)) return undefined;
    return next(error);
  }
}

module.exports = {
  createOrderPayment,
  novacWebhook,
  verifyOrderPayment,
};
