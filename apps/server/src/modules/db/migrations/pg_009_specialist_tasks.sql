CREATE UNIQUE INDEX api_keys_tenant_identity ON api_keys(id,tenant_id);
CREATE UNIQUE INDEX agents_tenant_identity ON agents(id,tenant_id);
CREATE UNIQUE INDEX jobs_tenant_identity ON jobs(id,tenant_id);
CREATE TABLE specialist_tasks (
  job_id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL,
  api_key_id TEXT NOT NULL,
  agent_id TEXT NOT NULL,
  agent_version INTEGER NOT NULL,
  slug TEXT NOT NULL,
  request TEXT NOT NULL,
  config TEXT NOT NULL,
  request_sha256 TEXT NOT NULL,
  client_request_id TEXT,
  checkpoint TEXT,
  created_at TEXT NOT NULL,
  FOREIGN KEY(job_id,tenant_id) REFERENCES jobs(id,tenant_id) ON DELETE CASCADE,
  FOREIGN KEY(api_key_id,tenant_id) REFERENCES api_keys(id,tenant_id),
  FOREIGN KEY(agent_id,tenant_id) REFERENCES agents(id,tenant_id),
  FOREIGN KEY(agent_id,agent_version) REFERENCES agent_versions(agent_id,version),
  UNIQUE(api_key_id,client_request_id)
);
CREATE INDEX specialist_tasks_owner ON specialist_tasks(tenant_id,api_key_id,agent_id,created_at);
