process.env.JWT_ACCESS_SECRET ||= Buffer.alloc(32, 1).toString('hex');
process.env.DELIVERY_CODE_ENCRYPTION_KEY ||= Buffer.alloc(32, 7).toString(
  'base64',
);

const test = require('node:test');
const assert = require('node:assert/strict');
const jwt = require('jsonwebtoken');
const { pool } = require('../../src/database/pool');
const { config } = require('../../src/config');
const phoneOtpService = require('../../src/services/phoneOtpService');
const usersModule = require('../../src/modules/users');
const authModule = require('../../src/modules/auth');
const app = require('../../src/app');

const userId = '00000000-0000-4000-8000-000000000201';
const sessionId = '00000000-0000-4000-8000-000000000202';

async function withServer(t) {
  const server = app.listen(0);
  t.after(() => new Promise((resolve) => server.close(resolve)));
  await new Promise((resolve) => server.once('listening', resolve));
  return `http://127.0.0.1:${server.address().port}/api/v1/auth`;
}

test('auth module exposes only its public contract and hides repositories/controller', () => {
  assert.equal(typeof authModule.createRoutes, 'function');
  assert.equal(typeof authModule.register, 'function');
  assert.equal(typeof authModule.refreshSession, 'function');
  assert.equal(typeof authModule.revokeAllSessionsForUserInTransaction, 'function');
  assert.equal(typeof authModule.enrollMfaFactorInTransaction, 'function');

  for (const internalName of [
    'createWithRefreshToken',
    'findRefreshTokenForUpdate',
    'findFactorForUpdate',
    'incrementFailures',
    'deleteFactorsForUser',
  ]) {
    assert.equal(Object.hasOwn(authModule, internalName), false);
  }
});

test('POST /api/v1/auth/register creates pending user and sends OTP after COMMIT', async (t) => {
  const queries = [];
  let committedBeforeSend = false;

  t.mock.method(pool, 'connect', async () => ({
    async query(sql) {
      queries.push(sql);
      return { rows: [] };
    },
    release() {},
  }));
  t.mock.method(usersModule, 'createOrFindPending', async () => ({
    id: userId,
    phone: '+2348031234567',
    phone_verified_at: null,
  }));
  t.mock.method(phoneOtpService, 'createPendingChallenge', async () => ({
    id: 'otp-1',
  }));
  t.mock.method(phoneOtpService, 'deliverOtpChallenge', async () => {
    committedBeforeSend = queries.includes('COMMIT');
  });

  const baseUrl = await withServer(t);
  const response = await fetch(`${baseUrl}/register`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({
      fullName: 'Ada Lovelace',
      email: 'ada@student.oauife.edu.ng',
      phone: '08031234567',
      matricNumber: 'CSC/2021/001',
      password: 'very-secure-password',
    }),
  });

  assert.equal(response.status, 202);
  assert.equal(committedBeforeSend, true);
});

test('POST /api/v1/auth/refresh rotates refresh tokens and revokes reused tokens via users phone status', async (t) => {
  const queries = [];
  let tokenState = {
    token_id: 'tok-1',
    token_expires_at: new Date(Date.now() + 60_000),
    used_at: null,
    session_id: sessionId,
    user_id: userId,
    session_expires_at: new Date(Date.now() + 60_000),
    revoked_at: null,
    mfa_verified_at: null,
  };

  t.mock.method(pool, 'connect', async () => ({
    async query(sql) {
      queries.push(sql);
      if (sql === 'BEGIN' || sql === 'COMMIT' || sql === 'ROLLBACK') {
        return { rows: [] };
      }
      if (sql.includes('FROM refresh_tokens rt')) {
        return { rows: [tokenState] };
      }
      if (sql.includes('UPDATE refresh_tokens SET used_at')) {
        return { rows: [] };
      }
      if (sql.includes('INSERT INTO refresh_tokens')) {
        return { rows: [] };
      }
      if (sql.includes('UPDATE auth_sessions')) {
        return { rows: [] };
      }
      throw new Error(`Unexpected SQL: ${sql}`);
    },
    release() {},
  }));
  t.mock.method(usersModule, 'getPhoneVerificationStatus', async (id) => {
    assert.equal(id, userId);
    return { phone_verified_at: new Date() };
  });

  const baseUrl = await withServer(t);
  const rotated = await fetch(`${baseUrl}/refresh`, {
    method: 'POST',
    headers: {
      origin: config.clientOrigin,
      cookie: 'printflow_refresh=valid-refresh-token',
    },
  });
  assert.equal(rotated.status, 200);
  const rotatedBody = await rotated.json();
  assert.equal(rotatedBody.token_type, 'Bearer');
  assert.equal(jwt.verify(rotatedBody.access_token, process.env.JWT_ACCESS_SECRET).sub, userId);
  assert.match(rotated.headers.get('set-cookie') || '', /printflow_refresh=/);

  queries.length = 0;
  tokenState = { ...tokenState, used_at: new Date() };
  const reused = await fetch(`${baseUrl}/refresh`, {
    method: 'POST',
    headers: {
      origin: config.clientOrigin,
      cookie: 'printflow_refresh=valid-refresh-token',
    },
  });
  assert.equal(reused.status, 401);
  assert.equal((await reused.json()).error.code, 'REFRESH_REUSED');
  assert.equal(
    queries.some((sql) => sql.includes('UPDATE auth_sessions') && sql.includes('revoked_at')),
    true,
  );
});

test('POST /api/v1/auth/password/reset revokes all sessions inside the same transaction', async (t) => {
  const queries = [];
  t.mock.method(pool, 'connect', async () => ({
    async query(sql) {
      queries.push(sql);
      if (sql === 'BEGIN' || sql === 'COMMIT' || sql === 'ROLLBACK') {
        return { rows: [] };
      }
      if (sql.includes('UPDATE auth_sessions')) {
        return { rows: [] };
      }
      throw new Error(`Unexpected SQL: ${sql}`);
    },
    release() {},
  }));
  t.mock.method(usersModule, 'findPasswordResetCandidateByEmail', async () => ({
    id: userId,
    phone: '+2348031234567',
  }));
  t.mock.method(phoneOtpService, 'validateOtpChallenge', async () => ({
    valid: true,
  }));
  let passwordUpdated = false;
  t.mock.method(usersModule, 'updatePassword', async (_tx, id) => {
    assert.equal(id, userId);
    passwordUpdated = true;
  });

  const baseUrl = await withServer(t);
  const response = await fetch(`${baseUrl}/password/reset`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({
      email: 'ada@student.oauife.edu.ng',
      code: '123456',
      newPassword: 'new-strong-password',
    }),
  });

  assert.equal(response.status, 200);
  assert.equal(passwordUpdated, true);
  assert.equal(queries[0], 'BEGIN');
  assert.equal(
    queries.some((sql) => sql.includes('UPDATE auth_sessions') && sql.includes('revoked_at')),
    true,
  );
  assert.equal(queries.at(-1), 'COMMIT');
});
