const crypto = require('node:crypto');
const { pool } = require('../../../database/pool');
const { getStaffMfaEncryptionKey } = require('../../../config');
const staffMfaRepository = require('./staffMfa.repository');

const BASE32_ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
const TOTP_PERIOD_SECONDS = 30;
const TOTP_WINDOW_STEPS = 1;
const TOTP_DIGITS = 6;

function encodeBase32(buffer) {
  let bits = 0;
  let value = 0;
  let output = '';

  for (const byte of buffer) {
    value = (value << 8) | byte;
    bits += 8;
    while (bits >= 5) {
      output += BASE32_ALPHABET[(value >>> (bits - 5)) & 31];
      bits -= 5;
    }
  }
  if (bits > 0) output += BASE32_ALPHABET[(value << (5 - bits)) & 31];
  return output;
}

function decodeBase32(value) {
  let bits = 0;
  let buffer = 0;
  const output = [];

  for (const character of value.replace(/=+$/, '').toUpperCase()) {
    const digit = BASE32_ALPHABET.indexOf(character);
    if (digit < 0) throw new Error('Invalid base32 staff MFA secret');
    buffer = (buffer << 5) | digit;
    bits += 5;
    if (bits >= 8) {
      output.push((buffer >>> (bits - 8)) & 255);
      bits -= 8;
    }
  }
  return Buffer.from(output);
}

function createSecret() {
  return encodeBase32(crypto.randomBytes(20));
}

function createProvisioningUri(email, secret) {
  const issuer = 'PrintFlow';
  const label = encodeURIComponent(`${issuer}:${email}`);
  const query = new URLSearchParams({
    secret,
    issuer,
    algorithm: 'SHA1',
    digits: String(TOTP_DIGITS),
    period: String(TOTP_PERIOD_SECONDS),
  });
  return `otpauth://totp/${label}?${query.toString()}`;
}

function encryptSecret(secret) {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv(
    'aes-256-gcm',
    getStaffMfaEncryptionKey(),
    iv,
  );
  const encrypted = Buffer.concat([
    cipher.update(secret, 'utf8'),
    cipher.final(),
  ]);
  return [
    iv.toString('base64url'),
    cipher.getAuthTag().toString('base64url'),
    encrypted.toString('base64url'),
  ].join('.');
}

function decryptSecret(ciphertext) {
  const [encodedIv, encodedTag, encodedData] = ciphertext.split('.');
  if (!encodedIv || !encodedTag || !encodedData) {
    throw new Error('Invalid encrypted staff MFA secret');
  }

  const decipher = crypto.createDecipheriv(
    'aes-256-gcm',
    getStaffMfaEncryptionKey(),
    Buffer.from(encodedIv, 'base64url'),
  );
  decipher.setAuthTag(Buffer.from(encodedTag, 'base64url'));
  return Buffer.concat([
    decipher.update(Buffer.from(encodedData, 'base64url')),
    decipher.final(),
  ]).toString('utf8');
}

function createTotpCode(secret, step) {
  const counter = Buffer.alloc(8);
  counter.writeBigUInt64BE(BigInt(step));
  const digest = crypto
    .createHmac('sha1', decodeBase32(secret))
    .update(counter)
    .digest();
  const offset = digest[digest.length - 1] & 0x0f;
  const binary =
    ((digest[offset] & 0x7f) << 24) |
    ((digest[offset + 1] & 0xff) << 16) |
    ((digest[offset + 2] & 0xff) << 8) |
    (digest[offset + 3] & 0xff);
  return String(binary % (10 ** TOTP_DIGITS)).padStart(TOTP_DIGITS, '0');
}

function matchingStep(secret, code, now = Date.now(), lastUsedStep = null) {
  if (typeof code !== 'string' || !/^\d{6}$/.test(code)) return null;

  const currentStep = Math.floor(now / 1000 / TOTP_PERIOD_SECONDS);
  for (
    let step = currentStep - TOTP_WINDOW_STEPS;
    step <= currentStep + TOTP_WINDOW_STEPS;
    step++
  ) {
    if (lastUsedStep !== null && step <= Number(lastUsedStep)) continue;
    const expected = createTotpCode(secret, step);
    if (crypto.timingSafeEqual(Buffer.from(expected), Buffer.from(code))) {
      return step;
    }
  }
  return null;
}

/**
 * Verifies a staff TOTP code inside a transaction and enforces attempt lockouts.
 */
async function verifyCode(userId, code) {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const factor = await staffMfaRepository.findFactorForUpdate(client, userId);
    if (!factor) {
      await client.query('COMMIT');
      return { kind: 'not_configured' };
    }
    if (factor.locked_until && new Date(factor.locked_until) > new Date()) {
      await client.query('COMMIT');
      return { kind: 'locked' };
    }

    const secret = decryptSecret(factor.secret_ciphertext);
    const step = matchingStep(
      secret,
      code,
      Date.now(),
      factor.last_used_step,
    );
    if (step === null) {
      await staffMfaRepository.incrementFailures(client, userId);
      await client.query('COMMIT');
      return { kind: 'invalid' };
    }

    await staffMfaRepository.recordSuccessfulUse(client, userId, step);
    await client.query('COMMIT');
    return { kind: 'verified' };
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }
}

/**
 * Creates or replaces a staff user's encrypted TOTP enrollment inside an active transaction.
 */
async function enrollFactorInTransaction(
  client,
  { userId, email, replaceExisting = false },
) {
  const secret = createSecret();
  const encryptedSecret = encryptSecret(secret);
  if (replaceExisting) {
    await staffMfaRepository.deleteFactorsForUser(client, userId);
  }
  await staffMfaRepository.createFactor(client, userId, encryptedSecret);
  return {
    provisioningUri: createProvisioningUri(email, secret),
  };
}

module.exports = {
  createProvisioningUri,
  createSecret,
  createTotpCode,
  decryptSecret,
  encryptSecret,
  enrollFactorInTransaction,
  matchingStep,
  verifyCode,
};
