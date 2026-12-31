-- No existing defaults, roles, adapter approvals or evaluation records change.
CREATE TABLE evolution_policy(
 tenant_id text REFERENCES tenants,user_id text REFERENCES users,revision int NOT NULL,settings jsonb NOT NULL,
 reason text NOT NULL,at bigint NOT NULL, PRIMARY KEY(tenant_id,user_id,revision)
);
CREATE TABLE evolution_panels(
 id text PRIMARY KEY,tenant_id text NOT NULL REFERENCES tenants,user_id text NOT NULL REFERENCES users,
 label text NOT NULL,category text NOT NULL,hash text NOT NULL,items jsonb NOT NULL,at bigint NOT NULL,
 UNIQUE(tenant_id,hash)
);
CREATE TABLE evolution_runs(
 id text PRIMARY KEY,tenant_id text NOT NULL REFERENCES tenants,user_id text NOT NULL REFERENCES users,
 slot text NOT NULL,version int NOT NULL,revision int NOT NULL,plan jsonb NOT NULL,hash text NOT NULL,
 state text NOT NULL,job text,report jsonb,error text,at bigint NOT NULL,updated bigint NOT NULL,
 FOREIGN KEY(tenant_id,user_id,revision) REFERENCES evolution_policy
);
CREATE INDEX evolution_recent ON evolution_runs(tenant_id,user_id,updated DESC);
CREATE TABLE evolution_exposures(
 tenant_id text REFERENCES tenants,fingerprint text,run text NOT NULL REFERENCES evolution_runs,at bigint NOT NULL,
 PRIMARY KEY(tenant_id,fingerprint)
);
CREATE TABLE evolution_samples(
 run text REFERENCES evolution_runs,arm int,position int,trial int,measurement jsonb NOT NULL,
 PRIMARY KEY(run,arm,position,trial)
);
CREATE TABLE evolution_generations(
 id text PRIMARY KEY,slot text NOT NULL,run text NOT NULL REFERENCES evolution_runs,arm int NOT NULL,
 parent text REFERENCES evolution_generations,artifact text NOT NULL,at bigint NOT NULL,method text NOT NULL,
 UNIQUE(run)
);
CREATE TABLE evolution_slots(
 slot text PRIMARY KEY,tenant_id text NOT NULL,user_id text NOT NULL,scope text NOT NULL,category text NOT NULL,
 version int NOT NULL,generation text REFERENCES evolution_generations,stage int NOT NULL,state text NOT NULL,
 since bigint NOT NULL,rollback_at bigint, cooldown bigint NOT NULL DEFAULT 0
);
CREATE INDEX evolution_scope ON evolution_slots(tenant_id,scope,category);
CREATE TABLE evolution_events(
 id bigserial PRIMARY KEY,tenant_id text NOT NULL,user_id text NOT NULL,at bigint NOT NULL,kind text NOT NULL,
 run text REFERENCES evolution_runs, generation text REFERENCES evolution_generations,details jsonb NOT NULL
);
CREATE INDEX evolution_audit ON evolution_events(tenant_id,user_id,at DESC);
CREATE TABLE evolution_health(
 generation text REFERENCES evolution_generations,request text,at bigint NOT NULL,stage int NOT NULL,
 kind text NOT NULL,ms integer NOT NULL,category text NOT NULL,PRIMARY KEY(generation,request)
);
CREATE INDEX evolution_window ON evolution_health(generation,stage,at);
CREATE TABLE evolution_bindings(
 slot text,conversation text,generation text REFERENCES evolution_generations,at bigint NOT NULL,PRIMARY KEY(slot,conversation)
);
CREATE TABLE evolution_schedules(
 id text PRIMARY KEY,tenant_id text NOT NULL,user_id text NOT NULL,spec jsonb NOT NULL,
 due bigint NOT NULL,last_hash text,enabled boolean NOT NULL,note text NOT NULL
);
CREATE INDEX evolution_due ON evolution_schedules(due) WHERE enabled;
CREATE FUNCTION evolution_immutable() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN RAISE EXCEPTION 'Immutable evolution evidence'; END $$;
DO $$ DECLARE table_name text; BEGIN
 FOREACH table_name IN ARRAY ARRAY['evolution_policy','evolution_panels','evolution_samples','evolution_exposures','evolution_generations','evolution_events','evolution_health'] LOOP
 EXECUTE format('CREATE TRIGGER immutable BEFORE UPDATE OR DELETE ON %I FOR EACH ROW EXECUTE FUNCTION evolution_immutable()',table_name);
 END LOOP;
END $$;
CREATE FUNCTION evolution_freeze() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF OLD.plan IS DISTINCT FROM NEW.plan OR OLD.hash<>NEW.hash OR OLD.revision<>NEW.revision OR OLD.slot<>NEW.slot OR OLD.version<>NEW.version OR OLD.tenant_id<>NEW.tenant_id OR OLD.user_id<>NEW.user_id OR
 (OLD.report IS NOT NULL AND OLD.report IS DISTINCT FROM NEW.report) THEN
 RAISE EXCEPTION 'Frozen competition cannot be rewritten';
 END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER frozen BEFORE UPDATE ON evolution_runs FOR EACH ROW EXECUTE FUNCTION evolution_freeze();
