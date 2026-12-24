process.env.JWT_ACCESS_SECRET ||= Buffer.alloc(32, 1).toString('hex');

const test = require('node:test');
const assert = require('node:assert/strict');

const authModule = require('../../src/modules/auth');

function reloadDemoLoginConfig(enabled) {
  if (enabled) process.env.ENABLE_DEMO_LOGIN = 'true';
  else delete process.env.ENABLE_DEMO_LOGIN;
  delete require.cache[require.resolve('../../src/config')];
}

reloadDemoLoginConfig(true);

const jwt = require('jsonwebtoken');
const { pool } = require('../../src/database/pool');
const usersModule = require('../../src/modules/users');
const withdrawalsModule = require('../../src/modules/withdrawals');
const app = require('../../src/app');

test('demo login endpoints stay disabled unless ENABLE_DEMO_LOGIN=true', async (context) => {
  reloadDemoLoginConfig(false);
  context.after(() => reloadDemoLoginConfig(true));

  assert.deepEqual(authModule.getDemoAccounts(), { enabled: false, accounts: [] });
  assert.deepEqual(
    await authModule.loginDemoAccount({ role: 'student', userAgent: '' }),
    { kind: 'demo_disabled' },
  );
});

test('demo login endpoints list demo accounts, reject staff/unverified users, and issue sessions when enabled', async (context) => {
  reloadDemoLoginConfig(true);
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

  context.mock.method(usersModule, 'findCredentialsByEmail', async () => ({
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
  context.mock.method(usersModule, 'findCredentialsByEmail', async () => ({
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

test('withdrawal routes validate payload, map service outcomes, and list history', async (context) => {
  const token = jwt.sign(
    { sid: '00000000-0000-4000-8000-000000000099' },
    process.env.JWT_ACCESS_SECRET,
    { subject: 'owner-1', expiresIn: 60 },
  );
  context.mock.method(usersModule, 'findAuthenticatedUser', async () => ({
    id: 'owner-1',
    roles: ['rider', 'shop_owner'],
  }));
  context.mock.method(pool, 'query', async (sql) => {
    if (sql.includes('FROM shops s')) {
      return { rows: [{ '?column?': 1 }] };
    }
    if (sql.includes('FROM withdrawal_requests')) {
      return { rows: [{ id: 'wd-1', amount_kobo: '15000', status: 'completed' }] };
    }
    return { rows: [] };
  });

  const server = app.listen(0);
  context.after(() => new Promise((resolve) => server.close(resolve)));
  await new Promise((resolve) => server.once('listening', resolve));
  const baseUrl = `http://127.0.0.1:${server.address().port}/api/v1`;

  const missingKeyRes = await fetch(`${baseUrl}/riders/me/withdrawals`, {
    method: 'POST',
    headers: {
      authorization: `Bearer ${token}`,
      'content-type': 'application/json',
    },
    body: JSON.stringify({}),
  });
  assert.equal(missingKeyRes.status, 400);
  assert.equal((await missingKeyRes.json()).error.code, 'IDEMPOTENCY_KEY_REQUIRED');

  const invalidRes = await fetch(`${baseUrl}/riders/me/withdrawals`, {
    method: 'POST',
    headers: {
      authorization: `Bearer ${token}`,
      'idempotency-key': 'key-1',
      'content-type': 'application/json',
    },
    body: JSON.stringify({
      amount_kobo: 500,
      bank_code: '058',
      bank_name: 'GTBank',
      account_number: '123',
      account_name: 'Demo',
    }),
  });
  assert.equal(invalidRes.status, 400);
  assert.equal((await invalidRes.json()).error.code, 'INVALID_WITHDRAWAL');

  context.mock.method(pool, 'connect', async () => ({
    async query(sql) {
      if (sql.includes('FROM withdrawal_requests')) return { rows: [] };
      if (sql.includes('SELECT balance_kobo::text AS balance_kobo')) {
        return { rows: [{ balance_kobo: '40000' }] };
      }
      if (sql.includes('INSERT INTO withdrawal_requests')) {
        return { rows: [{ id: 'wd-1', reference: 'PF-WD-1' }] };
      }
      if (sql.includes('UPDATE shop_ledger_accounts')) {
        return { rows: [{ balance_kobo: '25000' }] };
      }
      return { rows: [] };
    },
    release() {},
  }));

  const okRes = await fetch(`${baseUrl}/shops/shop-1/withdrawals`, {
    method: 'POST',
    headers: {
      authorization: `Bearer ${token}`,
      'idempotency-key': 'key-shop-1',
      'content-type': 'application/json',
    },
    body: JSON.stringify({
      amount_kobo: 15000,
      bank_code: '058',
      bank_name: 'GTBank',
      account_number: '0123456789',
      account_name: 'Moremi Print Hub',
    }),
  });
  assert.equal(okRes.status, 201);
  assert.equal((await okRes.json()).balance_kobo, '25000');

  const listRes = await fetch(`${baseUrl}/riders/me/withdrawals`, {
    headers: { authorization: `Bearer ${token}` },
  });
  assert.equal(listRes.status, 200);
  assert.equal((await listRes.json()).withdrawals.length, 1);
});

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

test('admin routes list and decide withdrawal payouts with validation', async (t) => {
  const adminToken = jwt.sign(
    { sid: '00000000-0000-4000-8000-000000000099', amr: ['pwd', 'totp'] },
    process.env.JWT_ACCESS_SECRET,
    { subject: 'admin-1', expiresIn: 60 },
  );
  t.mock.method(usersModule, 'findAuthenticatedUser', async () => ({
    id: 'admin-1',
    roles: ['staff'],
  }));
  t.mock.method(pool, 'query', async (sql) => {
    if (sql.includes('FROM staff_memberships')) {
      return { rows: [{ staff_role: 'administrator', granted_at: new Date() }] };
    }
    return { rows: [] };
  });
  t.mock.method(withdrawalsModule, 'decideWithdrawal', async (args) => {
    assert.equal(args.decision, 'pay');
    assert.equal(args.staffUserId, 'admin-1');
    return {
      kind: 'updated',
      withdrawal: {
        id: args.withdrawalId,
        status: 'completed',
        settlement_reference: 'SETTLE-9',
      },
    };
  });
  t.mock.method(withdrawalsModule, 'listWithdrawalsForStaff', async (args) => {
    assert.equal(args.status, 'pending');
    assert.equal(args.limit, 25);
    assert.equal(args.offset, 0);
    return {
      withdrawals: [{ id: 'wd-1', status: 'pending', amount_kobo: '10000' }],
      summary: {
        pending_count: 1,
        pending_amount_kobo: '10000',
        completed_count: 0,
        completed_amount_kobo: '0',
      },
      total: 1,
    };
  });

  const server = app.listen(0);
  t.after(() => new Promise((resolve) => server.close(resolve)));
  await new Promise((resolve) => server.once('listening', resolve));
  const baseUrl = `http://127.0.0.1:${server.address().port}/api/v1`;

  const badIdRes = await fetch(`${baseUrl}/admin/withdrawals/not-a-uuid/decision`, {
    method: 'POST',
    headers: {
      authorization: `Bearer ${adminToken}`,
      'content-type': 'application/json',
    },
    body: JSON.stringify({ decision: 'pay' }),
  });
  assert.equal(badIdRes.status, 400);
  assert.equal((await badIdRes.json()).error.code, 'INVALID_WITHDRAWAL_ID');

  const badReasonRes = await fetch(
    `${baseUrl}/admin/withdrawals/00000000-0000-4000-8000-000000000001/decision`,
    {
      method: 'POST',
      headers: {
        authorization: `Bearer ${adminToken}`,
        'content-type': 'application/json',
      },
      body: JSON.stringify({ decision: 'reject', failure_reason: 'no' }),
    },
  );
  assert.equal(badReasonRes.status, 400);
  assert.equal((await badReasonRes.json()).error.code, 'INVALID_REJECTION_REASON');

  const okPayRes = await fetch(
    `${baseUrl}/admin/withdrawals/00000000-0000-4000-8000-000000000001/decision`,
    {
      method: 'POST',
      headers: {
        authorization: `Bearer ${adminToken}`,
        'content-type': 'application/json',
      },
      body: JSON.stringify({ decision: 'pay', settlement_reference: 'SETTLE-9' }),
    },
  );
  assert.equal(okPayRes.status, 200);
  assert.equal((await okPayRes.json()).withdrawal.status, 'completed');

  const listRes = await fetch(
    `${baseUrl}/admin/withdrawals?limit=25&offset=0&status=pending`,
    {
      headers: { authorization: `Bearer ${adminToken}` },
    },
  );
  assert.equal(listRes.status, 200);
  const listBody = await listRes.json();
  assert.equal(listBody.summary.pending_count, 1);
  assert.equal(listBody.withdrawals.length, 1);
});
