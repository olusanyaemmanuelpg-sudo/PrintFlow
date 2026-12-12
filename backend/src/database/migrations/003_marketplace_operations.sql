INSERT INTO roles (id, name)
VALUES
  ('00000000-0000-4000-8000-000000000002', 'shop_owner'),
  ('00000000-0000-4000-8000-000000000003', 'rider')
ON CONFLICT (name) DO NOTHING;

CREATE TABLE shops (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_user_id uuid NOT NULL REFERENCES users(id),
  name varchar(120) NOT NULL,
  address varchar(255),
  phone varchar(16),
  approval_status varchar(16) NOT NULL DEFAULT 'pending'
    CHECK (approval_status IN ('pending', 'approved', 'rejected', 'suspended')),
  availability_status varchar(16) NOT NULL DEFAULT 'offline'
    CHECK (availability_status IN ('online', 'offline')),
  rating_sum integer NOT NULL DEFAULT 0,
  rating_count integer NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE shop_members (
  shop_id uuid NOT NULL REFERENCES shops(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  membership_role varchar(32) NOT NULL,
  granted_at timestamptz NOT NULL DEFAULT now(),
  revoked_at timestamptz,
  PRIMARY KEY (shop_id, user_id)
);

CREATE TABLE shop_prices (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  shop_id uuid NOT NULL REFERENCES shops(id) ON DELETE CASCADE,
  version integer NOT NULL,
  black_white_per_page_kobo bigint NOT NULL CHECK (black_white_per_page_kobo >= 0),
  colour_per_page_kobo bigint NOT NULL CHECK (colour_per_page_kobo >= 0),
  spiral_per_copy_kobo bigint NOT NULL CHECK (spiral_per_copy_kobo >= 0),
  hardcover_per_copy_kobo bigint NOT NULL CHECK (hardcover_per_copy_kobo >= 0),
  updated_by uuid NOT NULL REFERENCES users(id),
  effective_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (shop_id, version)
);

CREATE TABLE uploads (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  object_key text NOT NULL UNIQUE,
  original_filename varchar(255),
  media_type varchar(127),
  byte_size bigint NOT NULL DEFAULT 0,
  scan_status varchar(16) NOT NULL DEFAULT 'pending'
    CHECK (scan_status IN ('pending', 'clean', 'rejected')),
  lifecycle_status varchar(16) NOT NULL DEFAULT 'pending'
    CHECK (lifecycle_status IN ('pending', 'ready', 'deleted')),
  created_at timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz NOT NULL,
  deleted_at timestamptz
);

CREATE TABLE quotes (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES users(id),
  shop_id uuid NOT NULL REFERENCES shops(id),
  shop_price_version integer NOT NULL,
  specs jsonb NOT NULL,
  subtotal_kobo bigint NOT NULL CHECK (subtotal_kobo >= 0),
  delivery_fee_kobo bigint NOT NULL CHECK (delivery_fee_kobo >= 0),
  total_kobo bigint NOT NULL CHECK (total_kobo >= 0),
  currency char(3) NOT NULL DEFAULT 'NGN',
  expires_at timestamptz NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE orders (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  order_number text NOT NULL UNIQUE,
  user_id uuid NOT NULL REFERENCES users(id),
  shop_id uuid NOT NULL REFERENCES shops(id),
  upload_id uuid NOT NULL REFERENCES uploads(id),
  quote_id uuid NOT NULL REFERENCES quotes(id),
  specs jsonb NOT NULL,
  subtotal_kobo bigint NOT NULL,
  delivery_fee_kobo bigint NOT NULL,
  total_kobo bigint NOT NULL,
  currency char(3) NOT NULL DEFAULT 'NGN',
  fulfillment_mode varchar(16) NOT NULL,
  destination jsonb,
  status varchar(32) NOT NULL DEFAULT 'placed'
    CHECK (status IN ('placed', 'paid', 'accepted', 'printing', 'ready', 'handed_to_rider', 'delivered', 'collected', 'cancelled')),
  payment_status varchar(16) NOT NULL DEFAULT 'unpaid'
    CHECK (payment_status IN ('unpaid', 'pending', 'paid', 'failed', 'refunded')),
  version integer NOT NULL DEFAULT 1,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE order_status_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  order_id uuid NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
  previous_status varchar(32),
  new_status varchar(32) NOT NULL,
  actor_user_id uuid REFERENCES users(id),
  reason text,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE delivery_jobs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  order_id uuid NOT NULL UNIQUE REFERENCES orders(id),
  status varchar(32) NOT NULL DEFAULT 'offered'
    CHECK (status IN ('offered', 'claimed', 'picked_up', 'delivering', 'completed', 'cancelled')),
  rider_user_id uuid REFERENCES users(id),
  rider_payout_kobo bigint NOT NULL DEFAULT 0 CHECK (rider_payout_kobo >= 0),
  pickup_address text,
  destination jsonb,
  claim_idempotency_key text,
  claimed_at timestamptz,
  picked_up_at timestamptz,
  completed_at timestamptz,
  delivery_code_hash char(64),
  delivery_code_expires_at timestamptz,
  failed_attempt_count smallint NOT NULL DEFAULT 0 CHECK (failed_attempt_count >= 0),
  version integer NOT NULL DEFAULT 1,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX delivery_claim_key_idx
  ON delivery_jobs(claim_idempotency_key)
  WHERE claim_idempotency_key IS NOT NULL;

CREATE TABLE delivery_locations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  job_id uuid NOT NULL REFERENCES delivery_jobs(id) ON DELETE CASCADE,
  rider_user_id uuid NOT NULL REFERENCES users(id),
  latitude double precision NOT NULL CHECK (latitude BETWEEN -90 AND 90),
  longitude double precision NOT NULL CHECK (longitude BETWEEN -180 AND 180),
  accuracy double precision,
  observed_at timestamptz NOT NULL DEFAULT now()
);
