const crypto = require('node:crypto');

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const TOKEN_PATTERN = /^[A-Za-z0-9_-]{43}$/;
const BCRYPT_MAX_BYTES = 72;

function normalizeEmail(value) {
  if (typeof value !== 'string') return null;

  const email = value.trim().toLowerCase();
  if (email.length > 254 || !EMAIL_PATTERN.test(email)) return null;

  return email;
}

function validatePassword(value) {
  if (typeof value !== 'string') return 'Password is required.';
  if (value.length < 8) return 'Password must be at least 8 characters.';
  if (Buffer.byteLength(value, 'utf8') > BCRYPT_MAX_BYTES) {
    return 'Password must be no more than 72 bytes.';
  }

  return null;
}

function validateRegistration(body) {
  const fullName =
    typeof body?.fullName === 'string' ? body.fullName.trim() : '';
  const email = normalizeEmail(body?.email);
  const passwordError = validatePassword(body?.password);

  if (fullName.length < 2 || fullName.length > 120) {
    return { error: 'Full name must be between 2 and 120 characters.' };
  }
  if (!email) return { error: 'Enter a valid email address.' };
  if (passwordError) return { error: passwordError };

  return { value: { fullName, email, password: body.password } };
}

function validateLogin(body) {
  const email = normalizeEmail(body?.email);
  const passwordError = validatePassword(body?.password);

  if (!email) return { error: 'Enter a valid email address.' };
  if (passwordError) return { error: passwordError };

  return { value: { email, password: body.password } };
}

function isVerificationToken(value) {
  return typeof value === 'string' && TOKEN_PATTERN.test(value);
}

function hashToken(value) {
  return crypto.createHash('sha256').update(value).digest('hex');
}

module.exports = {
  hashToken,
  isVerificationToken,
  normalizeEmail,
  validateLogin,
  validatePassword,
  validateRegistration,
};
