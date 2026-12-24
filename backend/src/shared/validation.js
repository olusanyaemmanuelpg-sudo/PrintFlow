const crypto = require('node:crypto');
const { parsePhoneNumberFromString } = require('libphonenumber-js/min');

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const OTP_PATTERN = /^\d{6}$/;
const BCRYPT_MAX_BYTES = 72;

function normalizeEmail(value) {
  if (typeof value !== 'string') return null;

  const email = value.trim().toLowerCase();
  if (email.length > 254 || !EMAIL_PATTERN.test(email)) return null;
  return email;
}

function normalizeNigerianPhone(value) {
  if (typeof value !== 'string' || !/^\d{11}$/.test(value)) return null;

  const phoneNumber = parsePhoneNumberFromString(value, 'NG');
  if (!phoneNumber || !phoneNumber.isValid() || phoneNumber.country !== 'NG') {
    return null;
  }
  return phoneNumber.number;
}

function normalizeMatricNumber(value) {
  return typeof value === 'string' && /^[A-Z]{3}\/[0-9]{4}\/[0-9]{3}$/.test(value)
    ? value
    : null;
}

function validatePassword(value) {
  if (typeof value !== 'string') return 'Password is required.';
  if (value.length < 8) return 'Password must be at least 8 characters.';
  if (Buffer.byteLength(value, 'utf8') > BCRYPT_MAX_BYTES) {
    return 'Password must be no more than 72 bytes.';
  }
  return null;
}

function isOtp(value) {
  return typeof value === 'string' && OTP_PATTERN.test(value);
}

function hashToken(value) {
  return crypto.createHash('sha256').update(value).digest('hex');
}

module.exports = {
  hashToken,
  isOtp,
  normalizeEmail,
  normalizeMatricNumber,
  normalizeNigerianPhone,
  validatePassword,
};
