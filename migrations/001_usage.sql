-- Run in neondb.
BEGIN;
CREATE TABLE IF NOT EXISTS demo_usage (
  session_id uuid NOT NULL,
  bucket timestamptz NOT NULL,
  operation text NOT NULL CHECK (operation IN ('live','observe','deep')),
  hits integer NOT NULL CHECK (hits > 0),
  PRIMARY KEY (session_id, bucket, operation)
);
CREATE INDEX IF NOT EXISTS demo_usage_expiry ON demo_usage(bucket);

CREATE OR REPLACE FUNCTION take_demo_slot(id uuid, op text, cap integer)
RETURNS boolean LANGUAGE plpgsql AS $$
BEGIN
  -- Also clean up on wake after the compute has been suspended.
  DELETE FROM demo_usage WHERE bucket <= now() - interval '24 hours';
  INSERT INTO demo_usage VALUES (id, date_trunc('minute', now()), op, 1)
    ON CONFLICT (session_id, bucket, operation)
    DO UPDATE SET hits = demo_usage.hits + 1 WHERE demo_usage.hits < cap;
  RETURN FOUND;
END
$$;
COMMIT;
