-- Hand-written (Sprint 4): offline sync and devices.

-- 1. Synced tables record the transaction that last wrote each row (`sync_txid`, added in 0005
--    with pg_current_xact_id() as the insert default). This trigger keeps it current on UPDATE, so
--    devices can ask for "rows written since the transactions I've already seen".
CREATE FUNCTION set_sync_txid() RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, public
AS $$
BEGIN
  NEW.sync_txid := pg_current_xact_id();
  RETURN NEW;
END;
$$;
--> statement-breakpoint

DO $$
DECLARE
  t text;
BEGIN
  FOREACH t IN ARRAY ARRAY[
    'academic_years', 'levels', 'classes', 'families', 'students', 'student_medical_notes',
    'guardians', 'student_guardians', 'enrolments'
  ] LOOP
    EXECUTE format(
      'CREATE TRIGGER set_sync_txid BEFORE UPDATE ON %I FOR EACH ROW EXECUTE FUNCTION set_sync_txid()',
      t
    );
  END LOOP;
END;
$$;
--> statement-breakpoint

-- 2. The audit trail leaves out sync_txid: it is bookkeeping, not a change anyone made, and it
--    changes on every UPDATE. Otherwise the same function as 0002 (which refuses changes with no
--    actor).
CREATE OR REPLACE FUNCTION audit_row_change() RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
  v_old jsonb;
  v_new jsonb;
  v_row jsonb;
  v_actor uuid;
BEGIN
  v_actor := nullif(current_setting('app.user_id', true), '')::uuid;
  IF v_actor IS NULL THEN
    RAISE EXCEPTION 'audit: app.user_id is not set, so this change to % has no actor', TG_TABLE_NAME
      USING ERRCODE = 'insufficient_privilege',
            HINT = 'Run the change inside withActor(...) so the audit log knows who made it.';
  END IF;

  IF TG_OP IN ('UPDATE', 'DELETE') THEN
    v_old := to_jsonb(OLD) - 'sync_txid';
  END IF;
  IF TG_OP IN ('INSERT', 'UPDATE') THEN
    v_new := to_jsonb(NEW) - 'sync_txid';
  END IF;

  -- An UPDATE that changes nothing but updated_at isn't worth a history entry.
  IF TG_OP = 'UPDATE' AND (v_old - 'updated_at') = (v_new - 'updated_at') THEN
    RETURN NULL;
  END IF;

  v_row := coalesce(v_new, v_old);
  INSERT INTO audit_log (
    school_id, table_name, row_id, operation, old_data, new_data, actor_user_id, device_id
  ) VALUES (
    (v_row ->> 'school_id')::uuid,
    TG_TABLE_NAME,
    (v_row ->> 'id')::uuid,
    TG_OP,
    v_old,
    v_new,
    v_actor,
    nullif(current_setting('app.device_id', true), '')::uuid
  );
  RETURN NULL;
END;
$$;
--> statement-breakpoint

-- 3. The standard treatment for the new `devices` table (see 0001): updated_at and no Data API
--    access. Not audited: it holds no money, results or student records.
CREATE TRIGGER set_updated_at BEFORE UPDATE ON devices
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();
--> statement-breakpoint

DO $$
DECLARE
  r text;
BEGIN
  ALTER TABLE devices ENABLE ROW LEVEL SECURITY;
  REVOKE EXECUTE ON FUNCTION set_sync_txid() FROM PUBLIC;
  FOREACH r IN ARRAY ARRAY['anon', 'authenticated'] LOOP
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = r) THEN
      EXECUTE format('REVOKE ALL ON TABLE devices FROM %I', r);
      EXECUTE format('REVOKE EXECUTE ON FUNCTION set_sync_txid() FROM %I', r);
    END IF;
  END LOOP;
END;
$$;
