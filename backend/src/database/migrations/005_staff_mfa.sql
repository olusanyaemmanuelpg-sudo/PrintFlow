INSERT INTO roles (id, name)
VALUES ('00000000-0000-4000-8000-000000000004', 'staff')
ON CONFLICT (name) DO NOTHING;

CREATE TABLE staff_mfa_factors (
  user_id uuid PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  secret_ciphertext text NOT NULL,
  enabled_at timestamptz NOT NULL DEFAULT now(),
  last_used_step bigint,
  failed_attempts smallint NOT NULL DEFAULT 0
    CHECK (failed_attempts BETWEEN 0 AND 5),
  locked_until timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);
