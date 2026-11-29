CREATE TABLE evaluation_suites (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL REFERENCES tenants(id),
  created_by TEXT NOT NULL REFERENCES users(id),
  name TEXT NOT NULL,
  cases TEXT NOT NULL,
  sha256 TEXT NOT NULL,
  created_at TEXT NOT NULL,
  UNIQUE(id,tenant_id,created_by)
);
CREATE TABLE evaluation_runs (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL REFERENCES tenants(id),
  created_by TEXT NOT NULL REFERENCES users(id),
  suite_id TEXT NOT NULL,
  targets TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'queued' CHECK(status IN ('queued','running','succeeded','cancelled','failed')),
  job_id TEXT REFERENCES jobs(id),
  results TEXT NOT NULL DEFAULT '[]',
  error TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  FOREIGN KEY(suite_id,tenant_id,created_by) REFERENCES evaluation_suites(id,tenant_id,created_by)
);
CREATE UNIQUE INDEX evaluation_one_active ON evaluation_runs(tenant_id,created_by) WHERE status IN ('queued','running');
CREATE INDEX evaluation_owner ON evaluation_runs(tenant_id,created_by,created_at);
