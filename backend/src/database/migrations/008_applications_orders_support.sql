CREATE TABLE role_applications (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES users(id),
  application_type varchar(16) NOT NULL
    CHECK (application_type IN ('shop', 'rider')),
  status varchar(16) NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending', 'approved', 'rejected')),
  submitted_data jsonb NOT NULL,
  policy_version varchar(32) NOT NULL,
  policy_accepted_at timestamptz NOT NULL,
  reviewer_user_id uuid REFERENCES users(id),
  decision_reason text,
  submitted_at timestamptz NOT NULL DEFAULT now(),
  decided_at timestamptz
);

ALTER TABLE role_applications
  ADD COLUMN shop_id uuid REFERENCES shops(id);

CREATE UNIQUE INDEX role_applications_one_pending_per_type_idx
  ON role_applications (user_id, application_type)
  WHERE status = 'pending';

CREATE INDEX role_applications_review_queue_idx
  ON role_applications (status, submitted_at DESC);

CREATE TABLE application_documents (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  application_id uuid NOT NULL REFERENCES role_applications(id) ON DELETE CASCADE,
  upload_id uuid NOT NULL UNIQUE REFERENCES uploads(id),
  document_type varchar(32) NOT NULL
    CHECK (document_type IN ('student_id', 'selfie', 'shop_front')),
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (application_id, document_type)
);

CREATE TABLE audit_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  actor_user_id uuid NOT NULL REFERENCES users(id),
  action varchar(64) NOT NULL,
  resource_type varchar(64) NOT NULL,
  resource_id uuid NOT NULL,
  metadata jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX audit_events_resource_idx
  ON audit_events (resource_type, resource_id, created_at DESC);

CREATE TABLE order_idempotency_keys (
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  idempotency_key varchar(200) NOT NULL,
  request_hash char(64) NOT NULL,
  order_id uuid REFERENCES orders(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, idempotency_key)
);

CREATE TABLE support_reports (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  order_id uuid NOT NULL REFERENCES orders(id),
  user_id uuid NOT NULL REFERENCES users(id),
  category varchar(32) NOT NULL
    CHECK (category IN ('order', 'payment', 'printing', 'delivery', 'other')),
  message varchar(2000) NOT NULL,
  status varchar(16) NOT NULL DEFAULT 'open'
    CHECK (status IN ('open', 'resolved')),
  created_at timestamptz NOT NULL DEFAULT now(),
  resolved_at timestamptz
);

CREATE INDEX support_reports_review_queue_idx
  ON support_reports (status, created_at DESC);

CREATE INDEX support_reports_order_idx
  ON support_reports (order_id, created_at DESC);

CREATE UNIQUE INDEX orders_quote_unique_idx ON orders (quote_id);
