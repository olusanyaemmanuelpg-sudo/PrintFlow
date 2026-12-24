const DEFAULT_BASE_URL = 'https://cpaas.messagecentral.com';
const REQUEST_TIMEOUT_MS = 10_000;
const DEFAULT_OTP_TIMEOUT_SECONDS = 600;
const { config } = require('../../../config');

class MessageCentralError extends Error {
  constructor(code) {
    super(code);
    this.name = 'MessageCentralError';
    this.code = code;
  }
}

function responseCode(payload) {
  return String(payload?.responseCode ?? payload?.data?.responseCode ?? '');
}

function createMessageCentralService({
  credentials,
  fetchImpl = global.fetch,
  baseUrl = DEFAULT_BASE_URL,
}) {
  async function fetchJson(url, options, failureCode) {
    let response;
    try {
      response = await fetchImpl(url, {
        ...options,
        signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
      });
    } catch {
      throw new MessageCentralError('MESSAGE_CENTRAL_UNAVAILABLE');
    }

    let payload;
    try {
      payload = await response.json();
    } catch {
      throw new MessageCentralError(failureCode);
    }
    if (!response.ok && responseCode(payload) === '') {
      throw new MessageCentralError(failureCode);
    }
    return payload;
  }

  function getAuthToken() {
    const authToken = credentials?.authToken;
    if (!authToken) {
      throw new MessageCentralError('MESSAGE_CENTRAL_NOT_CONFIGURED');
    }
    return authToken;
  }

  function localNigerianNumber(phone) {
    if (typeof phone !== 'string' || !phone.startsWith('+234')) {
      throw new MessageCentralError('INVALID_PHONE_NUMBER');
    }
    return phone.slice(4);
  }

  async function sendOtp(phone) {
    const url = new URL('/verification/v3/send', baseUrl);
    url.search = new URLSearchParams({
      countryCode: '234',
      flowType: 'SMS',
      mobileNumber: localNigerianNumber(phone),
      otpLength: '6',
    });
    const payload = await fetchJson(
      url,
      {
        method: 'POST',
        headers: {
          Accept: 'application/json',
          authToken: getAuthToken(),
        },
      },
      'MESSAGE_CENTRAL_DELIVERY_FAILED',
    );
    const codeFromProvider = responseCode(payload);
    const verificationId =
      payload?.data?.verificationId ??
      payload?.data?.verficationId ??
      payload?.verificationId;
    if (codeFromProvider === '800') {
      throw new MessageCentralError('OTP_RATE_LIMITED');
    }
    if (codeFromProvider !== '200' || verificationId == null) {
      throw new MessageCentralError('MESSAGE_CENTRAL_DELIVERY_FAILED');
    }

    const providerTimeout = Number(payload?.data?.timeout);
    const timeoutSeconds =
      Number.isInteger(providerTimeout) && providerTimeout > 0
        ? Math.min(providerTimeout, DEFAULT_OTP_TIMEOUT_SECONDS)
        : DEFAULT_OTP_TIMEOUT_SECONDS;
    return { verificationId: String(verificationId), timeoutSeconds };
  }

  async function validateOtp(verificationId, code) {
    const url = new URL('/verification/v3/validateOtp', baseUrl);
    url.search = new URLSearchParams({
      verificationId: String(verificationId),
      code,
    });
    const payload = await fetchJson(
      url,
      {
        method: 'GET',
        headers: {
          Accept: 'application/json',
          authToken: getAuthToken(),
        },
      },
      'MESSAGE_CENTRAL_VERIFY_FAILED',
    );
    const codeFromProvider = responseCode(payload);
    const status = payload?.data?.verificationStatus;

    if (
      (codeFromProvider === '200' && status === 'VERIFICATION_COMPLETED') ||
      codeFromProvider === '703'
    ) {
      return true;
    }
    if (codeFromProvider === '702') {
      throw new MessageCentralError('INVALID_OTP');
    }
    if (['505', '705'].includes(codeFromProvider)) {
      throw new MessageCentralError('OTP_EXPIRED');
    }
    if (codeFromProvider === '800') {
      throw new MessageCentralError('OTP_RATE_LIMITED');
    }
    throw new MessageCentralError('MESSAGE_CENTRAL_VERIFY_FAILED');
  }

  return { sendOtp, validateOtp };
}

const messageCentralService = createMessageCentralService({
  credentials: config.messageCentral,
  baseUrl: config.messageCentral.baseUrl || DEFAULT_BASE_URL,
});

module.exports = {
  createMessageCentralService,
  messageCentralService,
};
