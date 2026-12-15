const test = require('node:test');
const assert = require('node:assert/strict');
const { pool } = require('../../src/database/pool');
const withdrawalModel = require('../../src/models/withdrawalModel');
const withdrawalService = require('../../src/services/withdrawalService');

function createMockClient() {
  const queries = [];
  return {
    queries,
    released: false,
    async query(sql) {
      queries.push(sql);
      return { rows: [] };
    },
    release() {
      this.released = true;
    },
  };
}

test('requestWithdrawal rejects amounts above available balance and rolls back', async (t) => {
  const client = createMockClient();
  t.mock.method(pool, 'connect', async () => client);
  t.mock.method(withdrawalModel, 'findByIdempotencyKey', async () => null);
  t.mock.method(withdrawalModel, 'lockAccountBalance', async () => '15000');

  const result = await withdrawalService.requestWithdrawal({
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
  assert.deepEqual(client.queries, ['BEGIN', 'ROLLBACK']);
  assert.equal(client.released, true);
});

test('requestWithdrawal creates a completed withdrawal and returns updated balance', async (t) => {
  const client = createMockClient();
  let capturedInput = null;
  t.mock.method(pool, 'connect', async () => client);
  t.mock.method(withdrawalModel, 'findByIdempotencyKey', async () => null);
  t.mock.method(withdrawalModel, 'lockAccountBalance', async () => '50000');
  t.mock.method(withdrawalModel, 'createWithdrawal', async (_client, input) => {
    capturedInput = input;
    return {
      withdrawal: {
        id: 'wd-1',
        account_type: input.accountType,
        user_id: input.userId,
        shop_id: input.shopId,
        amount_kobo: input.amountKobo,
        bank_code: input.bankCode,
        bank_name: input.bankName,
        account_number: input.accountNumber,
        account_name: input.accountName,
        reference: input.reference,
        status: 'completed',
        provider: 'novac_sandbox',
      },
      balanceKobo: '30000',
    };
  });

  const result = await withdrawalService.requestWithdrawal({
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
  assert.match(capturedInput.reference, /^PF-WD-[0-9A-F]{20}$/);
  assert.deepEqual(client.queries, ['BEGIN', 'COMMIT']);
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

  t.mock.method(pool, 'connect', async () => createMockClient());
  t.mock.method(withdrawalModel, 'findByIdempotencyKey', async () => existing);
  t.mock.method(withdrawalModel, 'lockAccountBalance', async () => '40000');

  const replayed = await withdrawalService.requestWithdrawal({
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

  const conflict = await withdrawalService.requestWithdrawal({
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
  t.mock.method(withdrawalModel, 'findWithdrawalForDecision', async () => null);
  const missing = await withdrawalService.decideWithdrawal({
    withdrawalId: 'wd-missing',
    staffUserId: 'staff-1',
    decision: 'pay',
  });
  assert.equal(missing.kind, 'not_found');

  t.mock.restoreAll();
  const alreadyClient = createMockClient();
  t.mock.method(pool, 'connect', async () => alreadyClient);
  t.mock.method(withdrawalModel, 'findWithdrawalForDecision', async () => ({
    id: 'wd-1',
    status: 'completed',
  }));
  const repeated = await withdrawalService.decideWithdrawal({
    withdrawalId: 'wd-1',
    staffUserId: 'staff-1',
    decision: 'pay',
  });
  assert.equal(repeated.kind, 'already_processed');
  assert.deepEqual(alreadyClient.queries, ['BEGIN', 'ROLLBACK']);

  t.mock.restoreAll();
  const payClient = createMockClient();
  t.mock.method(pool, 'connect', async () => payClient);
  t.mock.method(withdrawalModel, 'findWithdrawalForDecision', async () => ({
    id: 'wd-2',
    status: 'pending',
    account_type: 'shop',
    shop_id: 'shop-1',
    amount_kobo: '25000',
    reference: 'PF-WD-2',
  }));
  t.mock.method(withdrawalModel, 'markWithdrawalPaid', async (_c, args) => ({
    id: args.withdrawal.id,
    status: 'completed',
    settlement_reference: args.settlementReference,
  }));
  const paid = await withdrawalService.decideWithdrawal({
    withdrawalId: 'wd-2',
    staffUserId: 'staff-1',
    decision: 'pay',
    settlementReference: 'NIP-12345',
  });
  assert.equal(paid.kind, 'updated');
  assert.equal(paid.withdrawal.status, 'completed');
  assert.equal(paid.withdrawal.settlement_reference, 'NIP-12345');
  assert.deepEqual(payClient.queries, ['BEGIN', 'COMMIT']);

  t.mock.restoreAll();
  const failClient = createMockClient();
  t.mock.method(pool, 'connect', async () => failClient);
  t.mock.method(withdrawalModel, 'findWithdrawalForDecision', async () => ({
    id: 'wd-3',
    status: 'pending',
    account_type: 'rider',
    user_id: 'rider-1',
    amount_kobo: '10000',
    reference: 'PF-WD-3',
  }));
  t.mock.method(withdrawalModel, 'markWithdrawalFailed', async (_c, args) => ({
    id: args.withdrawal.id,
    status: 'failed',
    failure_reason: args.failureReason,
  }));
  const rejected = await withdrawalService.decideWithdrawal({
    withdrawalId: 'wd-3',
    staffUserId: 'staff-1',
    decision: 'reject',
    failureReason: 'Invalid bank account name',
  });
  assert.equal(rejected.kind, 'updated');
  assert.equal(rejected.withdrawal.status, 'failed');
  assert.equal(rejected.withdrawal.failure_reason, 'Invalid bank account name');
  assert.deepEqual(failClient.queries, ['BEGIN', 'COMMIT']);
});
