process.env.TERMII_API_KEY ||= 'test-api-key';
process.env.TERMII_SENDER_ID ||= 'PrintFlow';

const test = require('node:test');
const assert = require('node:assert/strict');
const { sendOtp } = require('../../src/services/smsService');

test('sends OTP through Termii transactional DND channel', async (context) => {
  let requestUrl;
  let requestOptions;
  context.mock.method(global, 'fetch', async (url, options) => {
    requestUrl = url;
    requestOptions = options;
    return {
      ok: true,
      json: async () => ({ code: 'ok' }),
    };
  });

  await sendOtp('+2348031234567', '012345');

  assert.equal(requestUrl.toString(), 'https://api.ng.termii.com/api/sms/send');
  assert.equal(requestOptions.method, 'POST');
  assert.deepEqual(JSON.parse(requestOptions.body), {
    api_key: 'test-api-key',
    to: '2348031234567',
    from: 'PrintFlow',
    sms: 'Your PrintFlow verification code is 012345. It expires in 10 minutes.',
    type: 'plain',
    channel: 'dnd',
  });
});

test('surfaces Termii delivery failures without exposing provider details', async (context) => {
  context.mock.method(global, 'fetch', async () => ({
    ok: false,
    json: async () => ({ message: 'private provider error' }),
  }));

  await assert.rejects(sendOtp('+2348031234567', '012345'), {
    code: 'SMS_DELIVERY_FAILED',
    message: 'SMS provider rejected the message',
  });
});
