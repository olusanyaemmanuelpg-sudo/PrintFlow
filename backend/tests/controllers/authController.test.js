process.env.JWT_ACCESS_SECRET ||= Buffer.alloc(32, 1).toString('hex');

const test = require('node:test');
const assert = require('node:assert/strict');
const bcrypt = require('bcrypt');
const jwt = require('jsonwebtoken');
const { pool } = require('../../src/database/pool');
const userModel = require('../../src/models/userModel');
const authSessionModel = require('../../src/models/authSessionModel');
const otpChallengeModel = require('../../src/models/otpChallengeModel');
const phoneOtpService = require('../../src/services/phoneOtpService');
const staffMfaService = require('../../src/services/staffMfaService');
const { config } = require('../../src/config');

const deliveredChallenges = [];
const originalDeliverOtpChallenge = phoneOtpService.deliverOtpChallenge;
phoneOtpService.deliverOtpChallenge = async (...args) => {
  deliveredChallenges.push(args);
};
const {
  login,
  resendPhoneVerification,
} = require('../../src/controllers/authController');
phoneOtpService.deliverOtpChallenge = originalDeliverOtpChallenge;

function createResponse() {
  return {
    statusCode: undefined,
    body: undefined,
    status(statusCode) {
      this.statusCode = statusCode;
      return this;
    },
    json(body) {
      this.body = body;
      return this;
    },
    cookie(name, value, options) {
      this.cookies ||= [];
      this.cookies.push({ name, value, options });
      return this;
    },
    clearCookie() {
      return this;
    },
  };
}

function createClient() {
  const queries = [];
  return {
    queries,
    released: false,
    async query(sql) {
      queries.push(sql);
    },
    release() {
      this.released = true;
    },
  };
}

test('resends a verification OTP for an unverified account', async (t) => {
  deliveredChallenges.length = 0;
  const client = createClient();
  const challenge = { id: 'challenge-1' };
  t.mock.method(pool, 'connect', async () => client);
  t.mock.method(userModel, 'findByPhoneForUpdate', async () => ({
    id: 'user-1',
    phone_verified_at: null,
  }));
  t.mock.method(otpChallengeModel, 'createPending', async () => challenge);

  const response = createResponse();
  let nextError;
  await resendPhoneVerification(
    { body: { phone: '08031234567' } },
    response,
    (error) => { nextError = error; },
  );

  assert.equal(response.statusCode, 202);
  assert.match(response.body.message, /verification code has been sent/);
  assert.equal(client.queries[0], 'BEGIN');
  assert.equal(client.queries[1], 'COMMIT');
  assert.equal(client.released, true);
  assert.equal(deliveredChallenges.length, 1);
  assert.deepEqual(deliveredChallenges[0], [challenge, '+2348031234567']);
  assert.equal(nextError, undefined);
});

test('does not send another code for an already verified account', async (t) => {
  deliveredChallenges.length = 0;
  const client = createClient();
  t.mock.method(pool, 'connect', async () => client);
  t.mock.method(userModel, 'findByPhoneForUpdate', async () => ({
    id: 'user-1',
    phone_verified_at: new Date(),
  }));
  const createPending = t.mock.method(
    otpChallengeModel,
    'createPending',
    async () => ({ id: 'unexpected' }),
  );

  const response = createResponse();
  await resendPhoneVerification(
    { body: { phone: '08031234567' } },
    response,
    (error) => { throw error; },
  );

  assert.equal(response.statusCode, 202);
  assert.equal(createPending.mock.callCount(), 0);
  assert.equal(deliveredChallenges.length, 0);
});

test('returns the existing cooldown response when a resend is rate limited', async (t) => {
  deliveredChallenges.length = 0;
  const client = createClient();
  t.mock.method(pool, 'connect', async () => client);
  t.mock.method(userModel, 'findByPhoneForUpdate', async () => ({
    id: 'user-1',
    phone_verified_at: null,
  }));
  t.mock.method(otpChallengeModel, 'createPending', async () => {
    const error = new Error('OTP_RATE_LIMITED');
    error.code = 'OTP_RATE_LIMITED';
    error.retryAfterSeconds = 42;
    throw error;
  });

  const response = createResponse();
  await resendPhoneVerification(
    { body: { phone: '08031234567' } },
    response,
    (error) => { throw error; },
  );

  assert.equal(response.statusCode, 429);
  assert.equal(response.body.error.code, 'OTP_RATE_LIMITED');
  assert.equal(response.body.error.retryAfterSeconds, 42);
  assert.equal(client.queries.at(-1), 'ROLLBACK');
  assert.equal(client.released, true);
});

test('requires staff TOTP before creating a session', async (t) => {
  const password = 'correct-staff-password';
  const passwordHash = await bcrypt.hash(password, 4);
  t.mock.method(userModel, 'findCredentialsByEmail', async () => ({
    id: 'staff-1',
    full_name: 'Staff User',
    email: 'staff@example.edu',
    phone: null,
    phone_verified_at: null,
    password_hash: passwordHash,
    roles: ['staff'],
  }));
  const verifyCode = t.mock.method(
    staffMfaService,
    'verifyCode',
    async () => ({ kind: 'verified' }),
  );
  const client = createClient();
  t.mock.method(pool, 'connect', async () => client);
  t.mock.method(authSessionModel, 'createWithRefreshToken', async () => {});

  const missingCodeResponse = createResponse();
  await login(
    {
      body: { email: 'staff@example.edu', password },
      get: () => '',
    },
    missingCodeResponse,
    (error) => { throw error; },
  );
  assert.equal(missingCodeResponse.statusCode, 401);
  assert.equal(missingCodeResponse.body.error.code, 'STAFF_MFA_REQUIRED');
  assert.equal(verifyCode.mock.callCount(), 0);

  const verifiedResponse = createResponse();
  await login(
    {
      body: { email: 'staff@example.edu', password, mfaCode: '123456' },
      get: () => '',
    },
    verifiedResponse,
    (error) => { throw error; },
  );
  assert.equal(verifiedResponse.statusCode, 200);
  assert.equal(verifiedResponse.body.token_type, 'Bearer');
  assert.equal(verifyCode.mock.callCount(), 1);
  assert.equal(verifiedResponse.cookies.length, 1);
  assert.deepEqual(
    jwt.verify(
      verifiedResponse.body.access_token,
      process.env.JWT_ACCESS_SECRET,
    ).amr,
    ['pwd', 'totp'],
  );
});

test('verifies student passwords before issuing a session', async (t) => {
  const password = 'correct-student-password';
  const passwordHash = await bcrypt.hash(password, 4);
  t.mock.method(userModel, 'findCredentialsByEmail', async () => ({
    id: 'student-1',
    full_name: 'Student User',
    email: 'student@example.edu',
    phone: '+2348031234567',
    phone_verified_at: new Date(),
    password_hash: passwordHash,
    roles: ['student'],
  }));
  const connect = t.mock.method(pool, 'connect', async () => createClient());
  t.mock.method(authSessionModel, 'createWithRefreshToken', async () => {});

  const invalidResponse = createResponse();
  await login(
    {
      body: { email: 'student@example.edu', password: 'wrong-password' },
      get: () => '',
    },
    invalidResponse,
    (error) => { throw error; },
  );
  assert.equal(invalidResponse.statusCode, 401);
  assert.equal(invalidResponse.body.error.message, 'Email or password is incorrect.');
  assert.equal(connect.mock.callCount(), 0);

  const validResponse = createResponse();
  await login(
    {
      body: { email: 'student@example.edu', password },
      get: () => '',
    },
    validResponse,
    (error) => { throw error; },
  );
  assert.equal(validResponse.statusCode, 200);
  assert.equal(validResponse.body.user.email, 'student@example.edu');
  assert.equal(validResponse.cookies[0].options.sameSite,
    config.nodeEnv === 'production' ? 'none' : 'strict');
  assert.equal(validResponse.cookies[0].options.secure,
    config.nodeEnv === 'production');
  assert.ok(validResponse.body.access_token);
  assert.equal(validResponse.cookies.length, 1);
  assert.equal(connect.mock.callCount(), 1);
});
