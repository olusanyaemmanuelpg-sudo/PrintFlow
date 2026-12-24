const test = require('node:test');
const assert = require('node:assert/strict');
const { pool } = require('../../src/database/pool');
const withdrawalsModule = require('../../src/modules/withdrawals');

function createMockClient(queryHandler) {
  const queries = [];
  return {
    queries,
    released: false,
    async query(sql, params) {
      queries.push(sql);
      if (queryHandler) {
        const result = await queryHandler(sql, params);
        if (result !== undefined) return result;
      }
      return { rows: [] };
    },
    release() {
      this.released = true;
    },
  };
}

test('requestWithdrawal rejects amounts above available balance and rolls back', async (t) => {
  const client = createMockClient((sql) => {
    if (sql.includes('FROM withdrawal_requests')) return { rows: [] };
    if (sql.includes('SELECT balance_kobo::text AS balance_kobo')) {
      return { rows: [{ balance_kobo: '15000' }] };
    }
    return undefined;
  });
  t.mock.method(pool, 'connect', async () => client);

  const result = await withdrawalsModule.requestWithdrawal({
    accountType: 'rider',
    userId: 'rider-1',
    amountKobo: '20000',
    bankCode: '058',
    bankName: 'GTBank',
    accountNumber: '0123456789',
    accountName: 'Demo Rider',
    idempotencyKey: 'wd-key-1',
  });

  assert.equal(result.kind, 'insufficient_balance');
  assert.equal(result.balanceKobo, '15000');
  assert.deepEqual(client.queries.filter((q) => ['BEGIN', 'ROLLBACK', 'COMMIT'].includes(q)), ['BEGIN', 'ROLLBACK']);
  assert.equal(client.released, true);
});

test('requestWithdrawal creates a completed withdrawal and returns updated balance', async (t) => {
  let capturedRef = null;
  const client = createMockClient((sql, params) => {
    if (sql.includes('FROM withdrawal_requests')) return { rows: [] };
    if (sql.includes('SELECT balance_kobo::text AS balance_kobo')) {
      return { rows: [{ balance_kobo: '50000' }] };
    }
    if (sql.includes('INSERT INTO withdrawal_requests')) {
      capturedRef = params[8];
      return {
        rows: [{
          id: 'wd-1',
          account_type: params[0],
          user_id: params[1],
          shop_id: params[2],
          amount_kobo: params[3],
          bank_code: params[4],
          bank_name: params[5],
          account_number: params[6],
          account_name: params[7],
          reference: params[8],
          status: 'pending',
          provider: 'manual_payout',
        }],
      };
    }
    if (sql.includes('UPDATE shop_ledger_accounts')) {
      return { rows: [{ balance_kobo: '30000' }] };
    }
    return undefined;
  });
  t.mock.method(pool, 'connect', async () => client);

  const result = await withdrawalsModule.requestWithdrawal({
    accountType: 'shop',
    userId: 'owner-1',
    shopId: 'shop-1',
    amountKobo: '20000',
    bankCode: '044',
    bankName: 'Access Bank',
    accountNumber: '0123456789',
    accountName: 'Moremi Print Hub',
    idempotencyKey: 'wd-shop-1',
  });

  assert.equal(result.kind, 'created');
  assert.equal(result.balanceKobo, '30000');
  assert.match(capturedRef, /^PF-WD-[0-9A-F]{20}$/);
  assert.deepEqual(client.queries.filter((q) => ['BEGIN', 'ROLLBACK', 'COMMIT'].includes(q)), ['BEGIN', 'COMMIT']);
  assert.equal(client.released, true);
});

test('requestWithdrawal replays matching idempotent requests and flags conflicts', async (t) => {
  const existing = {
    id: 'wd-2',
    account_type: 'rider',
    user_id: 'rider-1',
    shop_id: null,
    amount_kobo: '10000',
    bank_code: '058',
    bank_name: 'GTBank',
    account_number: '0123456789',
    account_name: 'Demo Rider',
    reference: 'PF-WD-EXISTING',
    status: 'completed',
  };

  t.mock.method(pool, 'connect', async () =>
    createMockClient((sql) => {
      if (sql.includes('FROM withdrawal_requests')) return { rows: [existing] };
      if (sql.includes('SELECT balance_kobo::text AS balance_kobo')) {
        return { rows: [{ balance_kobo: '40000' }] };
      }
      return undefined;
    }),
  );

  const replayed = await withdrawalsModule.requestWithdrawal({
    accountType: 'rider',
    userId: 'rider-1',
    amountKobo: '10000',
    bankCode: '058',
    bankName: 'GTBank',
    accountNumber: '0123456789',
    accountName: 'Demo Rider',
    idempotencyKey: 'wd-replay',
  });
  assert.equal(replayed.kind, 'replayed');
  assert.equal(replayed.balanceKobo, '40000');
  assert.equal(replayed.withdrawal.reference, 'PF-WD-EXISTING');

  const conflict = await withdrawalsModule.requestWithdrawal({
    accountType: 'rider',
    userId: 'rider-1',
    amountKobo: '25000',
    bankCode: '058',
    bankName: 'GTBank',
    accountNumber: '0123456789',
    accountName: 'Demo Rider',
    idempotencyKey: 'wd-replay',
  });
  assert.equal(conflict.kind, 'idempotency_conflict');
});

test('decideWithdrawal enforces pending status and routes pay/reject decisions', async (t) => {
  t.mock.method(pool, 'connect', async () => createMockClient());
  const missing = await withdrawalsModule.decideWithdrawal({
    withdrawalId: 'wd-missing',
    staffUserId: 'staff-1',
    decision: 'pay',
  });
  assert.equal(missing.kind, 'not_found');

  t.mock.restoreAll();
  const alreadyClient = createMockClient((sql) => {
    if (sql.includes('FROM withdrawal_requests')) {
      return { rows: [{ id: 'wd-1', status: 'completed' }] };
    }
    return undefined;
  });
  t.mock.method(pool, 'connect', async () => alreadyClient);
  const repeated = await withdrawalsModule.decideWithdrawal({
    withdrawalId: 'wd-1',
    staffUserId: 'staff-1',
    decision: 'pay',
  });
  assert.equal(repeated.kind, 'already_processed');
  assert.deepEqual(alreadyClient.queries.filter((q) => ['BEGIN', 'ROLLBACK', 'COMMIT'].includes(q)), ['BEGIN', 'ROLLBACK']);

  t.mock.restoreAll();
  const payClient = createMockClient((sql, params) => {
    if (sql.includes('FROM withdrawal_requests')) {
      return {
        rows: [{
          id: 'wd-2',
          status: 'pending',
          account_type: 'shop',
          shop_id: 'shop-1',
          amount_kobo: '25000',
          reference: 'PF-WD-2',
        }],
      };
    }
    if (sql.includes('UPDATE withdrawal_requests')) {
      return {
        rows: [{
          id: params[0],
          status: 'completed',
          settlement_reference: params[2],
        }],
      };
    }
    return undefined;
  });
  t.mock.method(pool, 'connect', async () => payClient);
  const paid = await withdrawalsModule.decideWithdrawal({
    withdrawalId: 'wd-2',
    staffUserId: 'staff-1',
    decision: 'pay',
    settlementReference: 'NIP-12345',
  });
  assert.equal(paid.kind, 'updated');
  assert.equal(paid.withdrawal.status, 'completed');
  assert.equal(paid.withdrawal.settlement_reference, 'NIP-12345');
  assert.deepEqual(payClient.queries.filter((q) => ['BEGIN', 'ROLLBACK', 'COMMIT'].includes(q)), ['BEGIN', 'COMMIT']);

  t.mock.restoreAll();
  const failClient = createMockClient((sql, params) => {
    if (sql.includes('FROM withdrawal_requests')) {
      return {
        rows: [{
          id: 'wd-3',
          status: 'pending',
          account_type: 'rider',
          user_id: 'rider-1',
          amount_kobo: '10000',
          reference: 'PF-WD-3',
        }],
      };
    }
    if (sql.includes('UPDATE withdrawal_requests')) {
      return {
        rows: [{
          id: params[0],
          status: 'failed',
          failure_reason: params[2],
        }],
      };
    }
    return undefined;
  });
  t.mock.method(pool, 'connect', async () => failClient);
  const rejected = await withdrawalsModule.decideWithdrawal({
    withdrawalId: 'wd-3',
    staffUserId: 'staff-1',
    decision: 'reject',
    failureReason: 'Invalid bank account name',
  });
  assert.equal(rejected.kind, 'updated');
  assert.equal(rejected.withdrawal.status, 'failed');
  assert.equal(rejected.withdrawal.failure_reason, 'Invalid bank account name');
  assert.deepEqual(failClient.queries.filter((q) => ['BEGIN', 'ROLLBACK', 'COMMIT'].includes(q)), ['BEGIN', 'COMMIT']);
});
