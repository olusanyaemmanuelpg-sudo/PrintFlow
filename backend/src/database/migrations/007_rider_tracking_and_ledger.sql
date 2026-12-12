CREATE TABLE rider_profiles (
  rider_user_id uuid PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  availability_status varchar(8) NOT NULL DEFAULT 'offline'
    CHECK (availability_status IN ('online', 'offline')),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

INSERT INTO rider_profiles (rider_user_id)
SELECT ur.user_id
FROM user_roles ur
JOIN roles r ON r.id = ur.role_id
WHERE r.name = 'rider'
ON CONFLICT (rider_user_id) DO NOTHING;

ALTER TABLE delivery_jobs
  ADD COLUMN location_sharing_consent_at timestamptz;

DELETE FROM delivery_locations
WHERE id IN (
  SELECT id
  FROM (
    SELECT id, row_number() OVER (
      PARTITION BY job_id ORDER BY observed_at DESC, id DESC
    ) AS row_number
    FROM delivery_locations
  ) ranked
  WHERE row_number > 1
);

CREATE UNIQUE INDEX delivery_locations_job_id_unique
  ON delivery_locations(job_id);

ALTER TABLE delivery_locations
  ADD COLUMN expires_at timestamptz NOT NULL DEFAULT (now() + interval '24 hours');

CREATE INDEX delivery_locations_expiry_idx
  ON delivery_locations(expires_at);

CREATE UNIQUE INDEX delivery_jobs_one_active_per_rider_idx
  ON delivery_jobs(rider_user_id)
  WHERE rider_user_id IS NOT NULL
    AND status IN ('claimed', 'picked_up', 'delivering');

CREATE TABLE rider_ledger_accounts (
  rider_user_id uuid PRIMARY KEY REFERENCES users(id),
  balance_kobo bigint NOT NULL DEFAULT 0 CHECK (balance_kobo >= 0),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

INSERT INTO rider_ledger_accounts (rider_user_id)
SELECT rider_user_id
FROM delivery_jobs
WHERE rider_user_id IS NOT NULL
UNION
SELECT ur.user_id
FROM user_roles ur
JOIN roles r ON r.id = ur.role_id
WHERE r.name = 'rider'
ON CONFLICT (rider_user_id) DO NOTHING;

CREATE TABLE rider_ledger_entries (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  rider_user_id uuid NOT NULL REFERENCES rider_ledger_accounts(rider_user_id),
  entry_type varchar(8) NOT NULL CHECK (entry_type IN ('earning', 'payout')),
  amount_kobo bigint NOT NULL CHECK (amount_kobo > 0),
  delivery_job_id uuid REFERENCES delivery_jobs(id),
  payout_reference varchar(120),
  created_by uuid REFERENCES users(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  CHECK (
    (entry_type = 'earning' AND delivery_job_id IS NOT NULL
      AND payout_reference IS NULL AND created_by IS NULL)
    OR
    (entry_type = 'payout' AND delivery_job_id IS NULL
      AND payout_reference IS NOT NULL AND created_by IS NOT NULL)
  )
);

CREATE UNIQUE INDEX rider_ledger_earning_job_unique
  ON rider_ledger_entries(delivery_job_id)
  WHERE entry_type = 'earning';
CREATE UNIQUE INDEX rider_ledger_payout_reference_unique
  ON rider_ledger_entries(payout_reference)
  WHERE entry_type = 'payout';
CREATE INDEX rider_ledger_entries_history_idx
  ON rider_ledger_entries(rider_user_id, created_at DESC);

INSERT INTO rider_ledger_entries (
  rider_user_id, entry_type, amount_kobo, delivery_job_id
)
SELECT rider_user_id, 'earning', rider_payout_kobo, id
FROM delivery_jobs
WHERE status = 'completed'
  AND rider_user_id IS NOT NULL
  AND rider_payout_kobo > 0
ON CONFLICT DO NOTHING;

UPDATE rider_ledger_accounts a
SET balance_kobo = COALESCE((
  SELECT SUM(
    CASE WHEN e.entry_type = 'earning' THEN e.amount_kobo ELSE -e.amount_kobo END
  )
  FROM rider_ledger_entries e
  WHERE e.rider_user_id = a.rider_user_id
), 0);
