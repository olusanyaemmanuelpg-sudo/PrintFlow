process.env.JWT_ACCESS_SECRET ||= Buffer.alloc(32, 1).toString('hex');
process.env.DELIVERY_CODE_ENCRYPTION_KEY ||= Buffer.alloc(32, 7).toString(
  'base64',
);
process.env.NOVAC_TEST_PUBLIC_KEY ||= 'nc_testpk_123';
process.env.NOVAC_TEST_SECRET_KEY ||= 'nc_testsk_123';

const test = require('node:test');
const assert = require('node:assert/strict');
const jwt = require('jsonwebtoken');
const { pool } = require('../../src/database/pool');
const ordersModule = require('../../src/modules/orders');
const usersModule = require('../../src/modules/users');
const {
  getLogContext,
  logger,
  runWithLogContext,
  serializeError,
  setLogContext,
} = require('../../src/shared/logger');
const app = require('../../src/app');

test('AsyncLocalStorage isolates request and user context across concurrent async flows', async (context) => {
  const logged = [];
  context.mock.method(console, 'info', (line) => {
    logged.push(JSON.parse(line));
  });

  await Promise.all([
    runWithLogContext({ request_id: 'req-a' }, async () => {
      await new Promise((resolve) => setTimeout(resolve, 15));
      setLogContext({ user_id: 'user-a' });
      await new Promise((resolve) => setTimeout(resolve, 10));
      logger.info({ event: 'step_done', module: 'orders' });
      assert.deepEqual(getLogContext(), {
        request_id: 'req-a',
        user_id: 'user-a',
      });
    }),
    runWithLogContext({ request_id: 'req-b' }, async () => {
      await new Promise((resolve) => setTimeout(resolve, 5));
      setLogContext({ user_id: 'user-b' });
      await new Promise((resolve) => setTimeout(resolve, 20));
      logger.info({ event: 'step_done', module: 'payments' });
      assert.deepEqual(getLogContext(), {
        request_id: 'req-b',
        user_id: 'user-b',
      });
    }),
  ]);

  assert.equal(getLogContext().request_id, undefined);
  const logA = logged.find((entry) => entry.request_id === 'req-a');
  const logB = logged.find((entry) => entry.request_id === 'req-b');
  assert.equal(logA.user_id, 'user-a');
  assert.equal(logA.module, 'orders');
  assert.equal(logB.user_id, 'user-b');
  assert.equal(logB.module, 'payments');
});

test('logger redacts secrets/Bearer tokens, drops Postgres detail, and handles circular fields', (context) => {
  const errors = [];
  context.mock.method(console, 'error', (line) => {
    errors.push(JSON.parse(line));
  });

  const pgError = new Error('Authorization failed with Bearer super-secret-jwt');
  pgError.code = '23505';
  pgError.constraint = 'users_email_unique';
  pgError.table = 'users';
  pgError.detail = 'Key (email)=(student@example.edu) already exists.';

  const serialized = serializeError(pgError);
  assert.equal(serialized.code, '23505');
  assert.equal(serialized.constraint, 'users_email_unique');
  assert.equal(serialized.table, 'users');
  assert.equal(serialized.detail, undefined);
  assert.match(serialized.message, /Bearer \[REDACTED\]/);
  assert.doesNotMatch(serialized.message, /super-secret-jwt/);
  assert.ok(serialized.stack);

  const circular = { name: 'cycle' };
  circular.self = circular;
  const record = logger.error({
    event: 'auth_failed',
    password: 'my-password',
    refresh_token: 'rt-123',
    otp: '123456',
    error_code: 'AUTH_INVALID',
    nested: { authorization: 'Bearer abc.def', circular },
    error: pgError,
  });

  assert.equal(record.password, '[REDACTED]');
  assert.equal(record.refresh_token, '[REDACTED]');
  assert.equal(record.otp, '[REDACTED]');
  assert.equal(record.error_code, 'AUTH_INVALID');
  assert.equal(record.nested.authorization, '[REDACTED]');
  assert.equal(record.nested.circular.self, '[Circular]');
  assert.equal(errors.length, 1);
  assert.equal(errors[0].error.code, '23505');
});

test('Express middleware propagates request_id and user_id into unhandled error and provider logs', async (context) => {
  const userId = '00000000-0000-4000-8000-000000000901';
  const orderId = '00000000-0000-4000-8000-000000000902';
  const token = jwt.sign(
    { sid: '00000000-0000-4000-8000-000000000903' },
    process.env.JWT_ACCESS_SECRET,
    { subject: userId, expiresIn: 60 },
  );

  const infoLogs = [];
  const errorLogs = [];
  context.mock.method(console, 'info', (line) => {
    infoLogs.push(JSON.parse(line));
  });
  context.mock.method(console, 'error', (line) => {
    errorLogs.push(JSON.parse(line));
  });
  context.mock.method(usersModule, 'findAuthenticatedUser', async () => ({
    id: userId,
    roles: ['student'],
  }));

  context.mock.method(pool, 'connect', async () => {
    const dbError = new Error('database connection dropped');
    dbError.code = 'ECONNRESET';
    throw dbError;
  });

  const originalFetch = global.fetch;
  const server = app.listen(0);
  context.after(() => new Promise((resolve) => server.close(resolve)));
  await new Promise((resolve) => server.once('listening', resolve));
  const baseUrl = `http://127.0.0.1:${server.address().port}/api/v1`;

  const response = await originalFetch(`${baseUrl}/orders/${orderId}/payments`, {
    method: 'POST',
    headers: {
      authorization: `Bearer ${token}`,
      'idempotency-key': 'log-test-1',
      'content-type': 'application/json',
    },
    body: JSON.stringify({}),
  });

  assert.equal(response.status, 500);
  const requestId = response.headers.get('x-request-id');
  assert.ok(requestId);
  const body = await response.json();
  assert.equal(body.error.code, 'INTERNAL_ERROR');
  assert.equal(body.error.request_id, requestId);
  assert.equal(body.error.stack, undefined);

  const errorEntry = errorLogs.find((entry) => entry.event === 'http_error');
  assert.ok(errorEntry);
  assert.equal(errorEntry.request_id, requestId);
  assert.equal(errorEntry.user_id, userId);
  assert.equal(errorEntry.error_code, 'ECONNRESET');
  assert.equal(errorEntry.error.message, 'database connection dropped');
  assert.ok(errorEntry.error.stack);

  const accessEntry = infoLogs.find(
    (entry) => entry.event === 'http_request' && entry.request_id === requestId,
  );
  assert.ok(accessEntry);
  assert.equal(accessEntry.user_id, userId);
  assert.equal(accessEntry.route, '/api/v1/orders/:orderId/payments');
  assert.equal(accessEntry.status_code, 500);

  context.mock.method(ordersModule, 'findOrderForPayment', async () => ({
    id: orderId,
    order_number: 'PF-ORDER-902',
    status: 'placed',
    payment_status: 'unpaid',
    total_kobo: '1250',
    currency: 'NGN',
    full_name: 'Test Student',
    email: 'student@example.edu',
    phone: '+2348012345678',
  }));
  context.mock.method(ordersModule, 'markOrderPaymentPending', async () => {});
  context.mock.method(
    ordersModule,
    'markOrderPaymentFailedIfNoActive',
    async () => {},
  );
  context.mock.method(pool, 'connect', async () => ({
    async query(sql, params) {
      if (sql.includes('INSERT INTO payments')) {
        return {
          rows: [{
            id: 'pay-902',
            order_id: orderId,
            transaction_reference: params[2],
            checkout_url: null,
            status: 'initiating',
          }],
        };
      }
      return { rows: [] };
    },
    release() {},
  }));
  context.mock.method(global, 'fetch', async (targetUrl, options) => {
    if (String(targetUrl).startsWith('https://api.novacpayment.com/')) {
      throw new Error('network down');
    }
    return originalFetch(targetUrl, options);
  });

  const providerRes = await originalFetch(`${baseUrl}/orders/${orderId}/payments`, {
    method: 'POST',
    headers: {
      authorization: `Bearer ${token}`,
      'idempotency-key': 'log-test-2',
      'content-type': 'application/json',
    },
    body: JSON.stringify({}),
  });
  assert.equal(providerRes.status, 502);
  const providerReqId = providerRes.headers.get('x-request-id');
  assert.ok(providerReqId);

  const providerEntry = errorLogs.find(
    (entry) =>
      entry.event === 'payment_provider_failed' &&
      entry.request_id === providerReqId,
  );
  assert.ok(providerEntry);
  assert.equal(providerEntry.module, 'payments');
  assert.equal(providerEntry.user_id, userId);
  assert.equal(providerEntry.error_code, 'NOVAC_UNAVAILABLE');
});
