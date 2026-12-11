ALTER TABLE otp_challenges
  ALTER COLUMN code_hash DROP NOT NULL,
  ADD COLUMN provider_verification_id text;
