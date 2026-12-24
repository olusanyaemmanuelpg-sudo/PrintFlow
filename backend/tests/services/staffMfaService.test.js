process.env.STAFF_MFA_ENCRYPTION_KEY ||= Buffer.alloc(32, 9).toString(
  'base64',
);

const test = require('node:test');
const assert = require('node:assert/strict');
const { pool } = require('../../src/database/pool');
const authModule = require('../../src/modules/auth');

const RFC_TOTP_SECRET = 'GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ';

test('generates RFC-compatible TOTP codes and rejects replayed time steps', () => {
  assert.equal(authModule.createTotpCode(RFC_TOTP_SECRET, 1), '287082');

  const now = 1_700_000_000_000;
  const currentStep = Math.floor(now / 1000 / 30);
  const currentCode = authModule.createTotpCode(
    RFC_TOTP_SECRET,
    currentStep,
  );
  assert.equal(
    authModule.matchingMfaStep(RFC_TOTP_SECRET, currentCode, now),
    currentStep,
  );
  assert.equal(
    authModule.matchingMfaStep(
      RFC_TOTP_SECRET,
      currentCode,
      now,
      currentStep,
    ),
    null,
  );
});

test('encrypts MFA secrets at rest and decrypts them for verification', () => {
  const secret = authModule.createMfaSecret();
  const encrypted = authModule.encryptMfaSecret(secret);

  assert.notEqual(encrypted, secret);
  assert.equal(authModule.decryptMfaSecret(encrypted), secret);
});

test('records valid TOTP use and counts invalid codes transactionally', async (t) => {
  const now = Date.now();
  const step = Math.floor(now / 1000 / 30);
  const secret = authModule.createMfaSecret();
  const factor = {
    secret_ciphertext: authModule.encryptMfaSecret(secret),
    last_used_step: null,
    failed_attempts: 0,
    locked_until: null,
  };
  let findCount = 0;
  let failureIncrementCount = 0;
  let successRecordCount = 0;

  const client = {
    queries: [],
    async query(sql) {
      this.queries.push(sql);
      if (sql.includes('FROM staff_mfa_factors')) {
        findCount += 1;
        return { rows: [factor] };
      }
      if (sql.includes('SET failed_attempts =')) {
        failureIncrementCount += 1;
      }
      if (sql.includes('SET last_used_step =')) {
        successRecordCount += 1;
      }
      return { rows: [] };
    },
    release() {},
  };

  t.mock.method(pool, 'connect', async () => client);

  const validCode = authModule.createTotpCode(secret, step);
  assert.deepEqual(await authModule.verifyMfaCode('staff-1', validCode), {
    kind: 'verified',
  });
  assert.equal(successRecordCount, 1);
  assert.equal(failureIncrementCount, 0);
  assert.equal(client.queries[0], 'BEGIN');
  assert.equal(client.queries.at(-1), 'COMMIT');

  client.queries.length = 0;
  factor.last_used_step = null;
  const invalidCode = ['000000', '000001', '000002'].find((code) => (
    authModule.matchingMfaStep(secret, code, now) === null
  ));
  assert.ok(invalidCode);
  assert.deepEqual(await authModule.verifyMfaCode('staff-1', invalidCode), {
    kind: 'invalid',
  });
  assert.equal(findCount, 2);
  assert.equal(failureIncrementCount, 1);
  assert.equal(client.queries[0], 'BEGIN');
  assert.equal(client.queries.at(-1), 'COMMIT');

  client.queries.length = 0;
  factor.locked_until = new Date(Date.now() + 60_000);
  assert.deepEqual(await authModule.verifyMfaCode('staff-1', validCode), {
    kind: 'locked',
  });
  assert.equal(failureIncrementCount, 1);
  assert.equal(client.queries[0], 'BEGIN');
  assert.equal(client.queries.at(-1), 'COMMIT');
});
