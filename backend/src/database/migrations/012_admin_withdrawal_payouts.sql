ALTER TABLE withdrawal_requests
  ALTER COLUMN status SET DEFAULT 'pending',
  ADD COLUMN IF NOT EXISTS processed_by uuid REFERENCES users(id),
  ADD COLUMN IF NOT EXISTS processed_at timestamptz,
  ADD COLUMN IF NOT EXISTS settlement_reference varchar(120),
  ADD COLUMN IF NOT EXISTS failure_reason varchar(255);

CREATE INDEX IF NOT EXISTS withdrawal_requests_status_idx
  ON withdrawal_requests (status, created_at DESC);
