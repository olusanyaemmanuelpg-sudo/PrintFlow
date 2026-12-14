const test = require('node:test');
const assert = require('node:assert/strict');
const {
  createMessageCentralService,
} = require('../../src/services/messageCentralService');

const credentials = { authToken: 'dashboard-auth-token' };

function response(payload, ok = true) {
  return { ok, json: async () => payload };
}

function createFetch(responses) {
  const calls = [];
  const fetchImpl = async (url, options) => {
    calls.push({ url: new URL(url), options });
    const next = responses.shift();
    if (!next) throw new Error('Unexpected request');
    return next;
  };
  return { calls, fetchImpl };
}

test('uses the dashboard Auth Token to send and validate a Nigerian SMS OTP', async () => {
  const { calls, fetchImpl } = createFetch([
    response({
      responseCode: 200,
      data: { verificationId: 'verification-123', timeout: 90 },
    }),
    response({
      responseCode: 200,
      data: { verificationStatus: 'VERIFICATION_COMPLETED' },
    }),
  ]);
  const service = createMessageCentralService({
    credentials,
    fetchImpl,
    baseUrl: 'https://cpaas.messagecentral.com',
  });

  const sent = await service.sendOtp('+2348031234567');
  assert.deepEqual(sent, {
    verificationId: 'verification-123',
    timeoutSeconds: 90,
  });
  await service.validateOtp(sent.verificationId, '123456');

  assert.equal(calls.length, 2);
  assert.equal(calls[0].url.pathname, '/verification/v3/send');
  assert.equal(calls[0].url.searchParams.get('countryCode'), '234');
  assert.equal(calls[0].url.searchParams.get('mobileNumber'), '8031234567');
  assert.equal(calls[0].url.searchParams.get('flowType'), 'SMS');
  assert.equal(calls[0].url.searchParams.get('otpLength'), '6');
  assert.equal(calls[0].options.method, 'POST');
  assert.equal(calls[0].options.headers.authToken, 'dashboard-auth-token');
  assert.equal(calls[1].url.pathname, '/verification/v3/validateOtp');
  assert.equal(calls[1].url.searchParams.get('verificationId'), 'verification-123');
  assert.equal(calls[1].url.searchParams.get('code'), '123456');
});

test('maps invalid and expired provider OTP responses to safe errors', async () => {
  const invalid = createFetch([
    response({ responseCode: 702 }),
  ]);
  const invalidService = createMessageCentralService({
    credentials,
    fetchImpl: invalid.fetchImpl,
  });
  await assert.rejects(
    invalidService.validateOtp('verification-123', '000000'),
    { code: 'INVALID_OTP' },
  );

  const expired = createFetch([
    response({ responseCode: 705 }),
  ]);
  const expiredService = createMessageCentralService({
    credentials,
    fetchImpl: expired.fetchImpl,
  });
  await assert.rejects(
    expiredService.validateOtp('verification-123', '123456'),
    { code: 'OTP_EXPIRED' },
  );

  const invalidSession = createFetch([
    response({ responseCode: 505 }, false),
  ]);
  const invalidSessionService = createMessageCentralService({
    credentials,
    fetchImpl: invalidSession.fetchImpl,
  });
  await assert.rejects(
    invalidSessionService.validateOtp('verification-123', '123456'),
    { code: 'OTP_EXPIRED' },
  );
});

test('accepts a provider-confirmed completed verification and maps provider limits', async () => {
  const alreadyVerified = createFetch([
    response({ responseCode: 703 }),
  ]);
  const alreadyVerifiedService = createMessageCentralService({
    credentials,
    fetchImpl: alreadyVerified.fetchImpl,
  });
  assert.equal(
    await alreadyVerifiedService.validateOtp('verification-123', '123456'),
    true,
  );

  const rateLimited = createFetch([
    response({ responseCode: 800 }, false),
  ]);
  const rateLimitedService = createMessageCentralService({
    credentials,
    fetchImpl: rateLimited.fetchImpl,
  });
  await assert.rejects(
    rateLimitedService.validateOtp('verification-123', '123456'),
    { code: 'OTP_RATE_LIMITED' },
  );

  const sendRateLimited = createFetch([
    response({ responseCode: 800 }, false),
  ]);
  const sendRateLimitedService = createMessageCentralService({
    credentials,
    fetchImpl: sendRateLimited.fetchImpl,
  });
  await assert.rejects(
    sendRateLimitedService.sendOtp('+2348031234567'),
    { code: 'OTP_RATE_LIMITED' },
  );
});

test('rejects missing Auth Tokens and provider failures without leaking responses', async () => {
  const unconfigured = createMessageCentralService({
    credentials: {},
    fetchImpl: async () => {
      throw new Error('should not be called');
    },
  });
  await assert.rejects(unconfigured.sendOtp('+2348031234567'), {
    code: 'MESSAGE_CENTRAL_NOT_CONFIGURED',
  });

  const failed = createFetch([
    response({ responseCode: 401, message: 'private provider detail' }, false),
  ]);
  const failedService = createMessageCentralService({
    credentials,
    fetchImpl: failed.fetchImpl,
  });
  await assert.rejects(failedService.sendOtp('+2348031234567'), {
    code: 'MESSAGE_CENTRAL_DELIVERY_FAILED',
    message: 'MESSAGE_CENTRAL_DELIVERY_FAILED',
  });
});
