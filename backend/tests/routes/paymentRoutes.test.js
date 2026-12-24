process.env.JWT_ACCESS_SECRET ||= Buffer.alloc(32, 1).toString('hex');
process.env.DELIVERY_CODE_ENCRYPTION_KEY ||= Buffer.alloc(32, 7).toString(
  'base64',
);
process.env.NOVAC_TEST_PUBLIC_KEY ||= 'nc_testpk_payment-route-test';
process.env.NOVAC_TEST_SECRET_KEY ||= 'nc_testsk_payment-route-test';

const test = require('node:test');
const assert = require('node:assert/strict');
const jwt = require('jsonwebtoken');
const { pool } = require('../../src/database/pool');
const usersModule = require('../../src/modules/users');
const ordersModule = require('../../src/modules/orders');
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
  const orderCalls = [];
  let createdReference;
  const originalFetch = global.fetch;

  context.mock.method(usersModule, 'findAuthenticatedUser', async () => ({
    id: userId,
    roles: ['student'],
  }));
  context.mock.method(ordersModule, 'findOrderForPayment', async (_client, id, uid) => {
    orderCalls.push({ orderId: id, userId: uid });
    return {
      id,
      order_number: 'PF-1001',
      status: 'placed',
      payment_status: 'unpaid',
      total_kobo: '1250',
      currency: 'NGN',
      full_name: 'Test Student',
      email: 'student@example.edu',
      phone: '+2348012345678',
    };
  });
  context.mock.method(ordersModule, 'markOrderPaymentPending', async () => {});
  context.mock.method(pool, 'connect', async () => ({
    async query(sql, params) {
      if (sql === 'BEGIN' || sql === 'COMMIT' || sql === 'ROLLBACK') {
        return { rows: [] };
      }
      if (sql.includes('INSERT INTO payments')) {
        createdReference = params[2];
        return {
          rows: [{
            id: 'pay-1',
            order_id: orderId,
            transaction_reference: createdReference,
            checkout_url: null,
            status: 'initiating',
          }],
        };
      }
      if (sql.includes('SET status = \'pending\', checkout_url = $2')) {
        return { rowCount: 1, rows: [{ id: params[0] }] };
      }
      return { rows: [] };
    },
    release() {},
  }));
  context.mock.method(global, 'fetch', async (targetUrl, options) => {
    if (String(targetUrl).startsWith('https://api.novacpayment.com/')) {
      const payload = JSON.parse(options.body);
      return new Response(
        JSON.stringify({
          status: true,
          data: {
            transactionReference: payload.transactionReference,
            amount: 12.5,
            paymentRedirectUrl: `https://www.app.novacpayment.com/pay/payments?reference=${payload.transactionReference}`,
          },
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      );
    }
    return originalFetch(targetUrl, options);
  });

  const server = app.listen(0);
  context.after(() => new Promise((resolve) => server.close(resolve)));
  await new Promise((resolve) => server.once('listening', resolve));
  const url = `http://127.0.0.1:${server.address().port}/api/v1/orders/${orderId}/payments`;

  const unauthorized = await originalFetch(url, { method: 'POST' });
  assert.equal(unauthorized.status, 401);

  const response = await originalFetch(url, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${token}`,
      'Idempotency-Key': 'payment-attempt-1',
    },
  });
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), {
    payment_url: `https://www.app.novacpayment.com/pay/payments?reference=${createdReference}`,
    payment_status: 'pending',
    transaction_reference: createdReference,
  });
  assert.deepEqual(orderCalls, [{ orderId, userId }]);

  const missingKey = await originalFetch(url, {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}` },
  });
  assert.equal(missingKey.status, 400);
});

test('Novac webhook verifies a valid stored reference without relying on sender IP', async (context) => {
  const reference = `PF-${'a'.repeat(36)}`;
  const verifiedRefs = [];
  const originalFetch = global.fetch;

  context.mock.method(pool, 'connect', async () => ({
    async query(sql) {
      if (sql.includes('FROM payments p')) {
        return {
          rows: [{
            id: 'pay-2',
            order_id: orderId,
            transaction_reference: reference,
            amount_kobo: '1250',
            currency: 'NGN',
            status: 'pending',
            order_payment_status: 'pending',
            order_status: 'placed',
            fulfillment_mode: 'delivery',
          }],
        };
      }
      if (sql.includes('INSERT INTO payment_provider_events')) {
        return { rowCount: 1, rows: [{ id: 'evt-1' }] };
      }
      return { rows: [] };
    },
    release() {},
  }));
  context.mock.method(ordersModule, 'markOrderPaidAndRecordEvent', async () => true);
  context.mock.method(global, 'fetch', async (targetUrl, options) => {
    if (String(targetUrl).startsWith('https://api.novacpayment.com/')) {
      verifiedRefs.push(String(targetUrl));
      return new Response(
        JSON.stringify({
          status: true,
          data: {
            id: 99,
            transactionReference: reference,
            amount: 12.5,
            currency: 'NGN',
            domain: 'test',
            status: 'successful',
          },
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      );
    }
    return originalFetch(targetUrl, options);
  });

  const server = app.listen(0);
  context.after(() => new Promise((resolve) => server.close(resolve)));
  await new Promise((resolve) => server.once('listening', resolve));
  const url = `http://127.0.0.1:${server.address().port}/api/v1/payments/novac/webhook`;

  const response = await originalFetch(url, {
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
  assert.equal(verifiedRefs.length, 1);

  const invalid = await originalFetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      notify: 'transaction',
      data: { transactionReference: 'not-a-valid-reference' },
    }),
  });
  assert.equal(invalid.status, 400);
  assert.equal(verifiedRefs.length, 1);
});
