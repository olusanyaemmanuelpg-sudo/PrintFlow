const {
  hashToken,
  isOtp,
  normalizeEmail,
  normalizeMatricNumber,
  normalizeNigerianPhone,
  validatePassword,
} = require('../shared/validation');
const {
  validatePendingPhoneVerification,
  validateProfileUpdate,
} = require('../modules/users');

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
