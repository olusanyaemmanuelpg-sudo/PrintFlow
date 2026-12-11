ALTER TABLE users
  ADD COLUMN phone varchar(16),
  ADD COLUMN phone_verified_at timestamptz,
  ADD COLUMN pending_phone varchar(16);

ALTER TABLE users
  ADD CONSTRAINT users_phone_format
    CHECK (phone IS NULL OR phone ~ '^\+[1-9][0-9]{7,14}$'),
  ADD CONSTRAINT users_pending_phone_format
    CHECK (pending_phone IS NULL OR pending_phone ~ '^\+[1-9][0-9]{7,14}$');

CREATE UNIQUE INDEX users_phone_unique
  ON users (phone)
  WHERE phone IS NOT NULL;

CREATE UNIQUE INDEX users_pending_phone_unique
  ON users (pending_phone)
  WHERE pending_phone IS NOT NULL;

CREATE TABLE otp_challenges (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  purpose varchar(32) NOT NULL
    CHECK (purpose IN ('phone_verification', 'phone_change', 'password_reset')),
  phone varchar(16) NOT NULL
    CHECK (phone ~ '^\+[1-9][0-9]{7,14}$'),
  code_hash char(64) NOT NULL,
  attempts smallint NOT NULL DEFAULT 0 CHECK (attempts BETWEEN 0 AND 5),
  expires_at timestamptz NOT NULL,
  consumed_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX otp_challenges_user_purpose_created_idx
  ON otp_challenges (user_id, purpose, created_at DESC);

CREATE INDEX otp_challenges_phone_purpose_created_idx
  ON otp_challenges (phone, purpose, created_at DESC);
