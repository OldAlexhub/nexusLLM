-- Explicit opt-in. The capture trigger queues references in the source transaction.
CREATE TABLE learning_settings (
 tenant_id text REFERENCES tenants ON DELETE CASCADE, user_id text REFERENCES users ON DELETE CASCADE,
 scope text NOT NULL, project_id text, policy jsonb NOT NULL, clock jsonb NOT NULL DEFAULT '{}',
 due bigint NOT NULL DEFAULT 0, dirty boolean NOT NULL DEFAULT true,
 PRIMARY KEY(tenant_id,user_id,scope), CHECK(scope=coalesce(project_id,'')),
 FOREIGN KEY(project_id,tenant_id,user_id) REFERENCES projects(id,tenant_id,user_id) ON DELETE CASCADE
);
CREATE INDEX learning_due ON learning_settings(due);
ALTER TABLE conversations ADD COLUMN learning_disabled boolean NOT NULL DEFAULT false;
CREATE TABLE learning_events (
 id bigserial PRIMARY KEY,tenant_id text NOT NULL,user_id text NOT NULL,scope text NOT NULL,
 kind text NOT NULL, ref text NOT NULL, conversation_id text REFERENCES conversations ON DELETE CASCADE,
 message_id text REFERENCES messages ON DELETE CASCADE, task_id text REFERENCES assignments ON DELETE CASCADE,
 feedback_id text REFERENCES feedback ON DELETE CASCADE, route_id text REFERENCES routing_decisions ON DELETE CASCADE,
 agent_run text REFERENCES agent_runs ON DELETE CASCADE, experiment text REFERENCES training_runs ON DELETE CASCADE,
 evaluation text REFERENCES evaluation_runs ON DELETE CASCADE, memory_example text REFERENCES memory_examples ON DELETE CASCADE,
 at bigint NOT NULL DEFAULT (extract(epoch from clock_timestamp())*1000)::bigint,
 next_at bigint DEFAULT 0, tries int NOT NULL DEFAULT 0, state text NOT NULL DEFAULT 'queued',
 UNIQUE(tenant_id,user_id,scope,kind,ref),
 FOREIGN KEY(tenant_id,user_id,scope) REFERENCES learning_settings ON DELETE CASCADE
);
CREATE INDEX learning_queue ON learning_events(next_at,id) WHERE next_at IS NOT NULL;
CREATE INDEX learning_order ON learning_events(conversation_id,id) WHERE next_at IS NOT NULL;
CREATE INDEX learning_age ON learning_events(tenant_id,user_id,scope,at);
CREATE INDEX learning_conversation ON learning_events(conversation_id) WHERE conversation_id IS NOT NULL;
CREATE TABLE experiences (
 id bigserial PRIMARY KEY, event_id bigint NOT NULL REFERENCES learning_events ON DELETE CASCADE,
 tenant_id text NOT NULL,user_id text NOT NULL,scope text NOT NULL, at bigint NOT NULL,
 request_id text REFERENCES messages ON DELETE CASCADE,response_id text REFERENCES messages ON DELETE CASCADE,
 parent_id bigint REFERENCES experiences ON DELETE CASCADE, unit text NOT NULL DEFAULT '',
 domain text NOT NULL, capability text NOT NULL, population text NOT NULL, strategy text NOT NULL,
 model text, language text NOT NULL,difficulty text NOT NULL, outcome text NOT NULL,
 method text NOT NULL, elapsed int, fingerprint text NOT NULL, evidence jsonb NOT NULL,analysis jsonb NOT NULL,
 UNIQUE(event_id,unit)
);
CREATE INDEX experience_scope ON experiences(tenant_id,user_id,scope,id DESC);
CREATE INDEX experience_stats ON experiences(tenant_id,user_id,scope,at,domain,capability);
CREATE INDEX experience_identity ON experiences(tenant_id,user_id,scope,fingerprint);
CREATE INDEX experience_answer ON experiences(response_id);
CREATE INDEX experience_request ON experiences(request_id);
CREATE INDEX experience_parent ON experiences(parent_id);
CREATE TABLE learning_procedures (
 experience_id bigint PRIMARY KEY REFERENCES experiences ON DELETE CASCADE,
 memory_id text NOT NULL REFERENCES memories ON DELETE CASCADE, revision integer NOT NULL
);
CREATE TABLE learning_reviews (
 id bigserial PRIMARY KEY, experience_id bigint NOT NULL REFERENCES experiences ON DELETE CASCADE,
 decision text NOT NULL, revision jsonb NOT NULL, at timestamptz DEFAULT now()
);
CREATE INDEX learning_review ON learning_reviews(experience_id,id DESC);
CREATE TABLE learning_candidates (
 experience_id bigint PRIMARY KEY REFERENCES experiences ON DELETE CASCADE,
 tenant_id text NOT NULL,user_id text NOT NULL,scope text NOT NULL,
 pool text NOT NULL, format text NOT NULL, status text NOT NULL, key text NOT NULL,
 family text NOT NULL, lineage jsonb NOT NULL, example jsonb, created timestamptz DEFAULT now()
);
CREATE INDEX learning_family ON learning_candidates(tenant_id,user_id,scope,pool,family);
CREATE UNIQUE INDEX learning_unique ON learning_candidates(tenant_id,user_id,scope,pool,key) WHERE status IN ('pending review','approved');
CREATE TABLE learning_reports (
 id bigserial PRIMARY KEY, tenant_id text NOT NULL,user_id text NOT NULL,scope text NOT NULL,
 at bigint NOT NULL, cycle text NOT NULL, report jsonb NOT NULL,
 FOREIGN KEY(tenant_id,user_id,scope) REFERENCES learning_settings ON DELETE CASCADE
);
CREATE INDEX learning_history ON learning_reports(tenant_id,user_id,scope,id DESC);
CREATE TABLE learning_goals (
 id bigserial PRIMARY KEY,tenant_id text NOT NULL,user_id text NOT NULL,scope text NOT NULL,
 capability text NOT NULL, status text NOT NULL,weight real NOT NULL,detail jsonb NOT NULL,at bigint NOT NULL,
 FOREIGN KEY(tenant_id,user_id,scope) REFERENCES learning_settings ON DELETE CASCADE
);
CREATE INDEX learning_goals_scope ON learning_goals(tenant_id,user_id,scope,id DESC);

CREATE FUNCTION learning_capture() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE t text; u text; p text; c text; m text; a text; rid text; k text:=TG_TABLE_NAME; gate text:='telemetry'; pol jsonb;
BEGIN
 IF k='messages' THEN
   IF NEW.role NOT IN ('user','assistant') THEN RETURN NEW; END IF;
   c:=NEW.conversation_id; m:=NEW.id; rid:=m; t:=NEW.tenant_id;
   IF NEW.role='user' THEN gate:='corrections'; ELSE gate:='conversation'; END IF;
 ELSIF k='feedback' THEN
   SELECT conversation_id INTO c FROM messages WHERE id=NEW.message_id AND tenant_id=NEW.tenant_id;
   IF c IS NULL THEN RETURN NEW; END IF;
   m:=NEW.message_id; rid:=NEW.id; u:=NEW.created_by; t:=NEW.tenant_id; gate:='corrections';
 ELSIF k='routing_decisions' THEN
   c:=NEW.conversation_id; u:=NEW.user_id; rid:=NEW.id; t:=NEW.tenant_id;
   IF c IS NULL THEN RETURN NEW; END IF;
   IF TG_OP='UPDATE' THEN
     IF NEW.feedback IS NULL OR NEW.feedback IS NOT DISTINCT FROM OLD.feedback THEN RETURN NEW; END IF;
     k:='route_feedback'; gate:='corrections';
   END IF;
 ELSIF k='assignment_experiences' THEN
   a:=NEW.task_id;
   SELECT tenant_id,user_id,project_id,conversation_id INTO t,u,p,c FROM assignments WHERE id=a;
   rid:=a||':'||(NEW.evidence->>'revision')||CASE WHEN NEW.feedback IS NULL THEN '' ELSE ':feedback' END;
 ELSIF k='memory_examples' THEN
   SELECT tenant_id,user_id,project_id INTO t,u,p FROM memories WHERE id=NEW.memory_id;
   gate:='corrections'; rid:=NEW.id;
 ELSE
   IF NEW.status NOT IN ('succeeded','failed','trained','approved') THEN RETURN NEW; END IF;
   t:=NEW.tenant_id; u:=NEW.created_by; rid:=NEW.id;
 END IF;
 IF c IS NOT NULL THEN
   SELECT user_id,project_id INTO u,p FROM conversations WHERE id=c AND tenant_id=t AND (u IS NULL OR user_id=u)
     AND NOT temporary AND NOT learning_disabled AND source='studio' AND agent_id IS NULL
     AND (p IS NULL OR project_id=p);
 END IF;
 IF u IS NULL THEN RETURN NEW; END IF;
 SELECT s.policy INTO pol FROM learning_settings s JOIN learning_settings root USING(tenant_id,user_id)
 WHERE s.tenant_id=t AND s.user_id=u AND s.scope=coalesce(p,'') AND root.scope=''
 AND root.policy->>'enabled'='true' AND root.policy->>gate='true' AND s.policy->>'enabled'='true' AND s.policy->>gate='true';
 IF pol IS NULL THEN RETURN NEW; END IF;
 INSERT INTO learning_events(tenant_id,user_id,scope,kind,ref,conversation_id,message_id,task_id,feedback_id,route_id,agent_run,experiment,evaluation,memory_example)
 VALUES(t,u,coalesce(p,''),k,rid,c,m,a,CASE WHEN k='feedback' THEN rid END,CASE WHEN k IN ('routing_decisions','route_feedback') THEN rid END,
 CASE WHEN k='agent_runs' THEN rid END,CASE WHEN k='training_runs' THEN rid END,CASE WHEN k='evaluation_runs' THEN rid END,CASE WHEN k='memory_examples' THEN rid END)
 ON CONFLICT DO NOTHING;
 RETURN NEW;
END $$;
CREATE TRIGGER learn_messages AFTER INSERT ON messages FOR EACH ROW EXECUTE FUNCTION learning_capture();
CREATE TRIGGER learn_feedback AFTER INSERT ON feedback FOR EACH ROW EXECUTE FUNCTION learning_capture();
CREATE TRIGGER learn_routing_decisions AFTER INSERT OR UPDATE OF feedback ON routing_decisions FOR EACH ROW EXECUTE FUNCTION learning_capture();
CREATE TRIGGER learn_assignment_experiences AFTER INSERT OR UPDATE ON assignment_experiences FOR EACH ROW EXECUTE FUNCTION learning_capture();
CREATE TRIGGER learn_memory_examples AFTER INSERT ON memory_examples FOR EACH ROW EXECUTE FUNCTION learning_capture();
CREATE TRIGGER learn_training_runs AFTER INSERT OR UPDATE OF status ON training_runs FOR EACH ROW EXECUTE FUNCTION learning_capture();
CREATE TRIGGER learn_agent_runs AFTER INSERT OR UPDATE OF status ON agent_runs FOR EACH ROW EXECUTE FUNCTION learning_capture();
CREATE TRIGGER learn_evaluation_runs AFTER INSERT OR UPDATE OF status ON evaluation_runs FOR EACH ROW EXECUTE FUNCTION learning_capture();
CREATE FUNCTION learning_invalidate() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 DELETE FROM learning_reports WHERE tenant_id=OLD.tenant_id AND user_id=OLD.user_id AND scope=OLD.scope;
 UPDATE learning_settings SET dirty=true,due=0 WHERE tenant_id=OLD.tenant_id AND user_id=OLD.user_id AND scope=OLD.scope;
 RETURN OLD;
END $$;
CREATE TRIGGER forget_experience AFTER DELETE ON experiences FOR EACH ROW EXECUTE FUNCTION learning_invalidate();
CREATE FUNCTION learning_detach() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 DELETE FROM learning_events WHERE conversation_id=NEW.id;
 RETURN NEW;
END $$;
CREATE TRIGGER forget_conversation AFTER UPDATE ON conversations FOR EACH ROW WHEN
 (OLD.project_id IS DISTINCT FROM NEW.project_id OR OLD.user_id IS DISTINCT FROM NEW.user_id OR NEW.temporary OR NEW.learning_disabled)
 EXECUTE FUNCTION learning_detach();
CREATE FUNCTION learning_consent() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF TG_OP='DELETE' OR (OLD.settings->>'training'='true' AND NEW.settings->>'training' IS DISTINCT FROM 'true') THEN
   DELETE FROM learning_candidates WHERE tenant_id=OLD.tenant_id AND user_id=OLD.user_id;
   DELETE FROM learning_reports WHERE tenant_id=OLD.tenant_id AND user_id=OLD.user_id;
   UPDATE learning_settings SET dirty=true,due=0 WHERE tenant_id=OLD.tenant_id AND user_id=OLD.user_id;
 END IF;
 RETURN NULL;
END $$;
CREATE TRIGGER revoke_learning AFTER UPDATE OF settings OR DELETE ON memory_preferences FOR EACH ROW EXECUTE FUNCTION learning_consent();
CREATE FUNCTION learning_source_changed() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 DELETE FROM learning_events WHERE message_id=OLD.id OR id IN
 (SELECT event_id FROM experiences WHERE request_id=OLD.id OR response_id=OLD.id);
 RETURN NEW;
END $$;
CREATE TRIGGER forget_edit AFTER UPDATE OF content ON messages FOR EACH ROW WHEN (OLD.content IS DISTINCT FROM NEW.content) EXECUTE FUNCTION learning_source_changed();
CREATE INDEX learning_message ON learning_events(message_id) WHERE message_id IS NOT NULL;
