process.env.NOVAC_TEST_PUBLIC_KEY = 'nc_testpk_payment-test';
process.env.NOVAC_TEST_SECRET_KEY = 'nc_testsk_payment-test';

const test = require('node:test');
const assert = require('node:assert/strict');
const { pool } = require('../../src/database/pool');
const paymentModel = require('../../src/models/paymentModel');
const paymentService = require('../../src/services/paymentService');
const novacService = require('../../src/services/novacService');

function paymentRow(overrides = {}) {
  return {
    id: '00000000-0000-4000-8000-000000000011',
    order_id: '00000000-0000-4000-8000-000000000012',
    transaction_reference: `PF-${'b'.repeat(36)}`,
    amount_kobo: '1250',
    currency: 'NGN',
    status: 'pending',
    order_payment_status: 'pending',
    order_status: 'placed',
    fulfillment_mode: 'delivery',
    ...overrides,
  };
}

function verifiedTransaction(overrides = {}) {
  return {
    id: 21,
    transactionReference: `PF-${'b'.repeat(36)}`,
    amount: 12.5,
    currency: 'NGN',
    domain: 'test',
    status: 'successful',
    ...overrides,
  };
}

function mockTransaction(context, { payment = paymentRow(), eventRecorded = true } = {}) {
  const calls = [];
  context.mock.method(pool, 'connect', async () => ({
    async query(query) {
      calls.push(query);
      return { rows: [] };
    },
    release() {},
  }));
  context.mock.method(paymentModel, 'findPaymentByReference', async () => payment);
  context.mock.method(paymentModel, 'recordProviderEvent', async () => eventRecorded);
  for (const method of [
    'updatePaymentFromProvider',
    'insertPaidOrderEvent',
    'createDeliveryJobForOrder',
    'supersedeOtherActivePayments',
    'markDuplicateSuccess',
    'markOrderPaymentFailedIfNoActive',
    'markOrderPaymentReversed',
    'markOrderPaymentReviewRequired',
    'markOrderPaymentPending',
  ]) {
    context.mock.method(paymentModel, method, async (...args) => {
      calls.push([method, ...args]);
    });
  }
  context.mock.method(paymentModel, 'markOrderPaid', async (...args) => {
    calls.push(['markOrderPaid', ...args]);
    return true;
  });
  return calls;
}

test('verified successful delivery payment atomically marks paid and creates one delivery job', async (context) => {
  const calls = mockTransaction(context);

  const result = await paymentService.applyVerifiedTransaction(
    verifiedTransaction(),
  );

  assert.deepEqual(result, { kind: 'updated', status: 'successful' });
  assert.equal(calls.filter(([method]) => method === 'markOrderPaid').length, 1);
  assert.equal(calls.filter(([method]) => method === 'createDeliveryJobForOrder').length, 1);
  assert.equal(calls.filter(([method]) => method === 'insertPaidOrderEvent').length, 1);
  assert.equal(calls.at(0), 'BEGIN');
  assert.equal(calls.at(-1), 'COMMIT');
});

test('duplicate successful notification does not create another delivery job', async (context) => {
  const calls = mockTransaction(context, { eventRecorded: false });

  const result = await paymentService.applyVerifiedTransaction(
    verifiedTransaction(),
  );

  assert.equal(result.kind, 'duplicate');
  assert.equal(calls.some(([method]) => method === 'createDeliveryJobForOrder'), false);
  assert.equal(calls.at(-1), 'COMMIT');
});

test('amount, currency, reference, and sandbox-domain mismatches cannot settle an order', async (context) => {
  const calls = mockTransaction(context);

  for (const transaction of [
    verifiedTransaction({ amount: 12.51 }),
    verifiedTransaction({ currency: 'USD' }),
    verifiedTransaction({ domain: 'live' }),
    verifiedTransaction({ transactionReference: `PF-${'d'.repeat(36)}` }),
  ]) {
    const result = await paymentService.applyVerifiedTransaction(transaction);
    assert.deepEqual(result, { kind: 'mismatch' });
  }
  assert.equal(calls.some(Array.isArray), false);
  assert.equal(calls.at(-1), 'ROLLBACK');
});

test('a late successful payment for a cancelled order is flagged for review without delivery', async (context) => {
  const calls = mockTransaction(context, {
    payment: paymentRow({ order_status: 'cancelled' }),
  });

  const result = await paymentService.applyVerifiedTransaction(
    verifiedTransaction(),
  );

  assert.deepEqual(result, { kind: 'review_required', status: 'review_required' });
  assert.equal(calls.some(([method]) => method === 'markOrderPaymentReviewRequired'), true);
  assert.equal(calls.some(([method]) => method === 'markOrderPaid'), false);
  assert.equal(calls.some(([method]) => method === 'createDeliveryJobForOrder'), false);
});

test('checkout recovers stale initiation and uses the locked order total', async (context) => {
  const calls = [];
  context.mock.method(pool, 'connect', async () => ({
    async query(statement) {
      calls.push(statement);
      return { rows: [] };
    },
    release() {},
  }));
  context.mock.method(paymentModel, 'findOrderForPayment', async () => ({
    id: '00000000-0000-4000-8000-000000000012',
    order_number: 'PF-1001',
    status: 'placed',
    payment_status: 'unpaid',
    total_kobo: '1250',
    currency: 'NGN',
    full_name: 'Test Student',
    email: 'student@example.edu',
    phone: '+2348012345678',
  }));
  context.mock.method(paymentModel, 'findPaymentByIdempotencyKey', async () => null);
  context.mock.method(paymentModel, 'findActivePayment', async () => ({
    id: '00000000-0000-4000-8000-000000000015',
    status: 'initiating',
    created_at: new Date(Date.now() - 60_000).toISOString(),
  }));
  context.mock.method(paymentModel, 'findLatestPayment', async () => ({
    id: '00000000-0000-4000-8000-000000000015',
    status: 'initiation_failed',
    transaction_reference: 'PF-stale',
  }));
  let staleInitiationFailed = false;
  context.mock.method(paymentModel, 'markInitiationFailed', async () => {
    staleInitiationFailed = true;
  });
  context.mock.method(paymentModel, 'insertPayment', async (_client, payment) => ({
    id: '00000000-0000-4000-8000-000000000013',
    order_id: payment.orderId,
    transaction_reference: payment.transactionReference,
    status: 'initiating',
  }));
  context.mock.method(paymentModel, 'markOrderPaymentPending', async () => {});
  context.mock.method(paymentModel, 'saveCheckout', async () => true);

  let providerRequest;
  context.mock.method(novacService, 'createCheckout', async (request) => {
    providerRequest = request;
    return {
      transactionReference: request.transactionReference,
      checkoutUrl: 'https://www.app.novacpayment.com/payments/test',
    };
  });

  const result = await paymentService.createCheckout({
    orderId: '00000000-0000-4000-8000-000000000012',
    userId: '00000000-0000-4000-8000-000000000014',
    idempotencyKey: 'payment-attempt-1',
  });

  assert.equal(result.kind, 'checkout');
  assert.equal(result.payment.checkout_url, 'https://www.app.novacpayment.com/payments/test');
  assert.equal(providerRequest.amountKobo, '1250');
  assert.equal(providerRequest.currency, 'NGN');
  assert.match(providerRequest.transactionReference, /^PF-[a-f0-9]{36}$/);
  assert.equal(providerRequest.customer.email, 'student@example.edu');
  assert.equal(
    providerRequest.redirectUrl,
    'http://localhost:5173/#ticket?orderId=00000000-0000-4000-8000-000000000012&payment_return=1',
  );
  assert.equal(staleInitiationFailed, true);
  assert.equal(calls.filter((statement) => statement === 'BEGIN').length, 2);
  assert.equal(calls.filter((statement) => statement === 'COMMIT').length, 2);
});
