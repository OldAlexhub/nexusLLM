CREATE TABLE memory_reconciliations (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  project_id TEXT,
  memory_id TEXT NOT NULL REFERENCES memories(id) ON DELETE CASCADE,
  sources TEXT NOT NULL,
  created_at TEXT NOT NULL,
  FOREIGN KEY(project_id,tenant_id,user_id) REFERENCES projects(id,tenant_id,user_id) ON DELETE CASCADE
);
CREATE INDEX memory_reconciliations_owner ON memory_reconciliations(tenant_id,user_id,project_id,created_at);
