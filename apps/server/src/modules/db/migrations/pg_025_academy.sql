CREATE TABLE academy_studies (
 id text PRIMARY KEY, tenant_id text NOT NULL, user_id text NOT NULL, scope text NOT NULL,
 status text NOT NULL, due bigint NOT NULL, updated bigint NOT NULL, job text, data jsonb NOT NULL,
 FOREIGN KEY(tenant_id,user_id,scope) REFERENCES learning_settings ON DELETE CASCADE
);
CREATE INDEX academy_owner ON academy_studies(tenant_id,user_id,scope,updated DESC);
CREATE INDEX academy_due ON academy_studies(due) WHERE status='active';
ALTER TABLE learning_events ADD COLUMN study_id text REFERENCES academy_studies ON DELETE CASCADE;
CREATE INDEX academy_events ON learning_events(study_id) WHERE study_id IS NOT NULL;
CREATE TABLE academy_attempts (
 study text REFERENCES academy_studies ON DELETE CASCADE, ordinal int NOT NULL,
 fingerprint text NOT NULL, at bigint NOT NULL, decision text NOT NULL, data jsonb NOT NULL,
 PRIMARY KEY(study,ordinal), UNIQUE(study,fingerprint)
);
CREATE TABLE academy_manifests (
 study text REFERENCES academy_studies ON DELETE CASCADE, digest text NOT NULL, at bigint NOT NULL, manifest jsonb NOT NULL, PRIMARY KEY(study,digest)
);
CREATE TABLE academy_screenings (
 tenant_id text NOT NULL, user_id text NOT NULL, scope text NOT NULL, at bigint NOT NULL,
 digest text NOT NULL, reason text NOT NULL, PRIMARY KEY(tenant_id,user_id,scope,digest),
 FOREIGN KEY(tenant_id,user_id,scope) REFERENCES learning_settings ON DELETE CASCADE
);
CREATE FUNCTION academy_revoke() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF TG_OP='DELETE' OR (OLD.settings->>'training'='true' AND NEW.settings->>'training' IS DISTINCT FROM 'true') THEN
  UPDATE academy_attempts SET decision='withdrawn' WHERE decision IN ('pending','approved','linguistic review') AND study IN
   (SELECT id FROM academy_studies WHERE tenant_id=OLD.tenant_id AND user_id=OLD.user_id);
  DELETE FROM academy_manifests WHERE study IN
   (SELECT id FROM academy_studies WHERE tenant_id=OLD.tenant_id AND user_id=OLD.user_id);
 END IF;
 RETURN NULL;
END $$;
CREATE TRIGGER academy_consent AFTER UPDATE OF settings OR DELETE ON memory_preferences FOR EACH ROW EXECUTE FUNCTION academy_revoke();
