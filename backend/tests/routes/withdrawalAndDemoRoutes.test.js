process.env.JWT_ACCESS_SECRET ||= Buffer.alloc(32, 1).toString('hex');

const test = require('node:test');
const assert = require('node:assert/strict');

delete process.env.ENABLE_DEMO_LOGIN;
const disabledController = require('../../src/controllers/authController');

delete require.cache[require.resolve('../../src/config')];
delete require.cache[require.resolve('../../src/controllers/authController')];
process.env.ENABLE_DEMO_LOGIN = 'true';

const { pool } = require('../../src/database/pool');
const userModel = require('../../src/models/userModel');
const authSessionModel = require('../../src/models/authSessionModel');
const withdrawalService = require('../../src/services/withdrawalService');
const {
  createRiderWithdrawal,
  createShopWithdrawal,
  listRiderWithdrawals,
} = require('../../src/controllers/withdrawalController');
const app = require('../../src/app');

function createMockResponse() {
  return {
    statusCode: 200,
    body: undefined,
    status(code) {
      this.statusCode = code;
      return this;
    },
    json(payload) {
      this.body = payload;
      return this;
    },
  };
}

test('demo login endpoints stay disabled unless ENABLE_DEMO_LOGIN=true', async () => {
  const listRes = createMockResponse();
  await disabledController.getDemoAccounts({}, listRes);
  assert.equal(listRes.statusCode, 200);
  assert.deepEqual(listRes.body, { enabled: false, accounts: [] });

  const loginRes = createMockResponse();
  await disabledController.demoLogin({ body: { role: 'student' } }, loginRes, (err) => {
    throw err;
  });
  assert.equal(loginRes.statusCode, 404);
  assert.equal(loginRes.body.error.code, 'DEMO_LOGIN_DISABLED');
});

test('demo login endpoints list demo accounts, reject staff/unverified users, and issue sessions when enabled', async (context) => {
  const server = app.listen(0);
  context.after(() => new Promise((resolve) => server.close(resolve)));
  await new Promise((resolve) => server.once('listening', resolve));
  const baseUrl = `http://127.0.0.1:${server.address().port}/api/v1`;

  const enabledList = await fetch(`${baseUrl}/auth/demo-accounts`);
  assert.equal(enabledList.status, 200);
  const enabledBody = await enabledList.json();
  assert.equal(enabledBody.enabled, true);
  assert.deepEqual(
    enabledBody.accounts.map((a) => a.role),
    ['student', 'shop_owner', 'rider'],
  );

  const invalidRole = await fetch(`${baseUrl}/auth/demo-login`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ role: 'staff' }),
  });
  assert.equal(invalidRole.status, 400);

  context.mock.method(userModel, 'findCredentialsByEmail', async () => ({
    id: 'staff-1',
    full_name: 'Staff Admin',
    email: 'student.demo@student.oauife.edu.ng',
    phone: '+2348030000001',
    phone_verified_at: new Date(),
    roles: ['staff'],
  }));

  const staffAttempt = await fetch(`${baseUrl}/auth/demo-login`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ role: 'student' }),
  });
  assert.equal(staffAttempt.status, 404);

  context.mock.restoreAll();
  context.mock.method(userModel, 'findCredentialsByEmail', async () => ({
    id: 'student-1',
    full_name: 'Demo Student',
    email: 'student.demo@student.oauife.edu.ng',
    phone: '+2348030000001',
    phone_verified_at: new Date(),
    roles: ['student'],
  }));
  context.mock.method(pool, 'connect', async () => ({
    async query() {
      return { rows: [] };
    },
    release() {},
  }));
  context.mock.method(authSessionModel, 'createWithRefreshToken', async () => ({}));

  const okAttempt = await fetch(`${baseUrl}/auth/demo-login`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ role: 'student' }),
  });
  assert.equal(okAttempt.status, 200);
  const okBody = await okAttempt.json();
  assert.equal(okBody.token_type, 'Bearer');
  assert.equal(okBody.user.email, 'student.demo@student.oauife.edu.ng');
});

test('withdrawal and rider delivery routes require authentication', async (context) => {
  const server = app.listen(0);
  context.after(() => new Promise((resolve) => server.close(resolve)));
  await new Promise((resolve) => server.once('listening', resolve));
  const baseUrl = `http://127.0.0.1:${server.address().port}/api/v1`;

  const responses = await Promise.all([
    fetch(`${baseUrl}/riders/me/deliveries`),
    fetch(`${baseUrl}/riders/me/withdrawals`),
    fetch(`${baseUrl}/riders/me/withdrawals`, { method: 'POST' }),
    fetch(`${baseUrl}/shops/00000000-0000-4000-8000-000000000001/withdrawals`),
    fetch(`${baseUrl}/shops/00000000-0000-4000-8000-000000000001/withdrawals`, {
      method: 'POST',
    }),
  ]);
  for (const response of responses) {
    assert.equal(response.status, 401);
  }
});

test('withdrawalController validates payload, maps service outcomes, and lists history', async (t) => {
  const missingKeyRes = createMockResponse();
  await createRiderWithdrawal(
    {
      get: () => '',
      authUser: { id: 'rider-1' },
      body: {},
    },
    missingKeyRes,
    (err) => { throw err; },
  );
  assert.equal(missingKeyRes.statusCode, 400);
  assert.equal(missingKeyRes.body.error.code, 'IDEMPOTENCY_KEY_REQUIRED');

  const invalidRes = createMockResponse();
  await createRiderWithdrawal(
    {
      get: () => 'key-1',
      authUser: { id: 'rider-1' },
      body: {
        amount_kobo: 500,
        bank_code: '058',
        bank_name: 'GTBank',
        account_number: '123',
        account_name: 'Demo',
      },
    },
    invalidRes,
    (err) => { throw err; },
  );
  assert.equal(invalidRes.statusCode, 400);
  assert.equal(invalidRes.body.error.code, 'INVALID_WITHDRAWAL');

  t.mock.method(withdrawalService, 'requestWithdrawal', async (input) => {
    assert.equal(input.accountType, 'shop');
    assert.equal(input.shopId, 'shop-1');
    return {
      kind: 'created',
      withdrawal: { id: 'wd-1', reference: 'PF-WD-1' },
      balanceKobo: '25000',
    };
  });

  const okRes = createMockResponse();
  await createShopWithdrawal(
    {
      get: () => 'key-shop-1',
      authUser: { id: 'owner-1' },
      params: { shopId: 'shop-1' },
      body: {
        amount_kobo: 15000,
        bank_code: '058',
        bank_name: 'GTBank',
        account_number: '0123456789',
        account_name: 'Moremi Print Hub',
      },
    },
    okRes,
    (err) => { throw err; },
  );
  assert.equal(okRes.statusCode, 201);
  assert.equal(okRes.body.balance_kobo, '25000');

  t.mock.method(withdrawalService, 'listWithdrawals', async () => [
    { id: 'wd-1', amount_kobo: '15000', status: 'completed' },
  ]);
  const listRes = createMockResponse();
  await listRiderWithdrawals(
    { authUser: { id: 'rider-1' } },
    listRes,
    (err) => { throw err; },
  );
  assert.equal(listRes.statusCode, 200);
  assert.equal(listRes.body.withdrawals.length, 1);
});

const {
  decideWithdrawal: adminDecideWithdrawal,
  listWithdrawals: adminListWithdrawals,
} = require('../../src/controllers/adminController');

test('admin withdrawal routes require authentication', async (context) => {
  const server = app.listen(0);
  context.after(() => new Promise((resolve) => server.close(resolve)));
  await new Promise((resolve) => server.once('listening', resolve));
  const baseUrl = `http://127.0.0.1:${server.address().port}/api/v1`;

  const [listRes, decideRes] = await Promise.all([
    fetch(`${baseUrl}/admin/withdrawals`),
    fetch(
      `${baseUrl}/admin/withdrawals/00000000-0000-4000-8000-000000000001/decision`,
      { method: 'POST' },
    ),
  ]);
  assert.equal(listRes.status, 401);
  assert.equal(decideRes.status, 401);
});

test('adminController lists and decides withdrawal payouts with validation', async (t) => {
  const badIdRes = createMockResponse();
  await adminDecideWithdrawal(
    { params: { withdrawalId: 'not-a-uuid' }, body: { decision: 'pay' } },
    badIdRes,
    (err) => { throw err; },
  );
  assert.equal(badIdRes.statusCode, 400);
  assert.equal(badIdRes.body.error.code, 'INVALID_WITHDRAWAL_ID');

  const badReasonRes = createMockResponse();
  await adminDecideWithdrawal(
    {
      params: { withdrawalId: '00000000-0000-4000-8000-000000000001' },
      body: { decision: 'reject', failure_reason: 'no' },
    },
    badReasonRes,
    (err) => { throw err; },
  );
  assert.equal(badReasonRes.statusCode, 400);
  assert.equal(badReasonRes.body.error.code, 'INVALID_REJECTION_REASON');

  t.mock.method(withdrawalService, 'decideWithdrawal', async (args) => {
    assert.equal(args.decision, 'pay');
    assert.equal(args.staffUserId, 'admin-1');
    return {
      kind: 'updated',
      withdrawal: { id: args.withdrawalId, status: 'completed', settlement_reference: 'SETTLE-9' },
    };
  });
  const okPayRes = createMockResponse();
  await adminDecideWithdrawal(
    {
      authUser: { id: 'admin-1' },
      params: { withdrawalId: '00000000-0000-4000-8000-000000000001' },
      body: { decision: 'pay', settlement_reference: 'SETTLE-9' },
    },
    okPayRes,
    (err) => { throw err; },
  );
  assert.equal(okPayRes.statusCode, 200);
  assert.equal(okPayRes.body.withdrawal.status, 'completed');

  t.mock.restoreAll();
  t.mock.method(withdrawalService, 'listWithdrawalsForStaff', async () => ({
    withdrawals: [{ id: 'wd-1', status: 'pending', amount_kobo: '10000' }],
    summary: {
      pending_count: 1,
      pending_amount_kobo: '10000',
      completed_count: 0,
      completed_amount_kobo: '0',
    },
    total: 1,
  }));
  const listRes = createMockResponse();
  await adminListWithdrawals(
    { query: { limit: '25', offset: '0', status: 'pending' } },
    listRes,
    (err) => { throw err; },
  );
  assert.equal(listRes.statusCode, 200);
  assert.equal(listRes.body.summary.pending_count, 1);
  assert.equal(listRes.body.withdrawals.length, 1);
});
