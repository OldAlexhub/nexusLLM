-- No new activity is authorized by upgrade.
CREATE TABLE lifecycle_switch (
 singleton boolean PRIMARY KEY DEFAULT true CHECK(singleton), revision int NOT NULL DEFAULT 0,
 stops text[] NOT NULL DEFAULT '{}', until_training bigint NOT NULL DEFAULT 0, changed bigint NOT NULL DEFAULT 0
);
INSERT INTO lifecycle_switch DEFAULT VALUES;
CREATE TABLE lifecycle_policy(
 tenant_id text REFERENCES tenants ON DELETE CASCADE, user_id text REFERENCES users ON DELETE CASCADE,
 revision int NOT NULL, settings jsonb NOT NULL, updated bigint NOT NULL, next_tick bigint NOT NULL DEFAULT 0,
 grants_until bigint NOT NULL DEFAULT 0, admitted text[] NOT NULL DEFAULT '{}',
 PRIMARY KEY(tenant_id,user_id)
);
CREATE TABLE lifecycle_campaigns(
 id text PRIMARY KEY,tenant_id text NOT NULL REFERENCES tenants ON DELETE CASCADE,user_id text NOT NULL REFERENCES users ON DELETE CASCADE,scope text NOT NULL,
 spec jsonb NOT NULL,state text NOT NULL,due bigint NOT NULL,at bigint NOT NULL,
 study text, program text, cycles int NOT NULL DEFAULT 0, spent bigint NOT NULL DEFAULT 0,
 failures int NOT NULL DEFAULT 0, note text NOT NULL DEFAULT '',
 FOREIGN KEY(tenant_id,user_id) REFERENCES lifecycle_policy ON DELETE CASCADE
);
CREATE TABLE lifecycle_events(
 id bigserial PRIMARY KEY,tenant_id text NOT NULL REFERENCES tenants ON DELETE CASCADE,user_id text NOT NULL REFERENCES users ON DELETE CASCADE,scope text NOT NULL DEFAULT '',
 kind text NOT NULL,origin text NOT NULL,ref text NOT NULL,correlation text NOT NULL,
 version int NOT NULL DEFAULT 1, depth int NOT NULL DEFAULT 0 CHECK(depth BETWEEN 0 AND 3),
 at bigint NOT NULL DEFAULT (extract(epoch FROM clock_timestamp())*1000)::bigint,
 due bigint NOT NULL DEFAULT 0,tries int NOT NULL DEFAULT 0,state text NOT NULL DEFAULT 'pending',
 acknowledged bigint, error text,
 UNIQUE(tenant_id,user_id,origin,kind,ref,correlation)
);
CREATE INDEX lifecycle_pending ON lifecycle_events(tenant_id,user_id,due,id) WHERE state='pending';
CREATE TABLE lifecycle_log(
 id bigserial PRIMARY KEY,tenant_id text NOT NULL REFERENCES tenants ON DELETE CASCADE,user_id text NOT NULL REFERENCES users ON DELETE CASCADE,scope text NOT NULL DEFAULT '',
 at bigint NOT NULL,revision int NOT NULL,activity text NOT NULL,correlation text NOT NULL,
 status text NOT NULL,detail jsonb NOT NULL, event bigint UNIQUE REFERENCES lifecycle_events
);
CREATE INDEX lifecycle_history ON lifecycle_log(tenant_id,user_id,at DESC);
CREATE TABLE lifecycle_links(
 tenant_id text NOT NULL REFERENCES tenants ON DELETE CASCADE,user_id text NOT NULL REFERENCES users ON DELETE CASCADE,source text PRIMARY KEY,competition text UNIQUE,
 at bigint NOT NULL, attempts int NOT NULL DEFAULT 0, due bigint NOT NULL DEFAULT 0,
 state text NOT NULL DEFAULT 'eligible',note text NOT NULL DEFAULT ''
);
CREATE TABLE lifecycle_reports(
 tenant_id text NOT NULL REFERENCES tenants ON DELETE CASCADE,user_id text NOT NULL REFERENCES users ON DELETE CASCADE,period text NOT NULL,label text NOT NULL,
 at bigint NOT NULL,report jsonb NOT NULL,PRIMARY KEY(tenant_id,user_id,period,label)
);
CREATE TABLE lifecycle_health(
 at bigint PRIMARY KEY, sample jsonb NOT NULL
);
CREATE TABLE lifecycle_backups(
 id text PRIMARY KEY, tenant_id text NOT NULL REFERENCES tenants ON DELETE CASCADE,user_id text NOT NULL REFERENCES users ON DELETE CASCADE,at bigint NOT NULL,
 state text NOT NULL,receipt jsonb NOT NULL
);
-- Controls cover this installation. A restored database is fenced before use.
CREATE INDEX lifecycle_campaign_due ON lifecycle_campaigns(tenant_id,user_id,due) WHERE state='active';
CREATE INDEX lifecycle_reports_recent ON lifecycle_reports(tenant_id,user_id,at DESC);
CREATE INDEX lifecycle_backup_recent ON lifecycle_backups(tenant_id,user_id,at DESC);
CREATE FUNCTION lifecycle_open(area text) RETURNS boolean LANGUAGE sql STABLE AS $$
 SELECT NOT ('all'=ANY(stops) OR area=ANY(stops)
 OR ('research'=ANY(stops) AND area IN ('assignments','learning'))
 OR ('learning'=ANY(stops) AND area='experience')
 OR (area='training' AND until_training>(extract(epoch FROM statement_timestamp())*1000)::bigint))
 FROM lifecycle_switch WHERE singleton
$$;
CREATE FUNCTION lifecycle_permit(t text,u text,area text) RETURNS boolean LANGUAGE sql STABLE AS $$
 SELECT lifecycle_open(area) AND NOT EXISTS(
 SELECT FROM lifecycle_policy p WHERE p.tenant_id=t AND p.user_id=u
 AND p.settings->>'mode'<>'manual' AND p.settings->'manage' @> jsonb_build_array(area)
 AND (NOT EXISTS (SELECT FROM users x JOIN tenants y ON y.id=t WHERE x.id=u AND x.platform_role='owner' AND x.status='active' AND y.status='active') OR p.settings->>'mode'<>'auto' OR p.grants_until<(extract(epoch FROM statement_timestamp())*1000)::bigint
 OR NOT area=ANY(p.admitted)))
$$;
CREATE FUNCTION lifecycle_area(job text) RETURNS text LANGUAGE sql IMMUTABLE AS $$
 SELECT CASE split_part(job,'.',1)
 WHEN 'lifecycle' THEN 'backup' WHEN 'training' THEN 'training' WHEN 'evolution' THEN CASE WHEN job='evolution.govern' THEN 'promotion' ELSE 'evaluation' END
 WHEN 'academy' THEN 'learning' WHEN 'agents' THEN 'assignments' WHEN 'assignments' THEN 'assignments'
 WHEN 'coding' THEN 'assignments' WHEN 'specialist' THEN 'assignments' WHEN 'evaluation' THEN 'evaluation' ELSE 'background' END
$$;
CREATE FUNCTION lifecycle_fence() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE area text:=TG_ARGV[0];
BEGIN
 IF TG_TABLE_NAME='jobs' THEN area:=lifecycle_area(NEW.type); END IF;
 PERFORM FROM lifecycle_switch WHERE singleton FOR SHARE;
 IF NOT lifecycle_open(area) THEN RAISE EXCEPTION 'Owner has stopped % processing',area; END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER lifecycle_admission BEFORE INSERT ON jobs FOR EACH ROW EXECUTE FUNCTION lifecycle_fence('background');
CREATE TRIGGER lifecycle_admission BEFORE INSERT ON assignments FOR EACH ROW EXECUTE FUNCTION lifecycle_fence('assignments');
CREATE TRIGGER lifecycle_admission BEFORE INSERT ON evolution_generations FOR EACH ROW EXECUTE FUNCTION lifecycle_fence('promotion');
-- Transactional, reference-only outbox. Never copy user content, assessment questions, or model reasoning.
CREATE FUNCTION lifecycle_emit() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE src text:=TG_TABLE_NAME; k text; t text; u text; s text:=''; r text; c text;
BEGIN
 IF src='learning_events' THEN
   IF NEW.kind NOT IN ('messages','feedback','route_feedback') THEN RETURN NEW; END IF;
   t:=NEW.tenant_id;u:=NEW.user_id;s:=NEW.scope;r:=NEW.id::text;c:=NEW.conversation_id;
   IF NEW.kind='messages' THEN
     IF NOT EXISTS(SELECT FROM messages WHERE id=NEW.message_id AND role='assistant') THEN RETURN NEW; END IF;
     k:='conversation completed';
   ELSE k:='feedback received'; END IF;
 ELSIF src='memories' THEN
   IF NEW.user_id IS NULL OR NEW.scope<>'user' THEN RETURN NEW; END IF;
   IF TG_OP='UPDATE' AND NEW.content IS NOT DISTINCT FROM OLD.content THEN RETURN NEW; END IF;
   t:=NEW.tenant_id;u:=NEW.user_id;r:=NEW.id;k:='memory updated';c:=txid_current()::text;
 ELSIF src='assignments' THEN
   t:=NEW.tenant_id;u:=NEW.user_id;s:=coalesce(NEW.project_id,'');r:=NEW.id;
   k:='assignment '||NEW.status;c:=r||'/'||coalesce(NEW.data->>'revision','0');
 ELSIF src='experiences' THEN
   t:=NEW.tenant_id;u:=NEW.user_id;s:=NEW.scope;r:=NEW.id::text;c:=NEW.event_id::text;k:='experience '||NEW.outcome;
 ELSIF src='learning_reports' THEN
   t:=NEW.tenant_id;u:=NEW.user_id;s:=NEW.scope;r:=NEW.id::text;
   k:=CASE WHEN jsonb_array_length(coalesce(NEW.report->'active','[]'))>0 THEN 'weakness discovered' ELSE 'diagnosis completed' END;
 ELSIF src='academy_studies' THEN
   t:=NEW.tenant_id;u:=NEW.user_id;s:=NEW.scope;r:=NEW.id;k:='study '||NEW.status;
 ELSIF src='academy_attempts' THEN
   SELECT tenant_id,user_id,scope INTO t,u,s FROM academy_studies WHERE id=NEW.study;
   r:=NEW.study||'/'||NEW.ordinal;c:=NEW.study;k:='practice '||NEW.decision;
 ELSIF src='training_datasets' THEN
   t:=NEW.tenant_id;u:=NEW.created_by;r:=NEW.id;k:='dataset ready';
 ELSIF src='training_runs' THEN
   t:=NEW.tenant_id;u:=NEW.created_by;r:=NEW.id;c:=NEW.dataset_id;k:='training '||NEW.status;
 ELSIF src='training_trials' THEN
   SELECT tenant_id,created_by INTO t,u FROM training_runs WHERE id=NEW.run;
   r:=NEW.run;c:=NEW.program;k:='trial '||NEW.stage;
 ELSIF src='evolution_runs' THEN
   t:=NEW.tenant_id;u:=NEW.user_id;r:=NEW.id;c:=NEW.slot;k:='competition '||NEW.state;
 ELSIF src='evolution_events' THEN
   t:=NEW.tenant_id;u:=NEW.user_id;r:=NEW.id::text;c:=NEW.run;k:='evolution '||NEW.kind;
 ELSE RETURN NEW;
 END IF;
 IF EXISTS(SELECT FROM lifecycle_policy WHERE tenant_id=t AND user_id=u AND settings->>'events'='true') THEN
 INSERT INTO lifecycle_events(tenant_id,user_id,scope,kind,origin,ref,correlation)
 VALUES(t,u,s,k,src,r,coalesce(c,r)) ON CONFLICT DO NOTHING;
 END IF;
 RETURN NEW;
END $$;
DO $$ DECLARE src text; BEGIN
 FOREACH src IN ARRAY ARRAY['learning_events','memories','assignments','experiences','learning_reports','academy_studies','academy_attempts','training_datasets','training_runs','training_trials','evolution_runs','evolution_events'] LOOP
 EXECUTE format('CREATE TRIGGER lifecycle_event AFTER INSERT ON %I FOR EACH ROW EXECUTE FUNCTION lifecycle_emit()',src);
 END LOOP;
 FOREACH src IN ARRAY ARRAY['memories','assignments','academy_studies','academy_attempts','training_runs','training_trials','evolution_runs'] LOOP
 EXECUTE format('CREATE TRIGGER lifecycle_transition AFTER UPDATE ON %I FOR EACH ROW WHEN (OLD IS DISTINCT FROM NEW) EXECUTE FUNCTION lifecycle_emit()',src);
 END LOOP;
END $$;
