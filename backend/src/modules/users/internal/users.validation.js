const { isOtp, normalizeNigerianPhone } = require('../../../shared/validation');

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

module.exports = {
  validatePendingPhoneVerification,
  validateProfileUpdate,
};
