ALTER TABLE memory_reconciliations DROP CONSTRAINT memory_reconciliations_memory_id_fkey, ALTER COLUMN memory_id DROP NOT NULL, ADD FOREIGN KEY(memory_id) REFERENCES memories(id) ON DELETE SET NULL;
ALTER TABLE memory_suggestions ADD COLUMN payload JSONB NOT NULL DEFAULT '{}';
ALTER TABLE conversations ADD COLUMN temporary BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE memory_preferences ADD COLUMN settings JSONB NOT NULL DEFAULT '{}', ADD COLUMN nightly TEXT, ADD COLUMN weekly TEXT;
ALTER TABLE memories ADD COLUMN category TEXT NOT NULL DEFAULT 'semantic',
 ADD COLUMN slot TEXT, ADD COLUMN starts TEXT, ADD COLUMN predecessor TEXT REFERENCES memories(id) ON DELETE SET NULL,
 ADD COLUMN revision INTEGER NOT NULL DEFAULT 1, ADD COLUMN details JSONB NOT NULL DEFAULT '{}',
 ADD COLUMN pinned BOOLEAN NOT NULL DEFAULT false, ADD COLUMN last_used TEXT, ADD COLUMN relevance REAL;
UPDATE memories SET category=CASE WHEN project_id IS NOT NULL THEN 'project' WHEN fact_key IN ('name','preferred name','job title','city') THEN 'identity' ELSE kind END,slot=fact_key;
CREATE INDEX memory_calendar ON memories(tenant_id,user_id,category,updated_at DESC);
CREATE INDEX memory_subject ON memories(tenant_id,user_id,slot,status);
CREATE INDEX memory_relations ON memories(tenant_id,user_id,(details->>'subject'),(details->>'relation'));
CREATE INDEX memory_related ON memories(tenant_id,user_id,(details->>'object'));
CREATE INDEX memory_prior ON memories(predecessor) WHERE predecessor IS NOT NULL;
CREATE INDEX memory_vectors ON memories(tenant_id,embedding_model_id,updated_at DESC) WHERE embedding IS NOT NULL;

CREATE TABLE memory_history(memory_id TEXT REFERENCES memories ON DELETE CASCADE,revision INTEGER, snapshot JSONB NOT NULL, PRIMARY KEY(memory_id,revision));
CREATE TABLE memory_origins(memory_id TEXT REFERENCES memories ON DELETE CASCADE,conversation_id TEXT NOT NULL,message_id TEXT,mentioned TEXT NOT NULL,PRIMARY KEY(memory_id,message_id));
CREATE INDEX memory_conversation ON memory_origins(conversation_id,message_id);
INSERT INTO memory_origins SELECT memory_id,conversation_id,message_id,created_at FROM memory_suggestions WHERE memory_id IS NOT NULL;
CREATE TABLE memory_erased(memory_id TEXT, message_id TEXT, erased TIMESTAMPTZ DEFAULT now(),PRIMARY KEY(memory_id,message_id));
CREATE INDEX forgotten_message ON memory_erased(message_id);
CREATE TABLE memory_shares(memory_id TEXT REFERENCES memories ON DELETE CASCADE,project_id TEXT REFERENCES projects ON DELETE CASCADE, PRIMARY KEY(memory_id,project_id));
CREATE TABLE memory_examples(id TEXT PRIMARY KEY,memory_id TEXT NOT NULL UNIQUE REFERENCES memories ON DELETE CASCADE,task TEXT NOT NULL,original TEXT NOT NULL,correction TEXT NOT NULL,preferred TEXT,evidence JSONB NOT NULL,privacy TEXT NOT NULL,authorized BOOLEAN NOT NULL,review TEXT NOT NULL,reason TEXT,lineage JSONB NOT NULL DEFAULT '[]',created TEXT NOT NULL);
CREATE TABLE memory_events(id BIGSERIAL PRIMARY KEY,tenant_id TEXT REFERENCES tenants ON DELETE CASCADE,user_id TEXT REFERENCES users ON DELETE CASCADE,kind TEXT NOT NULL,metrics JSONB NOT NULL,occurred TIMESTAMPTZ DEFAULT now());
CREATE INDEX memory_event_owner ON memory_events(tenant_id,user_id,kind,occurred DESC);
CREATE FUNCTION memory_changed() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF TG_OP='DELETE' THEN
   INSERT INTO memory_erased(memory_id,message_id) VALUES(OLD.id,'') ON CONFLICT DO NOTHING;
   INSERT INTO memory_erased(memory_id,message_id) SELECT OLD.id,message_id FROM memory_origins WHERE memory_id=OLD.id ON CONFLICT DO NOTHING;
 ELSE
   IF (OLD.content,OLD.valid_until,OLD.details,OLD.category,OLD.pinned,OLD.status,OLD.kind,OLD.importance,OLD.starts)
    IS NOT DISTINCT FROM (NEW.content,NEW.valid_until,NEW.details,NEW.category,NEW.pinned,NEW.status,NEW.kind,NEW.importance,NEW.starts) THEN RETURN NEW; END IF;
   IF OLD.details <> '{}'::jsonb OR NEW.content<>OLD.content OR NEW.status<>OLD.status THEN
     INSERT INTO memory_history VALUES(OLD.id,OLD.revision,jsonb_build_object('content',OLD.content,'category',OLD.category,'details',OLD.details,'starts',OLD.starts,'until',OLD.valid_until,'updated',OLD.updated_at,'status',OLD.status,'importance',OLD.importance,'pinned',OLD.pinned));
     NEW.revision:=OLD.revision+1;
   END IF;
   IF OLD.content<>NEW.content THEN NEW.embedding:=NULL; NEW.embedding_model_id:=NULL; END IF;
   IF OLD.content=NEW.content AND OLD.status=NEW.status AND OLD.details=NEW.details AND OLD.valid_until IS NOT DISTINCT FROM NEW.valid_until THEN RETURN NEW; END IF;
   DELETE FROM memory_examples WHERE memory_id=OLD.id;
   DELETE FROM memory_shares WHERE memory_id=OLD.id;
 END IF;
 DELETE FROM memories WHERE id IN (SELECT memory_id FROM memory_reconciliations WHERE tenant_id=OLD.tenant_id AND user_id=OLD.user_id AND sources::jsonb @> jsonb_build_array(jsonb_build_object('id',OLD.id))) AND id<>OLD.id;
 IF TG_OP='DELETE' THEN RETURN OLD; END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER memory_versions BEFORE UPDATE OR DELETE ON memories FOR EACH ROW EXECUTE FUNCTION memory_changed();
