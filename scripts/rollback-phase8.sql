-- Stop all writers and take a backup. Never expose research artifacts to older promotion code.
BEGIN;
DO $$ BEGIN
 IF EXISTS (SELECT FROM training_runs WHERE configuration::jsonb->>'method' IS NOT NULL) OR EXISTS (SELECT FROM training_snapshots) OR EXISTS (SELECT FROM training_imports) THEN
  RAISE EXCEPTION 'Archive this database and restore the pre-training backup before downgrade.';
 END IF;
END $$;
DROP TRIGGER training_no_activation ON training_runs;
DROP TRIGGER training_policy ON learning_settings;
DROP TRIGGER training_withdraw ON academy_attempts;
DROP FUNCTION training_isolate(),training_disable(),training_revoke();
ALTER TABLE training_runs DROP COLUMN research_archived;
DROP TABLE training_imports,training_trials,training_lineage,training_snapshots,training_programs;
DELETE FROM schema_migrations WHERE id='pg_026_continuous';
COMMIT;
