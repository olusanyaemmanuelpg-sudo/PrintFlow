process.env.STAFF_MFA_ENCRYPTION_KEY ||= Buffer.alloc(32, 9).toString(
  'base64',
);

const test = require('node:test');
const assert = require('node:assert/strict');
const { pool } = require('../../src/database/pool');
const staffMfaModel = require('../../src/models/staffMfaModel');
const staffMfaService = require('../../src/services/staffMfaService');

const RFC_TOTP_SECRET = 'GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ';

test('generates RFC-compatible TOTP codes and rejects replayed time steps', () => {
  assert.equal(staffMfaService.createTotpCode(RFC_TOTP_SECRET, 1), '287082');

  const now = 1_700_000_000_000;
  const currentStep = Math.floor(now / 1000 / 30);
  const currentCode = staffMfaService.createTotpCode(
    RFC_TOTP_SECRET,
    currentStep,
  );
  assert.equal(
    staffMfaService.matchingStep(RFC_TOTP_SECRET, currentCode, now),
    currentStep,
  );
  assert.equal(
    staffMfaService.matchingStep(
      RFC_TOTP_SECRET,
      currentCode,
      now,
      currentStep,
    ),
    null,
  );
});

test('encrypts MFA secrets at rest and decrypts them for verification', () => {
  const secret = staffMfaService.createSecret();
  const encrypted = staffMfaService.encryptSecret(secret);

  assert.notEqual(encrypted, secret);
  assert.equal(staffMfaService.decryptSecret(encrypted), secret);
});

test('records valid TOTP use and counts invalid codes transactionally', async (t) => {
  const now = Date.now();
  const step = Math.floor(now / 1000 / 30);
  const secret = staffMfaService.createSecret();
  const factor = {
    secret_ciphertext: staffMfaService.encryptSecret(secret),
    last_used_step: null,
    failed_attempts: 0,
    locked_until: null,
  };
  const client = {
    queries: [],
    async query(sql) {
      this.queries.push(sql);
      return { rows: [] };
    },
    release() {},
  };

  t.mock.method(pool, 'connect', async () => client);
  const findFactor = t.mock.method(
    staffMfaModel,
    'findFactorForUpdate',
    async () => factor,
  );
  const incrementFailures = t.mock.method(
    staffMfaModel,
    'incrementFailures',
    async () => {},
  );
  const recordSuccessfulUse = t.mock.method(
    staffMfaModel,
    'recordSuccessfulUse',
    async () => {},
  );

  const validCode = staffMfaService.createTotpCode(secret, step);
  assert.deepEqual(await staffMfaService.verifyCode('staff-1', validCode), {
    kind: 'verified',
  });
  assert.equal(recordSuccessfulUse.mock.callCount(), 1);
  assert.equal(incrementFailures.mock.callCount(), 0);
  assert.deepEqual(client.queries, ['BEGIN', 'COMMIT']);

  client.queries.length = 0;
  factor.last_used_step = null;
  const invalidCode = ['000000', '000001', '000002'].find((code) => (
    staffMfaService.matchingStep(secret, code, now) === null
  ));
  assert.ok(invalidCode);
  assert.deepEqual(await staffMfaService.verifyCode('staff-1', invalidCode), {
    kind: 'invalid',
  });
  assert.equal(findFactor.mock.callCount(), 2);
  assert.equal(incrementFailures.mock.callCount(), 1);
  assert.deepEqual(client.queries, ['BEGIN', 'COMMIT']);

  client.queries.length = 0;
  factor.locked_until = new Date(Date.now() + 60_000);
  assert.deepEqual(await staffMfaService.verifyCode('staff-1', validCode), {
    kind: 'locked',
  });
  assert.equal(incrementFailures.mock.callCount(), 1);
  assert.deepEqual(client.queries, ['BEGIN', 'COMMIT']);
});
