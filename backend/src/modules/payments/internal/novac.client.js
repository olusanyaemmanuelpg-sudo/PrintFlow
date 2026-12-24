const { getNovacTestKeys } = require('../../../config');

const API_BASE_URL = 'https://api.novacpayment.com';
const CHECKOUT_HOSTS = new Set([
  'app.novacpayment.com',
  'www.app.novacpayment.com',
  'checkout.novacpayment.com',
]);

class NovacError extends Error {
  constructor(code, message, status = 502) {
    super(message);
    this.name = 'NovacError';
    this.code = code;
    this.status = status;
  }
}

function koboToMajorUnits(kobo) {
  const amountKobo = BigInt(kobo);
  if (amountKobo <= 0n || amountKobo > BigInt(Number.MAX_SAFE_INTEGER)) {
    throw new NovacError(
      'INVALID_PAYMENT_AMOUNT',
      'The order total cannot be represented as a valid Novac amount.',
      409,
    );
  }
  return Number(amountKobo) / 100;
}

function majorUnitsToKobo(amount) {
  const parsedAmount = Number(amount);
  if (!Number.isFinite(parsedAmount) || parsedAmount <= 0) return null;
  const amountKobo = Math.round(parsedAmount * 100);
  if (Math.abs(parsedAmount * 100 - amountKobo) > 0.000001) return null;
  return amountKobo;
}

async function request(path, { apiKey, method = 'GET', body }) {
  let response;
  try {
    response = await fetch(`${API_BASE_URL}${path}`, {
      method,
      headers: {
        Authorization: `Bearer ${apiKey}`,
        ...(body ? { 'Content-Type': 'application/json' } : {}),
      },
      ...(body ? { body: JSON.stringify(body) } : {}),
      signal: AbortSignal.timeout(10_000),
    });
  } catch {
    throw new NovacError(
      'NOVAC_UNAVAILABLE',
      'Novac could not be reached. Please try again.',
      502,
    );
  }

  let result;
  try {
    result = await response.json();
  } catch {
    throw new NovacError(
      'NOVAC_INVALID_RESPONSE',
      'Novac returned an invalid response.',
      502,
    );
  }
  if (!response.ok || result?.status !== true || !result.data) {
    throw new NovacError(
      'NOVAC_REQUEST_FAILED',
      'Novac could not complete the payment request.',
      502,
    );
  }
  return result.data;
}

async function createCheckout({
  amountKobo,
  currency,
  transactionReference,
  redirectUrl,
  customer,
  orderNumber,
  orderId,
}) {
  const { publicKey } = getNovacTestKeys();
  const data = await request('/api/v1/initiate', {
    apiKey: publicKey,
    method: 'POST',
    body: {
      transactionReference,
      amount: koboToMajorUnits(amountKobo),
      currency,
      metaData: JSON.stringify({ orderId }),
      redirectUrl,
      checkoutCustomerData: customer,
      checkoutCustomizationData: {
        paymentDescription: `PrintFlow order ${orderNumber}`,
        checkoutModalTitle: 'Pay for your PrintFlow order',
      },
    },
  });

  const amount = majorUnitsToKobo(data.amount);
  let checkoutUrl;
  try {
    checkoutUrl = new URL(data.paymentRedirectUrl);
  } catch {
    throw new NovacError(
      'NOVAC_INVALID_RESPONSE',
      'Novac returned an invalid checkout URL.',
      502,
    );
  }
  if (
    data.transactionReference !== transactionReference ||
    amount !== Number(amountKobo) ||
    checkoutUrl.protocol !== 'https:' ||
    !CHECKOUT_HOSTS.has(checkoutUrl.hostname)
  ) {
    throw new NovacError(
      'NOVAC_INVALID_RESPONSE',
      'Novac returned checkout details that do not match this order.',
      502,
    );
  }

  return {
    transactionReference: data.transactionReference,
    checkoutUrl: checkoutUrl.toString(),
  };
}

async function verifyTransaction(transactionReference) {
  const { secretKey } = getNovacTestKeys();
  const data = await request(
    `/api/v1/checkout/${encodeURIComponent(transactionReference)}/verify`,
    { apiKey: secretKey },
  );
  return data;
}

module.exports = {
  NovacError,
  createCheckout,
  koboToMajorUnits,
  majorUnitsToKobo,
  verifyTransaction,
};
