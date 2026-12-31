-- Stop writers. Back up the evidence and remove all active generations first.
BEGIN;
DO $$ BEGIN
 IF EXISTS(SELECT FROM evolution_slots WHERE generation IS NOT NULL) OR EXISTS(SELECT FROM evolution_runs WHERE state IN ('queued','running','paused','shadow','checking','recovering')) THEN
 RAISE EXCEPTION 'Roll back champions and stop competitions before downgrade';
 END IF;
END $$;
DROP TABLE evolution_schedules,evolution_bindings,evolution_health,evolution_events,evolution_slots,evolution_generations,evolution_samples,evolution_exposures,evolution_runs,evolution_panels,evolution_policy;
DROP FUNCTION evolution_freeze(),evolution_immutable();
DELETE FROM schema_migrations WHERE id='pg_027_evolution';
COMMIT;
