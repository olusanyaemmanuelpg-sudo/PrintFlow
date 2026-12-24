process.env.JWT_ACCESS_SECRET ||= Buffer.alloc(32, 1).toString('hex');
process.env.DELIVERY_CODE_ENCRYPTION_KEY ||= Buffer.alloc(32, 7).toString(
  'base64',
);

const test = require('node:test');
const assert = require('node:assert/strict');
const jwt = require('jsonwebtoken');
const { pool } = require('../../src/database/pool');
const phoneOtpService = require('../../src/services/phoneOtpService');
const usersModule = require('../../src/modules/users');
const app = require('../../src/app');

const userId = '00000000-0000-4000-8000-000000000101';
const sessionId = '00000000-0000-4000-8000-000000000102';

function tokenFor(id = userId) {
  return jwt.sign({ sid: sessionId }, process.env.JWT_ACCESS_SECRET, {
    subject: id,
    expiresIn: 60,
  });
}

function makeAuthUser(overrides = {}) {
  return {
    id: userId,
    full_name: 'Tunde Adebayo',
    email: 'tunde.ade@student.oauife.edu.ng',
    phone: '+2348031234567',
    matric_number: 'CSC/2021/084',
    phone_verified_at: '2026-12-01T10:00:00.000Z',
    pending_phone: null,
    roles: ['student'],
    ...overrides,
  };
}

async function withServer(context) {
  const server = app.listen(0);
  context.after(() => new Promise((resolve) => server.close(resolve)));
  await new Promise((resolve) => server.once('listening', resolve));
  return `http://127.0.0.1:${server.address().port}/api/v1`;
}

test('users module exports only its public contract and hides repository internals', () => {
  assert.equal(typeof usersModule.createRoutes, 'function');
  assert.equal(typeof usersModule.updateProfile, 'function');
  assert.equal(typeof usersModule.verifyPendingPhone, 'function');
  assert.equal(typeof usersModule.findAuthenticatedUser, 'function');
  assert.equal(typeof usersModule.listUsersForStaff, 'function');

  for (const internalMethod of [
    'findAccountForUpdate',
    'phoneIsInUse',
    'setPendingPhone',
    'updateFullName',
    'updateVerifiedPhone',
  ]) {
    assert.equal(Object.hasOwn(usersModule, internalMethod), false);
  }
});

test('GET /api/v1/me returns formatted user profile without internal DB columns', async (context) => {
  context.mock.method(pool, 'query', async () => ({
    rows: [makeAuthUser()],
  }));

  const baseUrl = await withServer(context);
  const response = await fetch(`${baseUrl}/me`, {
    headers: { authorization: `Bearer ${tokenFor()}` },
  });

  assert.equal(response.status, 200);
  const body = await response.json();
  assert.deepEqual(body.user, {
    id: userId,
    fullName: 'Tunde Adebayo',
    email: 'tunde.ade@student.oauife.edu.ng',
    phone: '+2348031234567',
    matricNumber: 'CSC/2021/084',
    phoneVerifiedAt: '2026-12-01T10:00:00.000Z',
    pendingPhone: null,
    roles: ['student'],
  });
});

test('PATCH /api/v1/me updates fullName without OTP and triggers OTP only after COMMIT for a new phone', async (context) => {
  const queries = [];
  let committedBeforeDeliver = false;
  let released = false;

  context.mock.method(pool, 'query', async () => ({
    rows: [makeAuthUser()],
  }));
  context.mock.method(pool, 'connect', async () => ({
    async query(sql, params) {
      queries.push(sql);
      if (sql === 'BEGIN' || sql === 'COMMIT' || sql === 'ROLLBACK') {
        return { rows: [] };
      }
      if (sql.includes('FROM users WHERE id = $1 FOR UPDATE')) {
        return { rows: [makeAuthUser()] };
      }
      if (sql.includes('FROM users') && sql.includes('phone = $1 OR pending_phone = $1')) {
        return { rowCount: 0, rows: [] };
      }
      if (sql.includes('SET full_name = $2')) {
        return { rows: [makeAuthUser({ full_name: params[1] })] };
      }
      if (sql.includes('SET pending_phone = $2')) {
        return {
          rows: [makeAuthUser({ full_name: 'Adewale Tunde', pending_phone: params[1] })],
        };
      }
      throw new Error(`Unexpected SQL: ${sql}`);
    },
    release() {
      released = true;
    },
  }));
  context.mock.method(phoneOtpService, 'createPendingChallenge', async () => ({
    id: 'challenge-123',
  }));
  context.mock.method(phoneOtpService, 'deliverOtpChallenge', async (challenge, phone) => {
    committedBeforeDeliver = queries.includes('COMMIT');
    assert.equal(challenge.id, 'challenge-123');
    assert.equal(phone, '+2348098765432');
  });

  const baseUrl = await withServer(context);
  const response = await fetch(`${baseUrl}/me`, {
    method: 'PATCH',
    headers: {
      authorization: `Bearer ${tokenFor()}`,
      'content-type': 'application/json',
    },
    body: JSON.stringify({ fullName: 'Adewale Tunde', phone: '08098765432' }),
  });

  assert.equal(response.status, 200);
  const body = await response.json();
  assert.equal(body.phoneVerificationRequired, true);
  assert.equal(body.user.fullName, 'Adewale Tunde');
  assert.equal(body.user.pendingPhone, '+2348098765432');
  assert.equal(committedBeforeDeliver, true);
  assert.equal(released, true);
});

test('PATCH /api/v1/me returns 409 PHONE_IN_USE and rolls back when phone belongs to another user', async (context) => {
  const queries = [];
  context.mock.method(pool, 'query', async () => ({
    rows: [makeAuthUser()],
  }));
  context.mock.method(pool, 'connect', async () => ({
    async query(sql) {
      queries.push(sql);
      if (sql === 'BEGIN' || sql === 'ROLLBACK') return { rows: [] };
      if (sql.includes('FROM users WHERE id = $1 FOR UPDATE')) {
        return { rows: [makeAuthUser()] };
      }
      if (sql.includes('phone = $1 OR pending_phone = $1')) {
        return { rowCount: 1, rows: [{ '?column?': 1 }] };
      }
      throw new Error(`Unexpected SQL: ${sql}`);
    },
    release() {},
  }));

  const baseUrl = await withServer(context);
  const response = await fetch(`${baseUrl}/me`, {
    method: 'PATCH',
    headers: {
      authorization: `Bearer ${tokenFor()}`,
      'content-type': 'application/json',
    },
    body: JSON.stringify({ phone: '08098765432' }),
  });

  assert.equal(response.status, 409);
  const body = await response.json();
  assert.equal(body.error.code, 'PHONE_IN_USE');
  assert.equal(queries.includes('ROLLBACK'), true);
});

test('POST /api/v1/me/phone/verify returns 400 when no phone change is pending', async (context) => {
  context.mock.method(pool, 'query', async () => ({
    rows: [makeAuthUser({ pending_phone: null })],
  }));
  context.mock.method(pool, 'connect', async () => ({
    async query(sql) {
      if (sql === 'BEGIN' || sql === 'COMMIT') return { rows: [] };
      if (sql.includes('FROM users WHERE id = $1 FOR UPDATE')) {
        return { rows: [makeAuthUser({ pending_phone: null })] };
      }
      throw new Error(`Unexpected SQL: ${sql}`);
    },
    release() {},
  }));

  const baseUrl = await withServer(context);
  const response = await fetch(`${baseUrl}/me/phone/verify`, {
    method: 'POST',
    headers: {
      authorization: `Bearer ${tokenFor()}`,
      'content-type': 'application/json',
    },
    body: JSON.stringify({ code: '123456' }),
  });

  assert.equal(response.status, 400);
  const body = await response.json();
  assert.equal(body.error.code, 'NO_PHONE_CHANGE_PENDING');
});

test('POST /api/v1/me/phone/verify commits failed attempt count and promotes verified phone on valid code', async (context) => {
  const queries = [];
  let validAttempt = false;

  context.mock.method(pool, 'query', async () => ({
    rows: [makeAuthUser({ pending_phone: '+2348098765432' })],
  }));
  context.mock.method(pool, 'connect', async () => ({
    async query(sql, params) {
      queries.push(sql);
      if (sql === 'BEGIN' || sql === 'COMMIT' || sql === 'ROLLBACK') {
        return { rows: [] };
      }
      if (sql.includes('FROM users WHERE id = $1 FOR UPDATE')) {
        return { rows: [makeAuthUser({ pending_phone: '+2348098765432' })] };
      }
      if (sql.includes('SET phone = $2')) {
        return {
          rows: [makeAuthUser({ phone: params[1], pending_phone: null })],
        };
      }
      throw new Error(`Unexpected SQL: ${sql}`);
    },
    release() {},
  }));
  context.mock.method(phoneOtpService, 'validateOtpChallenge', async () => {
    return validAttempt ? { valid: true } : { valid: false, code: 'INVALID_OTP' };
  });

  const baseUrl = await withServer(context);
  const failed = await fetch(`${baseUrl}/me/phone/verify`, {
    method: 'POST',
    headers: {
      authorization: `Bearer ${tokenFor()}`,
      'content-type': 'application/json',
    },
    body: JSON.stringify({ code: '000000' }),
  });
  assert.equal(failed.status, 400);
  assert.equal(queries.includes('COMMIT'), true);

  queries.length = 0;
  validAttempt = true;
  const succeeded = await fetch(`${baseUrl}/me/phone/verify`, {
    method: 'POST',
    headers: {
      authorization: `Bearer ${tokenFor()}`,
      'content-type': 'application/json',
    },
    body: JSON.stringify({ code: '654321' }),
  });
  assert.equal(succeeded.status, 200);
  const body = await succeeded.json();
  assert.equal(body.user.phone, '+2348098765432');
  assert.equal(body.user.pendingPhone, null);
});
