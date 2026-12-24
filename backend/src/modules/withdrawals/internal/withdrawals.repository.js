const { pool } = require('../../../database/pool');

function searchPattern(search) {
  return search
    ? `%${search.replace(/[\\%_]/g, '\\$&')}%`
    : null;
}

const WITHDRAWAL_COLUMNS = `id, account_type, user_id, shop_id, amount_kobo,
  bank_code, bank_name, account_number, account_name, reference, status,
  provider, settlement_reference, failure_reason, processed_at, created_at`;

async function findByIdempotencyKey(
  client,
  { accountType, userId, idempotencyKey },
) {
  const result = await client.query(
    `SELECT ${WITHDRAWAL_COLUMNS}
     FROM withdrawal_requests
     WHERE user_id = $1 AND account_type = $2 AND idempotency_key = $3
     FOR UPDATE`,
    [userId, accountType, idempotencyKey],
  );
  return result.rows[0] || null;
}

async function lockAccountBalance(client, { accountType, userId, shopId }) {
  if (accountType === 'rider') {
    await client.query(
      `INSERT INTO rider_ledger_accounts (rider_user_id)
       VALUES ($1) ON CONFLICT (rider_user_id) DO NOTHING`,
      [userId],
    );
    const result = await client.query(
      `SELECT balance_kobo::text AS balance_kobo
       FROM rider_ledger_accounts
       WHERE rider_user_id = $1
       FOR UPDATE`,
      [userId],
    );
    return result.rows[0]?.balance_kobo || '0';
  }

  await client.query(
    `INSERT INTO shop_ledger_accounts (shop_id)
     VALUES ($1) ON CONFLICT (shop_id) DO NOTHING`,
    [shopId],
  );
  const result = await client.query(
    `SELECT balance_kobo::text AS balance_kobo
     FROM shop_ledger_accounts
     WHERE shop_id = $1
     FOR UPDATE`,
    [shopId],
  );
  return result.rows[0]?.balance_kobo || '0';
}

async function createWithdrawal(
  client,
  {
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
  },
) {
  const inserted = await client.query(
    `INSERT INTO withdrawal_requests (
       account_type, user_id, shop_id, amount_kobo, bank_code, bank_name,
       account_number, account_name, reference, idempotency_key,
       status, provider
     )
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, 'pending', 'manual_payout')
     RETURNING ${WITHDRAWAL_COLUMNS}`,
    [
      accountType,
      userId,
      shopId || null,
      amountKobo,
      bankCode,
      bankName,
      accountNumber,
      accountName,
      reference,
      idempotencyKey,
    ],
  );
  const withdrawal = inserted.rows[0];

  if (accountType === 'rider') {
    const updated = await client.query(
      `UPDATE rider_ledger_accounts
       SET balance_kobo = balance_kobo - $2, updated_at = now()
       WHERE rider_user_id = $1
       RETURNING balance_kobo::text AS balance_kobo`,
      [userId, amountKobo],
    );
    return { withdrawal, balanceKobo: updated.rows[0].balance_kobo };
  }

  const updated = await client.query(
    `UPDATE shop_ledger_accounts
     SET balance_kobo = balance_kobo - $2, updated_at = now()
     WHERE shop_id = $1
     RETURNING balance_kobo::text AS balance_kobo`,
    [shopId, amountKobo],
  );
  return { withdrawal, balanceKobo: updated.rows[0].balance_kobo };
}

async function listWithdrawals({ accountType, userId, shopId }) {
  const result = await pool.query(
    accountType === 'rider'
      ? `SELECT ${WITHDRAWAL_COLUMNS}
         FROM withdrawal_requests
         WHERE account_type = 'rider' AND user_id = $1
         ORDER BY created_at DESC
         LIMIT 50`
      : `SELECT ${WITHDRAWAL_COLUMNS}
         FROM withdrawal_requests
         WHERE account_type = 'shop' AND shop_id = $1
         ORDER BY created_at DESC
         LIMIT 50`,
    [accountType === 'rider' ? userId : shopId],
  );
  return result.rows;
}

async function listWithdrawalsForStaff({
  search,
  status,
  accountType,
  limit,
  offset,
}) {
  const values = [searchPattern(search), status, accountType];
  const whereSql = `
    WHERE ($1::text IS NULL OR
           w.reference ILIKE $1 ESCAPE '\\' OR
           w.account_name ILIKE $1 ESCAPE '\\' OR
           w.bank_name ILIKE $1 ESCAPE '\\' OR
           u.full_name ILIKE $1 ESCAPE '\\' OR
           u.email ILIKE $1 ESCAPE '\\' OR
           COALESCE(s.name, '') ILIKE $1 ESCAPE '\\')
      AND ($2::text IS NULL OR w.status = $2)
      AND ($3::text IS NULL OR w.account_type = $3)
  `;

  const [rowsResult, countResult, summaryResult] = await Promise.all([
    pool.query(
      `SELECT w.id, w.account_type, w.user_id, w.shop_id, w.amount_kobo,
              w.bank_code, w.bank_name, w.account_number, w.account_name,
              w.reference, w.status, w.provider, w.settlement_reference,
              w.failure_reason, w.processed_at, w.created_at,
              u.full_name AS requester_name, u.email AS requester_email,
              u.phone AS requester_phone,
              s.name AS shop_name,
              p.full_name AS processed_by_name
       FROM withdrawal_requests w
       JOIN users u ON u.id = w.user_id
       LEFT JOIN shops s ON s.id = w.shop_id
       LEFT JOIN users p ON p.id = w.processed_by
       ${whereSql}
       ORDER BY
         CASE WHEN w.status IN ('pending', 'processing') THEN 0 ELSE 1 END,
         w.created_at DESC,
         w.id DESC
       LIMIT $4 OFFSET $5`,
      [...values, limit, offset],
    ),
    pool.query(
      `SELECT count(*)::int AS total
       FROM withdrawal_requests w
       JOIN users u ON u.id = w.user_id
       LEFT JOIN shops s ON s.id = w.shop_id
       ${whereSql}`,
      values,
    ),
    pool.query(
      `SELECT
         count(*) FILTER (WHERE status IN ('pending', 'processing'))::int AS pending_count,
         COALESCE(SUM(amount_kobo) FILTER (WHERE status IN ('pending', 'processing')), 0)::text AS pending_amount_kobo,
         count(*) FILTER (WHERE status = 'completed')::int AS completed_count,
         COALESCE(SUM(amount_kobo) FILTER (WHERE status = 'completed'), 0)::text AS completed_amount_kobo
       FROM withdrawal_requests`,
    ),
  ]);

  return {
    withdrawals: rowsResult.rows,
    total: countResult.rows[0].total,
    summary: summaryResult.rows[0],
  };
}

async function findWithdrawalForDecision(client, withdrawalId) {
  const result = await client.query(
    `SELECT ${WITHDRAWAL_COLUMNS}
     FROM withdrawal_requests
     WHERE id = $1
     FOR UPDATE`,
    [withdrawalId],
  );
  return result.rows[0] || null;
}

async function markWithdrawalPaid(
  client,
  { withdrawal, staffUserId, settlementReference },
) {
  const effectiveRef = settlementReference || withdrawal.reference;

  if (withdrawal.account_type === 'rider') {
    await client.query(
      `INSERT INTO rider_ledger_entries (
         rider_user_id, entry_type, amount_kobo, payout_reference, created_by
       )
       VALUES ($1, 'payout', $2, $3, $4)
       ON CONFLICT DO NOTHING`,
      [withdrawal.user_id, withdrawal.amount_kobo, withdrawal.reference, staffUserId],
    );
  } else {
    await client.query(
      `INSERT INTO shop_ledger_entries (
         shop_id, entry_type, amount_kobo, withdrawal_id, created_by
       )
       VALUES ($1, 'withdrawal', $2, $3, $4)
       ON CONFLICT DO NOTHING`,
      [withdrawal.shop_id, withdrawal.amount_kobo, withdrawal.id, staffUserId],
    );
  }

  const updated = await client.query(
    `UPDATE withdrawal_requests
     SET status = 'completed',
         processed_by = $2,
         processed_at = now(),
         settlement_reference = $3,
         failure_reason = NULL
     WHERE id = $1
     RETURNING ${WITHDRAWAL_COLUMNS}`,
    [withdrawal.id, staffUserId, effectiveRef],
  );

  await client.query(
    `INSERT INTO audit_events (
       actor_user_id, action, resource_type, resource_id
     )
     VALUES ($1, 'admin.withdrawal.paid', 'withdrawal_request', $2)`,
    [staffUserId, withdrawal.id],
  );

  return updated.rows[0];
}

async function markWithdrawalFailed(
  client,
  { withdrawal, staffUserId, failureReason },
) {
  if (withdrawal.account_type === 'rider') {
    await client.query(
      `UPDATE rider_ledger_accounts
       SET balance_kobo = balance_kobo + $2, updated_at = now()
       WHERE rider_user_id = $1`,
      [withdrawal.user_id, withdrawal.amount_kobo],
    );
  } else {
    await client.query(
      `UPDATE shop_ledger_accounts
       SET balance_kobo = balance_kobo + $2, updated_at = now()
       WHERE shop_id = $1`,
      [withdrawal.shop_id, withdrawal.amount_kobo],
    );
  }

  const updated = await client.query(
    `UPDATE withdrawal_requests
     SET status = 'failed',
         processed_by = $2,
         processed_at = now(),
         failure_reason = $3
     WHERE id = $1
     RETURNING ${WITHDRAWAL_COLUMNS}`,
    [withdrawal.id, staffUserId, failureReason],
  );

  await client.query(
    `INSERT INTO audit_events (
       actor_user_id, action, resource_type, resource_id
     )
     VALUES ($1, 'admin.withdrawal.rejected', 'withdrawal_request', $2)`,
    [staffUserId, withdrawal.id],
  );

  return updated.rows[0];
}

module.exports = {
  createWithdrawal,
  findByIdempotencyKey,
  findWithdrawalForDecision,
  listWithdrawals,
  listWithdrawalsForStaff,
  markWithdrawalFailed,
  markWithdrawalPaid,
  lockAccountBalance,
};
