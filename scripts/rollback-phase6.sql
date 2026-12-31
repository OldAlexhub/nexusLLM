-- Stop writers and back up first. Removes only Phase 6 data and capture hooks.
BEGIN;
DROP TRIGGER learn_messages ON messages;
DROP TRIGGER learn_feedback ON feedback;
DROP TRIGGER learn_routing_decisions ON routing_decisions;
DROP TRIGGER learn_assignment_experiences ON assignment_experiences;
DROP TRIGGER learn_memory_examples ON memory_examples;
DROP TRIGGER learn_training_runs ON training_runs;
DROP TRIGGER learn_agent_runs ON agent_runs;
DROP TRIGGER learn_evaluation_runs ON evaluation_runs;
DROP TRIGGER forget_conversation ON conversations;
DROP TRIGGER revoke_learning ON memory_preferences;
DROP TRIGGER forget_edit ON messages;
DROP FUNCTION learning_consent(),learning_source_changed();
ALTER TABLE conversations DROP COLUMN learning_disabled;
DROP TABLE learning_procedures,learning_reports,learning_goals,learning_candidates,learning_reviews,experiences,learning_events,learning_settings;
DROP FUNCTION learning_capture(),learning_invalidate(),learning_detach();
DELETE FROM schema_migrations WHERE id='pg_024_learning';
COMMIT;
