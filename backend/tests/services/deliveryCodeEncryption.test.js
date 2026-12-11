process.env.DELIVERY_CODE_ENCRYPTION_KEY = Buffer.alloc(32, 7).toString(
  'base64',
);

const test = require('node:test');
const assert = require('node:assert/strict');
const {
  decryptDeliveryCode,
  encryptDeliveryCode,
} = require('../../src/services/deliveryCodeEncryption');

test('encrypts and decrypts delivery codes', () => {
  const encrypted = encryptDeliveryCode('012345');

  assert.notEqual(encrypted, '012345');
  assert.equal(decryptDeliveryCode(encrypted), '012345');
});

test('rejects tampered delivery-code ciphertext', () => {
  const [iv, tag, ciphertext] = encryptDeliveryCode('012345').split('.');
  const tagBytes = Buffer.from(tag, 'base64url');
  tagBytes[0] ^= 1;

  assert.throws(() =>
    decryptDeliveryCode(
      [iv, tagBytes.toString('base64url'), ciphertext].join('.'),
    ),
  );
});
