const test = require('node:test');
const assert = require('node:assert/strict');
const { pool } = require('../../src/database/pool');
const userModel = require('../../src/models/userModel');
const otpChallengeModel = require('../../src/models/otpChallengeModel');
const phoneOtpService = require('../../src/services/phoneOtpService');

const deliveredChallenges = [];
const originalDeliverOtpChallenge = phoneOtpService.deliverOtpChallenge;
phoneOtpService.deliverOtpChallenge = async (...args) => {
  deliveredChallenges.push(args);
};
const { resendPhoneVerification } = require('../../src/controllers/authController');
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
