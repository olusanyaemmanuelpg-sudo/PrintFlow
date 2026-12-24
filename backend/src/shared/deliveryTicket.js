const crypto = require('node:crypto');
const { getJwtAccessSecret } = require('../config');

const TOKEN_LIFETIME_SECONDS = 15 * 60;
const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

function sign(payload) {
  return crypto
    .createHmac('sha256', getJwtAccessSecret())
    .update(payload)
    .digest('base64url');
}

function createDeliveryTicketToken(orderId, jobId, now = Date.now()) {
  const nowSeconds = Math.floor(now / 1000);
  const expiresAt =
    (Math.floor(nowSeconds / TOKEN_LIFETIME_SECONDS) + 1) *
    TOKEN_LIFETIME_SECONDS;
  const payload = Buffer.from(
    JSON.stringify({
      purpose: 'delivery_handoff',
      order_id: orderId,
      job_id: jobId,
      expires_at: expiresAt,
    }),
  ).toString('base64url');
  return {
    token: `${payload}.${sign(payload)}`,
    expiresAt: new Date(expiresAt * 1000).toISOString(),
  };
}

function verifyDeliveryTicketToken(token, jobId, now = Date.now()) {
  if (
    typeof token !== 'string' ||
    token.length > 2048 ||
    !/^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/.test(token)
  ) {
    return null;
  }

  const [encodedPayload, suppliedSignature] = token.split('.');
  const expectedSignature = Buffer.from(sign(encodedPayload));
  const actualSignature = Buffer.from(suppliedSignature);
  if (
    expectedSignature.length !== actualSignature.length ||
    !crypto.timingSafeEqual(expectedSignature, actualSignature)
  ) {
    return null;
  }

  let payload;
  try {
    payload = JSON.parse(
      Buffer.from(encodedPayload, 'base64url').toString('utf8'),
    );
  } catch {
    return null;
  }
  const nowSeconds = Math.floor(now / 1000);
  if (
    payload?.purpose !== 'delivery_handoff' ||
    payload.job_id !== jobId ||
    !UUID_PATTERN.test(payload.order_id || '') ||
    !Number.isInteger(payload.expires_at) ||
    payload.expires_at <= nowSeconds ||
    payload.expires_at > nowSeconds + TOKEN_LIFETIME_SECONDS
  ) {
    return null;
  }
  return { orderId: payload.order_id, expiresAt: payload.expires_at };
}

module.exports = {
  createDeliveryTicketToken,
  verifyDeliveryTicketToken,
};
