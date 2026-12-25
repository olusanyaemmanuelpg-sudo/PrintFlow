ALTER TABLE shops
  ADD COLUMN latitude numeric(9, 6),
  ADD COLUMN longitude numeric(9, 6),
  ADD COLUMN seo_title varchar(70),
  ADD COLUMN seo_description varchar(160),
  ADD CONSTRAINT shops_location_pair_check
    CHECK ((latitude IS NULL) = (longitude IS NULL)),
  ADD CONSTRAINT shops_latitude_range_check
    CHECK (latitude IS NULL OR latitude BETWEEN -90 AND 90),
  ADD CONSTRAINT shops_longitude_range_check
    CHECK (longitude IS NULL OR longitude BETWEEN -180 AND 180);

CREATE TABLE user_notifications (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  order_id uuid NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
  source_event_id uuid NOT NULL UNIQUE
    REFERENCES order_status_events(id) ON DELETE CASCADE,
  title varchar(160) NOT NULL,
  body varchar(255) NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  read_at timestamptz
);

CREATE INDEX user_notifications_user_created_idx
  ON user_notifications (user_id, created_at DESC);
CREATE INDEX user_notifications_unread_idx
  ON user_notifications (user_id, created_at DESC)
  WHERE read_at IS NULL;

CREATE FUNCTION create_order_status_notification()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  INSERT INTO user_notifications (user_id, order_id, source_event_id, title, body)
  SELECT o.user_id, o.id, NEW.id,
         'Order ' || o.order_number || ' updated',
         'Your order is now ' || initcap(replace(NEW.new_status, '_', ' ')) || '.'
  FROM orders o
  WHERE o.id = NEW.order_id;
  RETURN NEW;
END;
$$;

CREATE TRIGGER order_status_notification_insert
AFTER INSERT ON order_status_events
FOR EACH ROW
EXECUTE FUNCTION create_order_status_notification();
