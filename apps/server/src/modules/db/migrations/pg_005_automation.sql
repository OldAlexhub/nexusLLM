CREATE TABLE workflows (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL REFERENCES tenants(id),
  created_by TEXT NOT NULL REFERENCES users(id),
  name TEXT NOT NULL,
  configuration TEXT NOT NULL,
  interval_minutes INTEGER CHECK(interval_minutes >= 5),
  next_run_at BIGINT,
  enabled INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX workflows_due ON workflows(enabled, next_run_at);
CREATE TABLE agent_runs (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL REFERENCES tenants(id),
  created_by TEXT NOT NULL REFERENCES users(id),
  workflow_id TEXT REFERENCES workflows(id) ON DELETE SET NULL,
  configuration TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'queued',
  job_id TEXT REFERENCES jobs(id),
  output TEXT NOT NULL DEFAULT '',
  error TEXT,
  tokens_used INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX agent_runs_tenant ON agent_runs(tenant_id, created_at);
CREATE TABLE agent_steps (
  run_id TEXT NOT NULL REFERENCES agent_runs(id) ON DELETE CASCADE,
  ordinal INTEGER NOT NULL,
  action TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending',
  result TEXT,
  approved_by TEXT REFERENCES users(id),
  created_at TEXT NOT NULL,
  completed_at TEXT,
  PRIMARY KEY(run_id,ordinal)
);
