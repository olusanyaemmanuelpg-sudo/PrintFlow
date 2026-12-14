ALTER TABLE orders
  DROP CONSTRAINT orders_payment_status_check,
  ADD CONSTRAINT orders_payment_status_check
    CHECK (payment_status IN (
      'unpaid', 'pending', 'paid', 'failed', 'refunded', 'review_required'
    ));

CREATE TABLE payments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  order_id uuid NOT NULL REFERENCES orders(id),
  user_id uuid NOT NULL REFERENCES users(id),
  provider varchar(24) NOT NULL DEFAULT 'novac'
    CHECK (provider = 'novac'),
  transaction_reference varchar(50) NOT NULL UNIQUE,
  idempotency_key varchar(200) NOT NULL,
  amount_kobo bigint NOT NULL CHECK (amount_kobo > 0),
  currency char(3) NOT NULL CHECK (currency = 'NGN'),
  status varchar(24) NOT NULL
    CHECK (status IN (
      'initiating', 'initiation_failed', 'pending', 'verification_pending',
      'successful', 'failed', 'abandoned', 'reversed', 'duplicate_success',
      'superseded', 'review_required'
    )),
  domain varchar(8) NOT NULL DEFAULT 'test' CHECK (domain = 'test'),
  checkout_url text,
  provider_transaction_id varchar(64),
  verified_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (user_id, idempotency_key)
);

CREATE INDEX payments_order_created_idx
  ON payments (order_id, created_at DESC);

CREATE UNIQUE INDEX payments_one_active_per_order_idx
  ON payments (order_id)
  WHERE status IN ('initiating', 'pending', 'verification_pending');

CREATE TABLE payment_provider_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  payment_id uuid NOT NULL REFERENCES payments(id),
  event_status varchar(24) NOT NULL
    CHECK (event_status IN (
      'pending', 'verification_pending', 'successful', 'failed',
      'abandoned', 'reversed'
    )),
  received_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (payment_id, event_status)
);
