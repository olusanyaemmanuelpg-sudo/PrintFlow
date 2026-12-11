const { config } = require('../config');

async function sendOtp(phone, code) {
  const { apiKey, senderId, baseUrl, channel } = config.termii;
  if (!apiKey || !senderId) {
    const error = new Error('SMS delivery is not configured');
    error.code = 'SMS_NOT_CONFIGURED';
    throw error;
  }

  let response;
  try {
    response = await fetch(new URL('/api/sms/send', baseUrl), {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      signal: AbortSignal.timeout(10_000),
      body: JSON.stringify({
        api_key: apiKey,
        to: phone.replace('+', ''),
        from: senderId,
        sms: `Your PrintFlow verification code is ${code}. It expires in 10 minutes.`,
        type: 'plain',
        channel,
      }),
    });
  } catch {
    const error = new Error('SMS provider request failed');
    error.code = 'SMS_DELIVERY_FAILED';
    throw error;
  }

  let payload;
  try {
    payload = await response.json();
  } catch {
    payload = null;
  }

  if (!response.ok || payload?.code !== 'ok') {
    const error = new Error('SMS provider rejected the message');
    error.code = 'SMS_DELIVERY_FAILED';
    throw error;
  }
}

module.exports = { sendOtp };
