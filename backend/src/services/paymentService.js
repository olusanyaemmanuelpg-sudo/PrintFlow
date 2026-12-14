const crypto = require('node:crypto');
const { pool } = require('../database/pool');
const { config, getNovacTestKeys } = require('../config');
const paymentModel = require('../models/paymentModel');
const novacService = require('./novacService');

const INITIATION_STALE_MS = 30_000;

function isStaleInitiation(payment) {
  const createdAt = new Date(payment.created_at).getTime();
  return Date.now() - createdAt > INITIATION_STALE_MS;
}

function customerDetails(order) {
  const nameParts = order.full_name.trim().split(/\s+/);
  return {
    email: order.email,
    firstName: nameParts[0],
    lastName: nameParts.slice(1).join(' ') || nameParts[0],
    ...(order.phone ? { phoneNumber: order.phone } : {}),
  };
}

async function prepareCheckout({
  orderId,
  userId,
  idempotencyKey,
  ignorePreviousReference,
}) {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const order = await paymentModel.findOrderForPayment(
      client,
      orderId,
      userId,
    );
    if (!order) {
      await client.query('COMMIT');
      return { kind: 'order_not_found' };
    }
    if (order.status === 'cancelled') {
      await client.query('COMMIT');
      return { kind: 'order_cancelled' };
    }
    if (order.payment_status === 'paid') {
      await client.query('COMMIT');
      return { kind: 'already_paid' };
    }
    if (order.payment_status === 'refunded') {
      await client.query('COMMIT');
      return { kind: 'payment_reversed' };
    }
    if (order.payment_status === 'review_required') {
      await client.query('COMMIT');
      return { kind: 'payment_review_required' };
    }
    if (order.currency.trim() !== 'NGN' || BigInt(order.total_kobo) <= 0n) {
      await client.query('COMMIT');
      return { kind: 'invalid_amount' };
    }

    const idempotent = await paymentModel.findPaymentByIdempotencyKey(
      client,
      userId,
      idempotencyKey,
    );
    if (idempotent) {
      if (idempotent.order_id !== orderId) {
        await client.query('COMMIT');
        return { kind: 'idempotency_conflict' };
      }
      if (
        idempotent.status === 'initiating' &&
        isStaleInitiation(idempotent)
      ) {
        await paymentModel.markInitiationFailed(client, idempotent.id);
        await client.query('COMMIT');
        return { kind: 'retry_with_new_key' };
      }
      await client.query('COMMIT');
      if (
        idempotent.checkout_url &&
        ['initiating', 'pending', 'verification_pending'].includes(
          idempotent.status,
        )
      ) {
        return { kind: 'checkout', payment: idempotent };
      }
      if (['failed', 'abandoned', 'initiation_failed'].includes(idempotent.status)) {
        return { kind: 'retry_with_new_key' };
      }
      return { kind: 'processing' };
    }

    const active = await paymentModel.findActivePayment(client, orderId);
    if (
      active?.status === 'initiating' &&
      isStaleInitiation(active)
    ) {
      await paymentModel.markInitiationFailed(client, active.id);
    } else if (active) {
      await client.query('COMMIT');
      return active.checkout_url
        ? { kind: 'checkout', payment: active }
        : { kind: 'processing' };
    }

    const latest = await paymentModel.findLatestPayment(client, orderId);
    if (
      latest &&
      ['failed', 'abandoned'].includes(latest.status) &&
      latest.transaction_reference !== ignorePreviousReference
    ) {
      await client.query('COMMIT');
      return { kind: 'verify_before_retry', payment: latest };
    }

    const transactionReference = `PF-${crypto.randomBytes(18).toString('hex')}`;
    const payment = await paymentModel.insertPayment(client, {
      orderId,
      userId,
      transactionReference,
      idempotencyKey,
      amountKobo: order.total_kobo,
    });
    await paymentModel.markOrderPaymentPending(client, orderId);
    await client.query('COMMIT');
    return { kind: 'initiate', order, payment };
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }
}

async function initiateCheckout({ order, payment }) {
  const redirectUrl = `${config.clientOrigin.replace(/\/+$/, '')}/#ticket?orderId=${encodeURIComponent(order.id)}&payment_return=1`;
  let checkout;
  try {
    checkout = await novacService.createCheckout({
      amountKobo: order.total_kobo,
      currency: order.currency.trim(),
      transactionReference: payment.transaction_reference,
      redirectUrl,
      customer: customerDetails(order),
      orderNumber: order.order_number,
      orderId: order.id,
    });
  } catch (error) {
    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      await paymentModel.markInitiationFailed(client, payment.id);
      await client.query('COMMIT');
    } catch (dbError) {
      await client.query('ROLLBACK');
      throw dbError;
    } finally {
      client.release();
    }
    throw error;
  }

  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    await paymentModel.saveCheckout(
      client,
      payment.id,
      checkout.checkoutUrl,
    );
    await client.query('COMMIT');
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }
  return {
    kind: 'checkout',
    payment: {
      ...payment,
      status: 'pending',
      checkout_url: checkout.checkoutUrl,
    },
  };
}

function validateVerifiedTransaction(payment, transaction) {
  const amountKobo = novacService.majorUnitsToKobo(transaction.amount);
  return (
    transaction.transactionReference === payment.transaction_reference &&
    amountKobo === Number(payment.amount_kobo) &&
    transaction.currency === payment.currency.trim() &&
    transaction.domain === 'test' &&
    [
      'pending',
      'verification_pending',
      'successful',
      'failed',
      'abandoned',
      'reversed',
    ].includes(transaction.status)
  );
}

async function applyVerifiedTransaction(transaction) {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const payment = await paymentModel.findPaymentByReference(
      client,
      transaction.transactionReference,
    );
    if (!payment) {
      await client.query('COMMIT');
      return { kind: 'not_found' };
    }
    if (!validateVerifiedTransaction(payment, transaction)) {
      await client.query('ROLLBACK');
      return { kind: 'mismatch' };
    }

    const eventRecorded = await paymentModel.recordProviderEvent(
      client,
      payment.id,
      transaction.status,
    );
    if (!eventRecorded) {
      await client.query('COMMIT');
      return { kind: 'duplicate', status: payment.status };
    }

    if (
      transaction.status === 'successful' &&
      payment.order_status === 'cancelled'
    ) {
      await paymentModel.updatePaymentFromProvider(client, payment.id, {
        status: 'review_required',
        providerTransactionId:
          transaction.id === undefined || transaction.id === null
            ? null
            : String(transaction.id),
      });
      await paymentModel.markOrderPaymentReviewRequired(
        client,
        payment.order_id,
      );
      await client.query('COMMIT');
      return { kind: 'review_required', status: 'review_required' };
    }

    if (
      transaction.status === 'successful' &&
      ['paid', 'refunded'].includes(payment.order_payment_status) &&
      payment.status !== 'successful'
    ) {
      await paymentModel.markDuplicateSuccess(client, payment.id);
      await client.query('COMMIT');
      return { kind: 'duplicate_success' };
    }

    await paymentModel.updatePaymentFromProvider(client, payment.id, {
      status: transaction.status,
      providerTransactionId:
        transaction.id === undefined || transaction.id === null
          ? null
          : String(transaction.id),
    });

    if (transaction.status === 'successful') {
      const orderUpdated = await paymentModel.markOrderPaid(
        client,
        payment.order_id,
      );
      if (orderUpdated) {
        await paymentModel.insertPaidOrderEvent(
          client,
          payment.order_id,
          payment.order_status,
        );
      }
      await paymentModel.createDeliveryJobForOrder(client, payment.order_id);
      await paymentModel.supersedeOtherActivePayments(
        client,
        payment.order_id,
        payment.id,
      );
    } else if (['failed', 'abandoned'].includes(transaction.status)) {
      await paymentModel.markOrderPaymentFailedIfNoActive(
        client,
        payment.order_id,
      );
    } else if (transaction.status === 'reversed') {
      await paymentModel.markOrderPaymentReversed(
        client,
        payment.order_id,
        payment.id,
      );
    } else {
      await paymentModel.markOrderPaymentPending(client, payment.order_id);
    }

    await client.query('COMMIT');
    return { kind: 'updated', status: transaction.status };
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }
}

async function reconcileTransactionReference(transactionReference) {
  const transaction = await novacService.verifyTransaction(transactionReference);
  return applyVerifiedTransaction(transaction);
}

async function createCheckout({ orderId, userId, idempotencyKey }) {
  getNovacTestKeys();
  let result = await prepareCheckout({
    orderId,
    userId,
    idempotencyKey,
    ignorePreviousReference: null,
  });

  if (result.kind === 'verify_before_retry') {
    const previousReference = result.payment.transaction_reference;
    const verified = await reconcileTransactionReference(previousReference);
    if (
      ['updated', 'duplicate'].includes(verified.kind) &&
      ['successful', 'pending', 'verification_pending', 'reversed'].includes(verified.status)
    ) {
      if (verified.status === 'successful') return { kind: 'already_paid' };
      if (verified.status === 'reversed') return { kind: 'payment_reversed' };
      return result.payment.checkout_url
        ? {
            kind: 'checkout',
            payment: { ...result.payment, status: verified.status },
          }
        : { kind: 'payment_in_progress', payment: result.payment };
    }
    if (verified.kind === 'duplicate_success') {
      return { kind: 'already_paid' };
    }
    if (verified.kind === 'review_required') {
      return { kind: 'payment_review_required' };
    }
    if (
      !['updated', 'duplicate'].includes(verified.kind) ||
      !['failed', 'abandoned'].includes(verified.status)
    ) {
      return { kind: 'verification_required' };
    }
    result = await prepareCheckout({
      orderId,
      userId,
      idempotencyKey,
      ignorePreviousReference: previousReference,
    });
  }

  if (result.kind === 'initiate') {
    return initiateCheckout(result);
  }
  return result;
}

async function verifyLatestPayment({ orderId, userId }) {
  const client = await pool.connect();
  let payment;
  try {
    payment = await paymentModel.findPaymentForOrder(client, orderId, userId);
  } finally {
    client.release();
  }
  if (!payment) return { kind: 'no_payment' };
  if (
    ![
      'initiating',
      'pending',
      'verification_pending',
      'failed',
      'abandoned',
    ].includes(payment.status)
  ) {
    return { kind: 'unchanged', status: payment.status };
  }
  const result = await reconcileTransactionReference(
    payment.transaction_reference,
  );
  return result;
}

async function handleWebhook(transactionReference) {
  const client = await pool.connect();
  let payment;
  try {
    payment = await paymentModel.findPaymentByReference(
      client,
      transactionReference,
    );
  } finally {
    client.release();
  }
  if (!payment) return { kind: 'not_found' };
  return reconcileTransactionReference(transactionReference);
}

module.exports = {
  applyVerifiedTransaction,
  createCheckout,
  handleWebhook,
  verifyLatestPayment,
};
