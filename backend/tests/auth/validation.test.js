const test = require('node:test');
const assert = require('node:assert/strict');
const {
  hashToken,
  normalizeEmail,
  normalizeMatricNumber,
  normalizeNigerianPhone,
  validatePassword,
} = require('../../src/shared/validation');
const {
  validateForgotPassword,
  validateLogin,
  validatePasswordReset,
  validatePhoneResend,
  validatePhoneVerification,
  validateRegistration,
} = require('../../src/modules/auth');
const {
  validatePendingPhoneVerification,
  validateProfileUpdate,
} = require('../../src/modules/users');

test('validates email, Nigerian phone, and matric number formats', () => {
  assert.equal(normalizeEmail('  Student@Example.edu  '), 'student@example.edu');
  assert.equal(normalizeEmail('not-an-email'), null);
  assert.equal(normalizeNigerianPhone('08031234567'), '+2348031234567');
  assert.equal(normalizeNigerianPhone('+2348031234567'), null);
  assert.equal(normalizeNigerianPhone('080 312 34567'), null);
  assert.equal(normalizeNigerianPhone('0803123456'), null);
  assert.equal(normalizeMatricNumber('MAC/2023/110'), 'MAC/2023/110');
  assert.equal(normalizeMatricNumber('mac/2023/110'), null);
  assert.equal(normalizeMatricNumber('MAC/23/110'), null);
  assert.equal(normalizeMatricNumber('MAC-2023-110'), null);
});

test('registration validates identity and password without client-side phone proof', () => {
  assert.deepEqual(validateRegistration({
    fullName: ' Ada Student ',
    email: 'ADA@example.edu',
    phone: '08031234567',
    matricNumber: 'MAC/2023/110',
    password: 'a-secure-password',
  }), {
    value: {
      fullName: 'Ada Student',
      email: 'ada@example.edu',
      phone: '+2348031234567',
      matricNumber: 'MAC/2023/110',
      password: 'a-secure-password',
    },
  });

  assert.ok(validateRegistration({
    fullName: 'A',
    email: 'ada@example.edu',
    phone: '08031234567',
    password: 'a-secure-password',
  }).error);
  assert.ok(validateRegistration({
    fullName: 'Ada Student',
    email: 'ada@example.edu',
    phone: 'not-a-phone',
    matricNumber: 'MAC/2023/110',
    password: 'a-secure-password',
  }).error);
  assert.ok(validateRegistration({
    fullName: 'Ada Student',
    email: 'ada@example.edu',
    phone: '08031234567',
    matricNumber: 'mac/2023/110',
    password: 'a-secure-password',
  }).error);
  assert.ok(validatePassword('x'.repeat(73)));
});

test('profile updates accept only name and a valid phone number', () => {
  assert.deepEqual(validateProfileUpdate({
    fullName: ' Ada Student ',
    phone: '08031234567',
  }), {
    value: {
      fullName: 'Ada Student',
      phone: '+2348031234567',
    },
  });
  assert.deepEqual(validateProfileUpdate({ phone: '08031234567' }), {
    value: { phone: '+2348031234567' },
  });
  assert.ok(validateProfileUpdate({ role: 'admin' }).error);
  assert.ok(validateProfileUpdate({}).error);
  assert.ok(validateProfileUpdate({ phone: '+2348031234567' }).error);
});

test('phone verification requires a six-digit OTP and valid Nigerian number', () => {
  assert.deepEqual(validatePhoneVerification({
    phone: '08031234567',
    code: '123456',
  }), {
    value: {
      phone: '+2348031234567',
      code: '123456',
    },
  });
  assert.ok(validatePhoneVerification({ phone: '08031234567', code: '12' }).error);
  assert.deepEqual(validatePhoneResend({ phone: '08031234567' }), {
    value: { phone: '+2348031234567' },
  });
  assert.ok(validatePhoneResend({ phone: 'not-a-phone' }).error);
  assert.deepEqual(validatePendingPhoneVerification({ code: '654321' }), {
    value: { code: '654321' },
  });
  assert.ok(validatePendingPhoneVerification({ code: '12345a' }).error);
});

test('password reset and forgot-password payloads validate expected fields', () => {
  assert.deepEqual(validateForgotPassword({ email: ' ADA@example.edu ' }), {
    value: { email: 'ada@example.edu' },
  });
  assert.ok(validateForgotPassword({ email: 'not-an-email' }).error);
  assert.deepEqual(validatePasswordReset({
    email: 'ADA@example.edu',
    code: '123456',
    newPassword: 'new-password',
  }), {
    value: {
      email: 'ada@example.edu',
      code: '123456',
      newPassword: 'new-password',
    },
  });
  assert.ok(validatePasswordReset({
    email: 'ada@example.edu',
    code: '12345',
    newPassword: 'new-password',
  }).error);
});

test('token hashes are deterministic digests', () => {
  assert.equal(hashToken('token'), hashToken('token'));
  assert.notEqual(hashToken('token'), hashToken('different'));
  assert.equal(hashToken('token').length, 64);
});
