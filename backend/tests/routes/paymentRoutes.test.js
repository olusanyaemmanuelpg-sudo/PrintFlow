process.env.JWT_ACCESS_SECRET ||= Buffer.alloc(32, 1).toString('hex');
process.env.DELIVERY_CODE_ENCRYPTION_KEY ||= Buffer.alloc(32, 7).toString(
  'base64',
);

const test = require('node:test');
const assert = require('node:assert/strict');
const jwt = require('jsonwebtoken');
const userModel = require('../../src/models/userModel');
const paymentService = require('../../src/services/paymentService');
const app = require('../../src/app');

const userId = '00000000-0000-4000-8000-000000000001';
const sessionId = '00000000-0000-4000-8000-000000000002';
const orderId = '00000000-0000-4000-8000-000000000003';

test('checkout route requires authentication and forwards only order ownership and idempotency', async (context) => {
  const token = jwt.sign(
    { sid: sessionId },
    process.env.JWT_ACCESS_SECRET,
    { subject: userId, expiresIn: 60 },
  );
  const calls = [];
  context.mock.method(userModel, 'findAuthenticatedUser', async () => ({
    id: userId,
    roles: ['student'],
  }));
  context.mock.method(paymentService, 'createCheckout', async (request) => {
    calls.push(request);
    return {
      kind: 'checkout',
      payment: {
        checkout_url: 'https://www.app.novacpayment.com/pay/payments?reference=ref',
        status: 'pending',
        transaction_reference: `PF-${'c'.repeat(36)}`,
      },
    };
  });

  const server = app.listen(0);
  context.after(() => new Promise((resolve) => server.close(resolve)));
  await new Promise((resolve) => server.once('listening', resolve));
  const url = `http://127.0.0.1:${server.address().port}/api/v1/orders/${orderId}/payments`;

  const unauthorized = await fetch(url, { method: 'POST' });
  assert.equal(unauthorized.status, 401);

  const response = await fetch(url, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${token}`,
      'Idempotency-Key': 'payment-attempt-1',
    },
  });
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), {
    payment_url: 'https://www.app.novacpayment.com/pay/payments?reference=ref',
    payment_status: 'pending',
    transaction_reference: `PF-${'c'.repeat(36)}`,
  });
  assert.deepEqual(calls, [{
    orderId,
    userId,
    idempotencyKey: 'payment-attempt-1',
  }]);

  const missingKey = await fetch(url, {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}` },
  });
  assert.equal(missingKey.status, 400);
});

test('Novac webhook verifies a valid stored reference without relying on sender IP', async (context) => {
  const reference = `PF-${'a'.repeat(36)}`;
  const calls = [];
  context.mock.method(paymentService, 'handleWebhook', async (transactionReference) => {
    calls.push(transactionReference);
    return { kind: 'updated', status: 'successful' };
  });

  const server = app.listen(0);
  context.after(() => new Promise((resolve) => server.close(resolve)));
  await new Promise((resolve) => server.once('listening', resolve));
  const url = `http://127.0.0.1:${server.address().port}/api/v1/payments/novac/webhook`;

  const response = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      notify: 'transaction',
      data: { transactionReference: reference },
    }),
  });

  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), {
    received: true,
    duplicate_success: false,
    review_required: false,
  });
  assert.deepEqual(calls, [reference]);

  const invalid = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      notify: 'transaction',
      data: { transactionReference: 'not-a-valid-reference' },
    }),
  });
  assert.equal(invalid.status, 400);
  assert.deepEqual(calls, [reference]);
});
