CREATE TABLE shop_ledger_accounts (
  shop_id uuid PRIMARY KEY REFERENCES shops(id) ON DELETE CASCADE,
  balance_kobo bigint NOT NULL DEFAULT 0 CHECK (balance_kobo >= 0),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

INSERT INTO shop_ledger_accounts (shop_id)
SELECT id FROM shops
ON CONFLICT (shop_id) DO NOTHING;

CREATE TABLE withdrawal_requests (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  account_type varchar(10) NOT NULL CHECK (account_type IN ('rider', 'shop')),
  user_id uuid NOT NULL REFERENCES users(id),
  shop_id uuid REFERENCES shops(id),
  amount_kobo bigint NOT NULL CHECK (amount_kobo > 0),
  bank_code varchar(16) NOT NULL,
  bank_name varchar(120) NOT NULL,
  account_number char(10) NOT NULL CHECK (account_number ~ '^[0-9]{10}$'),
  account_name varchar(120) NOT NULL,
  reference varchar(120) NOT NULL UNIQUE,
  idempotency_key varchar(200) NOT NULL,
  status varchar(24) NOT NULL DEFAULT 'completed'
    CHECK (status IN ('pending', 'processing', 'completed', 'failed')),
  provider varchar(24) NOT NULL DEFAULT 'novac_sandbox',
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (user_id, account_type, idempotency_key),
  CHECK (
    (account_type = 'rider' AND shop_id IS NULL)
    OR
    (account_type = 'shop' AND shop_id IS NOT NULL)
  )
);

CREATE INDEX withdrawal_requests_rider_idx
  ON withdrawal_requests (user_id, created_at DESC)
  WHERE account_type = 'rider';

CREATE INDEX withdrawal_requests_shop_idx
  ON withdrawal_requests (shop_id, created_at DESC)
  WHERE account_type = 'shop';

CREATE TABLE shop_ledger_entries (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  shop_id uuid NOT NULL REFERENCES shop_ledger_accounts(shop_id),
  entry_type varchar(16) NOT NULL CHECK (entry_type IN ('earning', 'withdrawal')),
  amount_kobo bigint NOT NULL CHECK (amount_kobo > 0),
  order_id uuid REFERENCES orders(id),
  withdrawal_id uuid REFERENCES withdrawal_requests(id),
  created_by uuid REFERENCES users(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  CHECK (
    (entry_type = 'earning' AND order_id IS NOT NULL AND withdrawal_id IS NULL)
    OR
    (entry_type = 'withdrawal' AND order_id IS NULL AND withdrawal_id IS NOT NULL AND created_by IS NOT NULL)
  )
);

CREATE UNIQUE INDEX shop_ledger_earning_order_unique
  ON shop_ledger_entries (order_id)
  WHERE entry_type = 'earning';

CREATE UNIQUE INDEX shop_ledger_withdrawal_unique
  ON shop_ledger_entries (withdrawal_id)
  WHERE entry_type = 'withdrawal';

CREATE INDEX shop_ledger_entries_history_idx
  ON shop_ledger_entries (shop_id, created_at DESC);

-- Backfill orders whose rider delivery was already completed before order-sync fix
INSERT INTO order_status_events (order_id, previous_status, new_status, actor_user_id, reason)
SELECT o.id, o.status, 'delivered', j.rider_user_id, 'Delivered by campus rider'
FROM delivery_jobs j
JOIN orders o ON o.id = j.order_id
WHERE j.status = 'completed'
  AND o.status NOT IN ('delivered', 'collected', 'cancelled');

UPDATE orders o
SET status = 'delivered',
    version = o.version + 1,
    updated_at = COALESCE(j.completed_at, now())
FROM delivery_jobs j
WHERE j.order_id = o.id
  AND j.status = 'completed'
  AND o.status NOT IN ('delivered', 'collected', 'cancelled');

-- Backfill any missed rider ledger credits from completed delivery jobs
INSERT INTO rider_ledger_accounts (rider_user_id)
SELECT DISTINCT j.rider_user_id
FROM delivery_jobs j
WHERE j.rider_user_id IS NOT NULL AND j.status = 'completed'
ON CONFLICT (rider_user_id) DO NOTHING;

INSERT INTO rider_ledger_entries (rider_user_id, entry_type, amount_kobo, delivery_job_id)
SELECT j.rider_user_id, 'earning', j.rider_payout_kobo, j.id
FROM delivery_jobs j
WHERE j.status = 'completed'
  AND j.rider_user_id IS NOT NULL
  AND j.rider_payout_kobo > 0
ON CONFLICT DO NOTHING;

UPDATE rider_ledger_accounts a
SET balance_kobo = COALESCE((
  SELECT SUM(CASE WHEN e.entry_type = 'earning' THEN e.amount_kobo ELSE -e.amount_kobo END)
  FROM rider_ledger_entries e
  WHERE e.rider_user_id = a.rider_user_id
), 0),
updated_at = now();

-- Backfill shop earnings for paid completed orders using subtotal_kobo (excluding rider delivery fee)
INSERT INTO shop_ledger_entries (shop_id, entry_type, amount_kobo, order_id)
SELECT o.shop_id, 'earning', o.subtotal_kobo, o.id
FROM orders o
WHERE o.payment_status = 'paid'
  AND o.status IN ('delivered', 'collected')
  AND o.subtotal_kobo > 0
ON CONFLICT DO NOTHING;

UPDATE shop_ledger_accounts a
SET balance_kobo = COALESCE((
  SELECT SUM(CASE WHEN e.entry_type = 'earning' THEN e.amount_kobo ELSE -e.amount_kobo END)
  FROM shop_ledger_entries e
  WHERE e.shop_id = a.shop_id
), 0),
updated_at = now();
