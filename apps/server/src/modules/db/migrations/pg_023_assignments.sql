CREATE TABLE assignment_settings (
 tenant_id text REFERENCES tenants ON DELETE CASCADE, user_id text REFERENCES users ON DELETE CASCADE,
 scope text NOT NULL, policy jsonb NOT NULL, PRIMARY KEY(tenant_id,user_id,scope)
);
CREATE TABLE assignment_series (
 id text PRIMARY KEY, tenant_id text NOT NULL REFERENCES tenants ON DELETE CASCADE,
 user_id text NOT NULL REFERENCES users ON DELETE CASCADE, project_id text REFERENCES projects ON DELETE CASCADE,
 state text NOT NULL, next_at bigint NOT NULL, config jsonb NOT NULL, spec jsonb NOT NULL
);
CREATE INDEX series_due ON assignment_series(next_at) WHERE state='active';
CREATE TABLE assignments (
 id text PRIMARY KEY,tenant_id text NOT NULL REFERENCES tenants ON DELETE CASCADE,
 user_id text NOT NULL REFERENCES users ON DELETE CASCADE, project_id text REFERENCES projects ON DELETE CASCADE,
 conversation_id text REFERENCES conversations ON DELETE CASCADE,
 series_id text REFERENCES assignment_series ON DELETE CASCADE, slot bigint,
 status text NOT NULL,priority int NOT NULL, next_at bigint, deadline bigint,
 job_id text REFERENCES jobs ON DELETE SET NULL, created_at bigint NOT NULL, updated_at bigint NOT NULL,
 data jsonb NOT NULL, UNIQUE(series_id,slot)
);
CREATE INDEX task_due ON assignments(next_at) WHERE next_at IS NOT NULL;
CREATE INDEX task_owner ON assignments(tenant_id,user_id,updated_at DESC);
CREATE TABLE assignment_events (
 seq bigserial PRIMARY KEY,task_id text NOT NULL REFERENCES assignments ON DELETE CASCADE,
 at bigint NOT NULL, revision int NOT NULL, status text NOT NULL, event text NOT NULL, detail jsonb NOT NULL
);
CREATE INDEX task_log ON assignment_events(task_id,seq);
CREATE TABLE assignment_artifacts (
 id text PRIMARY KEY,task_id text NOT NULL REFERENCES assignments ON DELETE CASCADE,
 node text NOT NULL,revision int NOT NULL,name text NOT NULL,mime text NOT NULL,
 bytes bytea NOT NULL,sha text NOT NULL,created_at bigint NOT NULL, sources jsonb NOT NULL,
 UNIQUE(task_id,node,revision,name)
);
CREATE TABLE assignment_receipts (
 task_id text REFERENCES assignments ON DELETE CASCADE, fingerprint text NOT NULL,
 at bigint NOT NULL, target text NOT NULL, body text NOT NULL, PRIMARY KEY(task_id,fingerprint)
);
CREATE TABLE assignment_experiences (
 task_id text PRIMARY KEY REFERENCES assignments ON DELETE CASCADE, evidence jsonb NOT NULL, feedback text
);
CREATE TABLE assignment_briefings (
 tenant_id text REFERENCES tenants ON DELETE CASCADE,user_id text REFERENCES users ON DELETE CASCADE,
 day text NOT NULL, at bigint NOT NULL, report jsonb NOT NULL, PRIMARY KEY(tenant_id,user_id,day)
);
