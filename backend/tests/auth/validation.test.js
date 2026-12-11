process.env.OTP_HASH_SECRET ||= 'test-only-otp-hash-secret-with-32-bytes';

const test = require('node:test');
const assert = require('node:assert/strict');
const {
  hashOtp,
  hashToken,
  isOtp,
  normalizeEmail,
  normalizeNigerianPhone,
  validateForgotPassword,
  validateLogin,
  validatePassword,
  validatePasswordReset,
  validatePhoneOtp,
  validateProfileUpdate,
  validateRegistration,
} = require('../../src/auth/validation');

test('normalizes valid email and Nigerian phone values', () => {
  assert.equal(normalizeEmail('  Student@Example.edu  '), 'student@example.edu');
  assert.equal(normalizeEmail('not-an-email'), null);
  assert.equal(normalizeNigerianPhone('08031234567'), '+2348031234567');
  assert.equal(normalizeNigerianPhone('+234 803 123 4567'), '+2348031234567');
  assert.equal(normalizeNigerianPhone('+14155552671'), null);
});

test('registration requires a valid name, email, phone, and password', () => {
  assert.deepEqual(validateRegistration({
    fullName: ' Ada Student ',
    email: 'ADA@example.edu',
    phone: '08031234567',
    password: 'a-secure-password',
  }), {
    value: {
      fullName: 'Ada Student',
      email: 'ada@example.edu',
      phone: '+2348031234567',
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
    password: 'a-secure-password',
  }).error);
  assert.ok(validatePassword('x'.repeat(73)));
});

test('profile updates accept only name and Nigerian phone fields', () => {
  assert.deepEqual(validateProfileUpdate({
    fullName: ' Ada Student ',
    phone: '08031234567',
  }), {
    value: { fullName: 'Ada Student', phone: '+2348031234567' },
  });
  assert.ok(validateProfileUpdate({ role: 'admin' }).error);
  assert.ok(validateProfileUpdate({}).error);
});

test('OTP and password reset payloads are validated', () => {
  assert.equal(isOtp('012345'), true);
  assert.equal(isOtp('12345'), false);
  assert.deepEqual(validatePhoneOtp({
    phone: '08031234567',
    code: '012345',
  }), {
    value: { phone: '+2348031234567', code: '012345' },
  });
  assert.ok(validateForgotPassword({ email: 'bad' }).error);
  assert.deepEqual(validateForgotPassword({ email: ' ADA@example.edu ' }), {
    value: { email: 'ada@example.edu' },
  });
  assert.ok(validatePasswordReset({
    email: 'ada@example.edu',
    code: 'bad',
    newPassword: 'new-password',
  }).error);
  assert.deepEqual(validatePasswordReset({
    email: 'ada@example.edu',
    code: '012345',
    newPassword: 'new-password',
  }), {
    value: {
      email: 'ada@example.edu',
      code: '012345',
      newPassword: 'new-password',
    },
  });
});

test('OTP and token hashes are deterministic digests', () => {
  assert.equal(hashToken('token'), hashToken('token'));
  assert.notEqual(hashToken('token'), hashToken('different'));
  assert.equal(hashToken('token').length, 64);
  assert.equal(hashOtp('123456'), hashOtp('123456'));
  assert.notEqual(hashOtp('123456'), hashOtp('654321'));
  assert.notEqual(hashOtp('123456'), '123456');
});
