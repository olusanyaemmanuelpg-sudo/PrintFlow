const withdrawalService = require('../services/withdrawalService');

const MIN_WITHDRAWAL_KOBO = 10_000;
const MAX_WITHDRAWAL_KOBO = 100_000_000;

function validateWithdrawalInput(body) {
  const rawAmount = body?.amount_kobo;
  const amountKobo = Number(rawAmount);
  const bankCode = typeof body?.bank_code === 'string' ? body.bank_code.trim() : '';
  const bankName = typeof body?.bank_name === 'string' ? body.bank_name.trim() : '';
  const accountNumber =
    typeof body?.account_number === 'string' ? body.account_number.trim() : '';
  const accountName =
    typeof body?.account_name === 'string' ? body.account_name.trim() : '';

  if (
    !Number.isSafeInteger(amountKobo) ||
    amountKobo < MIN_WITHDRAWAL_KOBO ||
    amountKobo > MAX_WITHDRAWAL_KOBO
  ) {
    return {
      error: 'Withdrawal amount must be between ₦100 and ₦1,000,000.',
    };
  }
  if (!bankCode || bankCode.length > 16 || !bankName || bankName.length > 120) {
    return { error: 'Select a destination bank.' };
  }
  if (!/^\d{10}$/.test(accountNumber)) {
    return { error: 'Enter a valid 10-digit Nigerian bank account number.' };
  }
  if (accountName.length < 2 || accountName.length > 120) {
    return { error: 'Enter the bank account holder name.' };
  }

  return {
    value: {
      amountKobo: String(amountKobo),
      bankCode,
      bankName,
      accountNumber,
      accountName,
    },
  };
}

async function handleWithdrawalCreate(req, res, next, { accountType, shopId = null }) {
  const idempotencyKey = req.get('idempotency-key');
  if (!idempotencyKey || idempotencyKey.length > 200) {
    return res.status(400).json({
      error: {
        code: 'IDEMPOTENCY_KEY_REQUIRED',
        message: 'An Idempotency-Key header is required.',
      },
    });
  }

  const validation = validateWithdrawalInput(req.body);
  if (validation.error) {
    return res.status(400).json({
      error: { code: 'INVALID_WITHDRAWAL', message: validation.error },
    });
  }

  try {
    const result = await withdrawalService.requestWithdrawal({
      accountType,
      userId: req.authUser.id,
      shopId,
      ...validation.value,
      idempotencyKey,
    });
    if (result.kind === 'insufficient_balance') {
      return res.status(409).json({
        error: {
          code: 'INSUFFICIENT_BALANCE',
          message: 'Withdrawal amount exceeds your available balance.',
        },
      });
    }
    if (result.kind === 'idempotency_conflict') {
      return res.status(409).json({
        error: {
          code: 'IDEMPOTENCY_CONFLICT',
          message: 'This idempotency key was already used for a different withdrawal.',
        },
      });
    }
    return res.status(result.kind === 'replayed' ? 200 : 201).json({
      withdrawal: result.withdrawal,
      balance_kobo: result.balanceKobo,
    });
  } catch (error) {
    return next(error);
  }
}

async function handleWithdrawalList(req, res, next, { accountType, shopId = null }) {
  try {
    const withdrawals = await withdrawalService.listWithdrawals({
      accountType,
      userId: req.authUser.id,
      shopId,
    });
    return res.json({ withdrawals });
  } catch (error) {
    return next(error);
  }
}

function createRiderWithdrawal(req, res, next) {
  return handleWithdrawalCreate(req, res, next, { accountType: 'rider' });
}

function listRiderWithdrawals(req, res, next) {
  return handleWithdrawalList(req, res, next, { accountType: 'rider' });
}

function createShopWithdrawal(req, res, next) {
  return handleWithdrawalCreate(req, res, next, {
    accountType: 'shop',
    shopId: req.params.shopId,
  });
}

function listShopWithdrawals(req, res, next) {
  return handleWithdrawalList(req, res, next, {
    accountType: 'shop',
    shopId: req.params.shopId,
  });
}

module.exports = {
  createRiderWithdrawal,
  createShopWithdrawal,
  listRiderWithdrawals,
  listShopWithdrawals,
};
