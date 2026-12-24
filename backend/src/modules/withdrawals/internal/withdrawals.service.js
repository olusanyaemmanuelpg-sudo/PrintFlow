const crypto = require('node:crypto');
const { pool } = require('../../../database/pool');
const withdrawalsRepository = require('./withdrawals.repository');

function matchesIdempotentRequest(existing, input) {
  return (
    String(existing.amount_kobo) === String(input.amountKobo) &&
    (existing.shop_id || null) === (input.shopId || null) &&
    existing.bank_code === input.bankCode &&
    existing.account_number === input.accountNumber
  );
}

async function requestWithdrawal({
  accountType,
  userId,
  shopId = null,
  amountKobo,
  bankCode,
  bankName,
  accountNumber,
  accountName,
  idempotencyKey,
}) {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const existing = await withdrawalsRepository.findByIdempotencyKey(client, {
      accountType,
      userId,
      idempotencyKey,
    });
    if (existing) {
      const balanceKobo = await withdrawalsRepository.lockAccountBalance(client, {
        accountType,
        userId,
        shopId,
      });
      await client.query('COMMIT');
      if (!matchesIdempotentRequest(existing, { amountKobo, shopId, bankCode, accountNumber })) {
        return { kind: 'idempotency_conflict' };
      }
      return { kind: 'replayed', withdrawal: existing, balanceKobo };
    }

    const currentBalance = await withdrawalsRepository.lockAccountBalance(client, {
      accountType,
      userId,
      shopId,
    });
    if (BigInt(currentBalance) < BigInt(amountKobo)) {
      await client.query('ROLLBACK');
      return { kind: 'insufficient_balance', balanceKobo: currentBalance };
    }

    const reference = `PF-WD-${crypto.randomBytes(10).toString('hex').toUpperCase()}`;
    const created = await withdrawalsRepository.createWithdrawal(client, {
      accountType,
      userId,
      shopId,
      amountKobo,
      bankCode,
      bankName,
      accountNumber,
      accountName,
      reference,
      idempotencyKey,
    });
    await client.query('COMMIT');
    return {
      kind: 'created',
      withdrawal: created.withdrawal,
      balanceKobo: created.balanceKobo,
    };
  } catch (error) {
    await client.query('ROLLBACK');
    if (error.code === '23505') {
      return { kind: 'idempotency_conflict' };
    }
    throw error;
  } finally {
    client.release();
  }
}

async function listWithdrawals({ accountType, userId, shopId = null }) {
  return withdrawalsRepository.listWithdrawals({ accountType, userId, shopId });
}

async function listWithdrawalsForStaff(filters) {
  return withdrawalsRepository.listWithdrawalsForStaff(filters);
}

async function decideWithdrawal({
  withdrawalId,
  staffUserId,
  decision,
  settlementReference = null,
  failureReason = null,
}) {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const withdrawal = await withdrawalsRepository.findWithdrawalForDecision(
      client,
      withdrawalId,
    );
    if (!withdrawal) {
      await client.query('ROLLBACK');
      return { kind: 'not_found' };
    }
    if (!['pending', 'processing'].includes(withdrawal.status)) {
      await client.query('ROLLBACK');
      return { kind: 'already_processed', withdrawal };
    }

    const updated =
      decision === 'pay'
        ? await withdrawalsRepository.markWithdrawalPaid(client, {
            withdrawal,
            staffUserId,
            settlementReference,
          })
        : await withdrawalsRepository.markWithdrawalFailed(client, {
            withdrawal,
            staffUserId,
            failureReason,
          });

    await client.query('COMMIT');
    return { kind: 'updated', withdrawal: updated };
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }
}

module.exports = {
  decideWithdrawal,
  listWithdrawals,
  listWithdrawalsForStaff,
  requestWithdrawal,
};
