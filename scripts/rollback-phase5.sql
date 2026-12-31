-- Stop all NEXUS services and back up PostgreSQL first. Removes Phase 5 data.
BEGIN;
DROP TABLE assignment_briefings,assignment_experiences,assignment_receipts,assignment_artifacts,assignment_events,assignments,assignment_series,assignment_settings;
DELETE FROM jobs WHERE type='assignments.run';
DELETE FROM schema_migrations WHERE id='pg_023_assignments';
COMMIT;
