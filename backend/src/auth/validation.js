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

function validateRegistration(body) {
  const fullName =
    typeof body?.fullName === 'string' ? body.fullName.trim() : '';
  const email = normalizeEmail(body?.email);
  const phone = normalizeNigerianPhone(body?.phone);
  const matricNumber = normalizeMatricNumber(body?.matricNumber);
  const passwordError = validatePassword(body?.password);

  if (fullName.length < 2 || fullName.length > 120) {
    return { error: 'Full name must be between 2 and 120 characters.' };
  }
  if (!email) return { error: 'Enter a valid email address.' };
  if (!phone) return { error: 'Enter an 11-digit Nigerian phone number.' };
  if (!matricNumber) {
    return { error: 'Matric number must match the format ABC/2023/110.' };
  }
  if (passwordError) return { error: passwordError };
  return {
    value: { fullName, email, phone, matricNumber, password: body.password },
  };
}

function validateLogin(body) {
  const email = normalizeEmail(body?.email);
  const passwordError = validatePassword(body?.password);

  if (!email) return { error: 'Enter a valid email address.' };
  if (passwordError) return { error: passwordError };
  return { value: { email, password: body.password } };
}

function isOtp(value) {
  return typeof value === 'string' && OTP_PATTERN.test(value);
}

function validatePhoneVerification(body) {
  const phone = normalizeNigerianPhone(body?.phone);
  const code = body?.code;
  if (!phone) return { error: 'Enter an 11-digit Nigerian phone number.' };
  if (!isOtp(code)) return { error: 'Enter the 6-digit verification code.' };
  return { value: { phone, code } };
}

function validatePhoneResend(body) {
  const phone = normalizeNigerianPhone(body?.phone);
  if (!phone) return { error: 'Enter an 11-digit Nigerian phone number.' };
  return { value: { phone } };
}

function validatePendingPhoneVerification(body) {
  if (!isOtp(body?.code)) {
    return { error: 'Enter the 6-digit verification code.' };
  }
  return { value: { code: body.code } };
}

function validateProfileUpdate(body) {
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    return { error: 'Provide profile fields to update.' };
  }
  const allowedFields = new Set(['fullName', 'phone']);
  if (Object.keys(body).some((key) => !allowedFields.has(key))) {
    return { error: 'Only fullName and phone can be updated.' };
  }

  const value = {};
  if (Object.hasOwn(body, 'fullName')) {
    const fullName =
      typeof body.fullName === 'string' ? body.fullName.trim() : '';
    if (fullName.length < 2 || fullName.length > 120) {
      return { error: 'Full name must be between 2 and 120 characters.' };
    }
    value.fullName = fullName;
  }
  if (Object.hasOwn(body, 'phone')) {
    const phone = normalizeNigerianPhone(body.phone);
    if (!phone) return { error: 'Enter an 11-digit Nigerian phone number.' };
    value.phone = phone;
  }
  if (!Object.keys(value).length) {
    return { error: 'Provide at least one profile field to update.' };
  }
  return { value };
}

function validateForgotPassword(body) {
  const email = normalizeEmail(body?.email);
  if (!email) return { error: 'Enter a valid email address.' };
  return { value: { email } };
}

function validatePasswordReset(body) {
  const email = normalizeEmail(body?.email);
  const passwordError = validatePassword(body?.newPassword);
  if (!email) return { error: 'Enter a valid email address.' };
  if (!isOtp(body?.code)) return { error: 'Enter the 6-digit reset code.' };
  if (passwordError) return { error: passwordError };
  return { value: { email, code: body.code, newPassword: body.newPassword } };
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
  validateForgotPassword,
  validateLogin,
  validatePassword,
  validatePasswordReset,
  validatePendingPhoneVerification,
  validatePhoneResend,
  validatePhoneVerification,
  validateProfileUpdate,
  validateRegistration,
};
