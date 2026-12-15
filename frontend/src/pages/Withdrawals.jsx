import React, { useId, useState } from 'react';
import { apiRequest } from '../api';
import { NIGERIAN_BANKS, formatKobo, formatShortDate, koboToNaira } from '../banks';

function maskAccountNumber(accountNumber) {
  const clean = String(accountNumber || '').trim();
  if (clean.length < 4) return clean;
  return `••••${clean.slice(-4)}`;
}

function generateIdempotencyKey() {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `wd-${Date.now()}-${Math.random().toString(16).slice(2)}`;
}

function formatWithdrawalStatus(status) {
  if (status === 'completed') return 'Paid';
  if (status === 'failed') return 'Rejected · refunded';
  if (status === 'processing') return 'Processing';
  return 'Pending payout';
}

export function WithdrawalSection({
  title = 'Withdraw earnings',
  subtitle = 'Transfer your available balance to a Nigerian bank account.',
  availableKobo = 0,
  withdrawnKobo = 0,
  withdrawals = [],
  endpoint,
  onSuccess,
}) {
  const idPrefix = useId();
  const [amountNaira, setAmountNaira] = useState('');
  const [bankCode, setBankCode] = useState(NIGERIAN_BANKS[5].code);
  const [accountNumber, setAccountNumber] = useState('');
  const [accountName, setAccountName] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  const availableNumericKobo = Number.isFinite(Number(availableKobo))
    ? Math.max(0, Math.trunc(Number(availableKobo)))
    : 0;
  const pendingKobo = withdrawals.reduce((sum, item) => {
    if (item?.status !== 'pending' && item?.status !== 'processing') return sum;
    const amt = Number(item.amount_kobo);
    return Number.isFinite(amt) ? sum + amt : sum;
  }, 0);
  const maxAllowedNaira = Math.floor(Math.min(availableNumericKobo, 100_000_000) / 100);

  const fillMax = () => {
    if (maxAllowedNaira >= 100) {
      setAmountNaira(String(maxAllowedNaira));
      setError('');
    }
  };

  const submit = async (e) => {
    e.preventDefault();
    setError('');
    setNotice('');

    if (!endpoint) {
      setError('Withdrawal destination is not ready yet.');
      return;
    }

    const parsedNaira = Number(amountNaira);
    const amountKobo = Number.isFinite(parsedNaira) ? Math.round(parsedNaira * 100) : 0;
    if (!Number.isSafeInteger(amountKobo) || amountKobo < 10_000 || amountKobo > 100_000_000) {
      setError('Enter an amount between ₦100 and ₦1,000,000.');
      return;
    }
    if (amountKobo > availableNumericKobo) {
      setError(`You can withdraw up to ${formatKobo(availableNumericKobo)} right now.`);
      return;
    }

    const bank = NIGERIAN_BANKS.find((b) => b.code === bankCode);
    if (!bank) {
      setError('Select a destination bank.');
      return;
    }

    const trimmedAccount = accountNumber.trim();
    if (!/^\d{10}$/.test(trimmedAccount)) {
      setError('Enter a valid 10-digit Nigerian bank account number.');
      return;
    }

    const trimmedName = accountName.trim();
    if (trimmedName.length < 2) {
      setError('Enter the bank account holder name.');
      return;
    }

    setSubmitting(true);
    try {
      const result = await apiRequest(endpoint, {
        method: 'POST',
        headers: {
          'Idempotency-Key': generateIdempotencyKey(),
        },
        body: JSON.stringify({
          amount_kobo: amountKobo,
          bank_code: bank.code,
          bank_name: bank.name,
          account_number: trimmedAccount,
          account_name: trimmedName,
        }),
      });
      setAmountNaira('');
      const refLabel = result.withdrawal?.reference || 'recorded';
      setNotice(
        result.withdrawal?.status === 'pending'
          ? `Withdrawal request of ${formatKobo(amountKobo)} submitted (${refLabel}). Pending admin payout.`
          : `Withdrawal of ${formatKobo(amountKobo)} submitted (${refLabel}).`,
      );
      if (onSuccess) await onSuccess(result);
    } catch (err) {
      setError(err.message);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="card wd-card">
      <div className="wd-head">
        <div className="min-w-0">
          <h3>{title}</h3>
          <p className="mute" style={{ marginTop: 4 }}>{subtitle}</p>
        </div>
        <div className="wd-balances">
          <div>
            <span className="mute">Available</span>
            <b>{formatKobo(availableNumericKobo)}</b>
          </div>
          {pendingKobo > 0 && (
            <div>
              <span className="mute">Pending payout</span>
              <b>{formatKobo(pendingKobo)}</b>
            </div>
          )}
          <div>
            <span className="mute">Paid out</span>
            <b>{formatKobo(withdrawnKobo)}</b>
          </div>
        </div>
      </div>

      {error && (
        <div className="er" role="status" aria-live="polite">
          {error}
        </div>
      )}
      {notice && (
        <div className="ok" role="status" aria-live="polite">
          {notice}
        </div>
      )}

      <form className="fm wd-form" onSubmit={submit}>
        <div className="wd-grid">
          <div className="field" style={{ marginBottom: 0 }}>
            <div className="wd-label-row">
              <label htmlFor={`${idPrefix}-amount`}>Amount (₦)</label>
              {maxAllowedNaira >= 100 && (
                <button
                  type="button"
                  className="wd-max-btn"
                  onClick={fillMax}
                >
                  Use max ({formatKobo(maxAllowedNaira * 100)})
                </button>
              )}
            </div>
            <input
              id={`${idPrefix}-amount`}
              type="number"
              min={100}
              max={1000000}
              step="1"
              placeholder={
                koboToNaira(availableNumericKobo) >= 100
                  ? `Up to ${maxAllowedNaira}`
                  : 'Minimum ₦100'
              }
              value={amountNaira}
              onChange={(e) => setAmountNaira(e.target.value)}
              disabled={submitting || availableNumericKobo < 10_000}
              required
            />
          </div>

          <div className="field" style={{ marginBottom: 0 }}>
            <label htmlFor={`${idPrefix}-bank`}>Bank</label>
            <select
              id={`${idPrefix}-bank`}
              className="sel"
              value={bankCode}
              onChange={(e) => setBankCode(e.target.value)}
              disabled={submitting}
            >
              {NIGERIAN_BANKS.map((bank) => (
                <option key={bank.code} value={bank.code}>
                  {bank.name}
                </option>
              ))}
            </select>
          </div>

          <div className="field" style={{ marginBottom: 0 }}>
            <label htmlFor={`${idPrefix}-acct-num`}>Account number</label>
            <input
              id={`${idPrefix}-acct-num`}
              type="text"
              inputMode="numeric"
              pattern="\d{10}"
              maxLength={10}
              placeholder="0123456789"
              value={accountNumber}
              onChange={(e) => setAccountNumber(e.target.value.replace(/\D/g, '').slice(0, 10))}
              disabled={submitting}
              required
            />
          </div>

          <div className="field" style={{ marginBottom: 0 }}>
            <label htmlFor={`${idPrefix}-acct-name`}>Account name</label>
            <input
              id={`${idPrefix}-acct-name`}
              type="text"
              minLength={2}
              maxLength={120}
              placeholder="Account holder name"
              value={accountName}
              onChange={(e) => setAccountName(e.target.value)}
              disabled={submitting}
              required
            />
          </div>
        </div>

        <div className="wd-actions">
          <span className="mute">
            {availableNumericKobo < 10_000
              ? 'Minimum withdrawal is ₦100. Complete orders to build your available balance.'
              : 'Your balance is held while PrintFlow admin verifies and pays out to your bank.'}
          </span>
          <button
            className="btn"
            type="submit"
            disabled={submitting || availableNumericKobo < 10_000}
          >
            {submitting ? 'Submitting…' : 'Request withdrawal'}
          </button>
        </div>
      </form>

      <div className="wd-history">
        <h4>Withdrawal history</h4>
        {withdrawals.length === 0 ? (
          <p className="mute" style={{ marginTop: 8 }}>
            No withdrawals yet.
          </p>
        ) : (
          <div className="hist-list">
            {withdrawals.map((w) => (
              <div className="hist-row" key={w.id}>
                <div className="min-w-0">
                  <div className="hist-top">
                    <b>{w.bank_name}</b>
                    <span className="pill">{formatWithdrawalStatus(w.status)}</span>
                  </div>
                  <div className="mute">
                    {w.account_name} · {maskAccountNumber(w.account_number)}
                    {w.reference ? ` · ${w.reference}` : ''}
                    {w.settlement_reference && w.settlement_reference !== w.reference
                      ? ` · Paid ref: ${w.settlement_reference}`
                      : ''}
                    {w.created_at ? ` · ${formatShortDate(w.created_at)}` : ''}
                  </div>
                  {w.failure_reason && (
                    <div className="er" style={{ marginTop: 4, marginBottom: 0 }}>
                      {w.failure_reason}
                    </div>
                  )}
                </div>
                <b className="hist-amt">{formatKobo(w.amount_kobo)}</b>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
