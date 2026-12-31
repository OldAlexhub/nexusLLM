-- Stop writers and back up first. Remove academy records before Phase 6.
BEGIN;
DELETE FROM learning_events WHERE study_id IS NOT NULL;
ALTER TABLE learning_events DROP COLUMN study_id;
DROP TRIGGER academy_consent ON memory_preferences;
DROP FUNCTION academy_revoke();
DROP TABLE academy_screenings,academy_manifests,academy_attempts,academy_studies;
DELETE FROM schema_migrations WHERE id='pg_025_academy';
COMMIT;
