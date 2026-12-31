-- Stop all writers and retain a verified backup first.
BEGIN;
DO $$ BEGIN
 IF EXISTS(SELECT FROM jobs WHERE status IN ('queued','running')) OR EXISTS(SELECT FROM lifecycle_policy WHERE settings->>'mode'='auto') THEN RAISE EXCEPTION 'Stop jobs and disable Autopilot before downgrade'; END IF;
END $$;
DROP FUNCTION lifecycle_emit() CASCADE;
DROP FUNCTION lifecycle_fence() CASCADE;
DROP FUNCTION lifecycle_permit(text,text,text),lifecycle_area(text),lifecycle_open(text);
DROP TABLE lifecycle_log,lifecycle_events,lifecycle_campaigns,lifecycle_policy,lifecycle_switch,lifecycle_reports,lifecycle_links,lifecycle_health,lifecycle_backups;
DELETE FROM schema_migrations WHERE id='pg_028_lifecycle';
COMMIT;
