const crypto = require('node:crypto');
const { getDeliveryCodeEncryptionKey } = require('../config');

function encryptDeliveryCode(code) {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv(
    'aes-256-gcm',
    getDeliveryCodeEncryptionKey(),
    iv,
  );
  const ciphertext = Buffer.concat([
    cipher.update(code, 'utf8'),
    cipher.final(),
  ]);
  return [
    iv.toString('base64url'),
    cipher.getAuthTag().toString('base64url'),
    ciphertext.toString('base64url'),
  ].join('.');
}

function decryptDeliveryCode(value) {
  const [encodedIv, encodedTag, encodedCiphertext, ...extra] = value.split('.');
  const iv = Buffer.from(encodedIv || '', 'base64url');
  const tag = Buffer.from(encodedTag || '', 'base64url');
  const ciphertext = Buffer.from(encodedCiphertext || '', 'base64url');
  if (extra.length || iv.length !== 12 || tag.length !== 16) {
    throw new Error('Stored delivery code is invalid');
  }

  const decipher = crypto.createDecipheriv(
    'aes-256-gcm',
    getDeliveryCodeEncryptionKey(),
    iv,
  );
  decipher.setAuthTag(tag);
  const code = Buffer.concat([
    decipher.update(ciphertext),
    decipher.final(),
  ]).toString('utf8');
  if (!/^\d{6}$/.test(code)) {
    throw new Error('Stored delivery code is invalid');
  }
  return code;
}

module.exports = { decryptDeliveryCode, encryptDeliveryCode };
