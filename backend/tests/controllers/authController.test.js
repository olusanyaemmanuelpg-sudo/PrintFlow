process.env.JWT_ACCESS_SECRET ||= Buffer.alloc(32, 1).toString('hex');
process.env.STAFF_MFA_ENCRYPTION_KEY ||= Buffer.alloc(32, 9).toString(
  'base64',
);

const test = require('node:test');
const assert = require('node:assert/strict');
const bcrypt = require('bcrypt');
const jwt = require('jsonwebtoken');
const { pool } = require('../../src/database/pool');
const { config } = require('../../src/config');
const otpChallengeModel = require('../../src/models/otpChallengeModel');
const phoneOtpService = require('../../src/services/phoneOtpService');
const usersModule = require('../../src/modules/users');
const authModule = require('../../src/modules/auth');
const app = require('../../src/app');

async function withServer(t) {
  const server = app.listen(0);
  t.after(() => new Promise((resolve) => server.close(resolve)));
  await new Promise((resolve) => server.once('listening', resolve));
  return `http://127.0.0.1:${server.address().port}/api/v1/auth`;
}

function createClient(extraQuery) {
  const queries = [];
  return {
    queries,
    released: false,
    async query(sql, params) {
      queries.push(sql);
      if (extraQuery) {
        const result = await extraQuery(sql, params);
        if (result !== undefined) return result;
      }
      return { rows: [] };
    },
    release() {
      this.released = true;
    },
  };
}

test('resends a verification OTP for an unverified account', async (t) => {
  const deliveredChallenges = [];
  const client = createClient();
  const challenge = { id: 'challenge-1' };

  t.mock.method(pool, 'connect', async () => client);
  t.mock.method(usersModule, 'findByPhoneForUpdate', async () => ({
    id: 'user-1',
    phone_verified_at: null,
  }));
  t.mock.method(otpChallengeModel, 'createPending', async () => challenge);
  t.mock.method(phoneOtpService, 'deliverOtpChallenge', async (...args) => {
    deliveredChallenges.push(args);
  });

  const baseUrl = await withServer(t);
  const response = await fetch(`${baseUrl}/verify-phone/resend`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ phone: '08031234567' }),
  });
  const body = await response.json();

  assert.equal(response.status, 202);
  assert.match(body.message, /verification code has been sent/);
  assert.equal(client.queries[0], 'BEGIN');
  assert.equal(client.queries[1], 'COMMIT');
  assert.equal(client.released, true);
  assert.equal(deliveredChallenges.length, 1);
  assert.deepEqual(deliveredChallenges[0], [challenge, '+2348031234567']);
});

test('does not send another code for an already verified account', async (t) => {
  const deliveredChallenges = [];
  const client = createClient();
  t.mock.method(pool, 'connect', async () => client);
  t.mock.method(usersModule, 'findByPhoneForUpdate', async () => ({
    id: 'user-1',
    phone_verified_at: new Date(),
  }));
  const createPending = t.mock.method(
    otpChallengeModel,
    'createPending',
    async () => ({ id: 'unexpected' }),
  );
  t.mock.method(phoneOtpService, 'deliverOtpChallenge', async (...args) => {
    deliveredChallenges.push(args);
  });

  const baseUrl = await withServer(t);
  const response = await fetch(`${baseUrl}/verify-phone/resend`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ phone: '08031234567' }),
  });

  assert.equal(response.status, 202);
  assert.equal(createPending.mock.callCount(), 0);
  assert.equal(deliveredChallenges.length, 0);
});

test('returns the existing cooldown response when a resend is rate limited', async (t) => {
  const client = createClient();
  t.mock.method(pool, 'connect', async () => client);
  t.mock.method(usersModule, 'findByPhoneForUpdate', async () => ({
    id: 'user-1',
    phone_verified_at: null,
  }));
  t.mock.method(otpChallengeModel, 'createPending', async () => {
    const error = new Error('OTP_RATE_LIMITED');
    error.code = 'OTP_RATE_LIMITED';
    error.retryAfterSeconds = 42;
    throw error;
  });

  const baseUrl = await withServer(t);
  const response = await fetch(`${baseUrl}/verify-phone/resend`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ phone: '08031234567' }),
  });
  const body = await response.json();

  assert.equal(response.status, 429);
  assert.equal(body.error.code, 'OTP_RATE_LIMITED');
  assert.equal(body.error.retryAfterSeconds, 42);
  assert.equal(client.queries.at(-1), 'ROLLBACK');
  assert.equal(client.released, true);
});

test('requires staff TOTP before creating a session', async (t) => {
  const password = 'correct-staff-password';
  const passwordHash = await bcrypt.hash(password, 4);
  const secret = authModule.createMfaSecret();
  const validCode = authModule.createTotpCode(
    secret,
    Math.floor(Date.now() / 1000 / 30),
  );

  t.mock.method(usersModule, 'findCredentialsByEmail', async () => ({
    id: 'staff-1',
    full_name: 'Staff User',
    email: 'staff@example.edu',
    phone: null,
    phone_verified_at: null,
    password_hash: passwordHash,
    roles: ['staff'],
  }));

  const baseUrl = await withServer(t);
  const missingCodeResponse = await fetch(`${baseUrl}/login`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ email: 'staff@example.edu', password }),
  });
  assert.equal(missingCodeResponse.status, 401);
  assert.equal((await missingCodeResponse.json()).error.code, 'STAFF_MFA_REQUIRED');

  const client = createClient((sql) => {
    if (sql.includes('FROM staff_mfa_factors')) {
      return {
        rows: [{
          secret_ciphertext: authModule.encryptMfaSecret(secret),
          last_used_step: null,
          failed_attempts: 0,
          locked_until: null,
        }],
      };
    }
    return undefined;
  });
  t.mock.method(pool, 'connect', async () => client);

  const verifiedResponse = await fetch(`${baseUrl}/login`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({
      email: 'staff@example.edu',
      password,
      mfaCode: validCode,
    }),
  });
  assert.equal(verifiedResponse.status, 200);
  const body = await verifiedResponse.json();
  assert.equal(body.token_type, 'Bearer');
  const setCookies = verifiedResponse.headers.getSetCookie();
  assert.equal(setCookies.length, 1);
  assert.deepEqual(
    jwt.verify(body.access_token, process.env.JWT_ACCESS_SECRET).amr,
    ['pwd', 'totp'],
  );
});

test('verifies student passwords before issuing a session', async (t) => {
  const password = 'correct-student-password';
  const passwordHash = await bcrypt.hash(password, 4);
  t.mock.method(usersModule, 'findCredentialsByEmail', async () => ({
    id: 'student-1',
    full_name: 'Student User',
    email: 'student@example.edu',
    phone: '+2348031234567',
    phone_verified_at: new Date(),
    password_hash: passwordHash,
    roles: ['student'],
  }));
  const connect = t.mock.method(pool, 'connect', async () => createClient());

  const baseUrl = await withServer(t);
  const invalidResponse = await fetch(`${baseUrl}/login`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ email: 'student@example.edu', password: 'wrong-password' }),
  });
  assert.equal(invalidResponse.status, 401);
  assert.equal(
    (await invalidResponse.json()).error.message,
    'Email or password is incorrect.',
  );
  assert.equal(connect.mock.callCount(), 0);

  const validResponse = await fetch(`${baseUrl}/login`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ email: 'student@example.edu', password }),
  });
  assert.equal(validResponse.status, 200);
  const body = await validResponse.json();
  assert.equal(body.user.email, 'student@example.edu');
  assert.ok(body.access_token);
  const setCookie = validResponse.headers.get('set-cookie') || '';
  assert.match(setCookie, /HttpOnly/i);
  assert.match(
    setCookie,
    new RegExp(`SameSite=${config.nodeEnv === 'production' ? 'None' : 'Strict'}`, 'i'),
  );
  assert.equal(connect.mock.callCount(), 1);
});
