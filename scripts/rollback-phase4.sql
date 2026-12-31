-- Offline only. Export Phase 4 data first. Refuse to reactivate memory for temporary chats.
BEGIN;
DO $$ BEGIN
IF EXISTS(SELECT 1 FROM conversations WHERE temporary) THEN RAISE EXCEPTION 'Export and remove temporary conversations before downgrade'; END IF;
END $$;
DROP TRIGGER memory_versions ON memories;
DROP FUNCTION memory_changed();
DROP TABLE memory_history,memory_origins,memory_erased,memory_shares,memory_examples,memory_events;
ALTER TABLE memories DROP COLUMN category,DROP COLUMN slot,DROP COLUMN starts,DROP COLUMN predecessor,DROP COLUMN revision,DROP COLUMN details,DROP COLUMN pinned,DROP COLUMN last_used,DROP COLUMN relevance;
DROP INDEX memory_vectors;
ALTER TABLE memory_preferences DROP COLUMN settings,DROP COLUMN nightly,DROP COLUMN weekly;
DELETE FROM memory_reconciliations WHERE memory_id IS NULL;
ALTER TABLE memory_reconciliations DROP CONSTRAINT memory_reconciliations_memory_id_fkey, ALTER COLUMN memory_id SET NOT NULL, ADD FOREIGN KEY(memory_id) REFERENCES memories(id) ON DELETE CASCADE;
ALTER TABLE memory_suggestions DROP COLUMN payload;
ALTER TABLE conversations DROP COLUMN temporary;
DELETE FROM schema_migrations WHERE id='pg_022_memory';
COMMIT;
