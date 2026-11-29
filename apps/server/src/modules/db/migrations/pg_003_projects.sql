CREATE TABLE projects (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  instructions TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  UNIQUE (id, tenant_id, user_id)
);
ALTER TABLE conversations ADD COLUMN project_id TEXT;
ALTER TABLE conversations ADD CONSTRAINT conversation_project_owner
  FOREIGN KEY (project_id, tenant_id, user_id) REFERENCES projects(id, tenant_id, user_id);
CREATE INDEX conversations_project ON conversations(project_id, tenant_id, user_id);
