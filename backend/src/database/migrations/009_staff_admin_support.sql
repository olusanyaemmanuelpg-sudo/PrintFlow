CREATE TABLE staff_memberships (
  user_id uuid PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  staff_role varchar(24) NOT NULL
    CHECK (staff_role IN ('administrator', 'reviewer', 'support')),
  granted_by uuid REFERENCES users(id),
  granted_at timestamptz NOT NULL DEFAULT now()
);

INSERT INTO staff_memberships (user_id, staff_role)
SELECT ur.user_id, 'administrator'
FROM user_roles ur
JOIN roles r ON r.id = ur.role_id
WHERE r.name = 'staff'
ON CONFLICT (user_id) DO NOTHING;

CREATE TABLE staff_invitations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  invited_user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  email varchar(254) NOT NULL,
  staff_role varchar(24) NOT NULL
    CHECK (staff_role IN ('administrator', 'reviewer', 'support')),
  token_hash char(64) NOT NULL UNIQUE,
  invited_by uuid NOT NULL REFERENCES users(id),
  expires_at timestamptz NOT NULL,
  redeemed_at timestamptz,
  revoked_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX staff_invitations_pending_email_idx
  ON staff_invitations (lower(email))
  WHERE redeemed_at IS NULL AND revoked_at IS NULL;

ALTER TABLE support_reports
  DROP CONSTRAINT support_reports_status_check,
  ADD CONSTRAINT support_reports_status_check
    CHECK (status IN ('open', 'in_progress', 'resolved')),
  ADD COLUMN resolution_note varchar(1000),
  ADD COLUMN assigned_to_user_id uuid REFERENCES users(id),
  ADD COLUMN resolved_by_user_id uuid REFERENCES users(id),
  ADD COLUMN updated_at timestamptz NOT NULL DEFAULT now();

ALTER TABLE delivery_jobs
  ADD COLUMN ticket_validated_at timestamptz;
