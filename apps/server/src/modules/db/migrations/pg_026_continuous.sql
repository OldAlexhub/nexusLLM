-- Programs only exist after explicit authorization. No production binding.
ALTER TABLE training_runs ADD COLUMN research_archived boolean NOT NULL DEFAULT false;
CREATE TABLE training_imports (
 id text PRIMARY KEY,tenant_id text NOT NULL REFERENCES tenants,user_id text NOT NULL REFERENCES users,
 base text NOT NULL REFERENCES models, digest text NOT NULL, manifest jsonb NOT NULL, bytes int NOT NULL, at bigint NOT NULL,
 UNIQUE(tenant_id,user_id,digest)
);
CREATE TABLE training_programs (
 id text PRIMARY KEY, tenant_id text NOT NULL REFERENCES tenants, user_id text NOT NULL REFERENCES users,
 spec jsonb NOT NULL, enabled boolean NOT NULL, due bigint NOT NULL,
 updated bigint NOT NULL, job text, note text NOT NULL, trials int NOT NULL DEFAULT 0
);
CREATE INDEX training_due ON training_programs(due) WHERE enabled;
CREATE INDEX training_private ON training_programs(tenant_id,user_id,updated DESC);
CREATE TABLE training_snapshots (
 dataset text PRIMARY KEY REFERENCES training_datasets ON DELETE CASCADE,
 manifest jsonb NOT NULL, blocked text
);
CREATE TABLE training_lineage (
 dataset text REFERENCES training_snapshots ON DELETE CASCADE,
 study text NOT NULL, ordinal int NOT NULL, fingerprint text NOT NULL,
 PRIMARY KEY(study,ordinal,dataset)
);
CREATE TABLE training_trials (
 run text PRIMARY KEY REFERENCES training_runs ON DELETE CASCADE,
 program text NOT NULL REFERENCES training_programs, digest text NOT NULL, trial int NOT NULL,
 stage text NOT NULL, evidence jsonb, UNIQUE(program,digest,trial)
);
CREATE FUNCTION training_revoke() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF OLD.decision='approved' THEN
  UPDATE training_snapshots SET blocked='Source withdrawn or changed'
   WHERE dataset IN (SELECT dataset FROM training_lineage WHERE study=OLD.study AND ordinal=OLD.ordinal);
 END IF;
 RETURN NULL;
END $$;
CREATE TRIGGER training_withdraw AFTER UPDATE OF decision,data,fingerprint OR DELETE ON academy_attempts
 FOR EACH ROW EXECUTE FUNCTION training_revoke();
CREATE FUNCTION training_disable() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF OLD.scope='' THEN
  UPDATE training_programs SET enabled=false,note='Learning consent changed' WHERE tenant_id=OLD.tenant_id AND user_id=OLD.user_id AND enabled;
  IF TG_OP='DELETE' OR NEW.policy->>'export' IS DISTINCT FROM 'true' OR NEW.policy->>'enabled' IS DISTINCT FROM 'true' THEN
    UPDATE training_snapshots SET blocked='Consent withdrawn' WHERE dataset IN (SELECT id FROM training_datasets WHERE tenant_id=OLD.tenant_id AND created_by=OLD.user_id);
  END IF;
 END IF;
 RETURN NULL;
END $$;
CREATE TRIGGER training_policy AFTER UPDATE OF policy OR DELETE ON learning_settings FOR EACH ROW EXECUTE FUNCTION training_disable();
CREATE FUNCTION training_isolate() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF NEW.status='approved' AND NEW.configuration::jsonb->>'method' IS NOT NULL THEN
  RAISE EXCEPTION 'Experimental adapters cannot be activated';
 END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER training_no_activation BEFORE INSERT OR UPDATE ON training_runs FOR EACH ROW EXECUTE FUNCTION training_isolate();
