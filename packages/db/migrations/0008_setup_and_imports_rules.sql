-- Hand-written (Sprint 5): the standard treatment for the import and class list tables.

-- 1. updated_at on every new table, and no Data API access (see 0001_triggers_and_rls.sql).
DO $$
DECLARE
  t text;
  r text;
BEGIN
  FOREACH t IN ARRAY ARRAY['import_jobs', 'import_rows', 'import_decisions', 'class_list_checks'] LOOP
    EXECUTE format(
      'CREATE TRIGGER set_updated_at BEFORE UPDATE ON %I FOR EACH ROW EXECUTE FUNCTION set_updated_at()',
      t
    );
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
    FOREACH r IN ARRAY ARRAY['anon', 'authenticated'] LOOP
      IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = r) THEN
        EXECUTE format('REVOKE ALL ON TABLE %I FROM %I', t, r);
      END IF;
    END LOOP;
  END LOOP;
END;
$$;
--> statement-breakpoint

-- 2. Class list checks go to staff devices and are part of the student record. The import tables are
--    neither: what an import adds is audited in the tables it adds to, and copying the spreadsheet's
--    rows into audit_log would keep personal data we promise to clear.
CREATE TRIGGER set_sync_txid BEFORE UPDATE ON class_list_checks
  FOR EACH ROW EXECUTE FUNCTION set_sync_txid();
--> statement-breakpoint

CREATE TRIGGER audit_row_change AFTER INSERT OR UPDATE OR DELETE ON class_list_checks
  FOR EACH ROW EXECUTE FUNCTION audit_row_change();
