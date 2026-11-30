-- Additive: old projects, specialist versions and conversations remain valid.
ALTER TABLE projects ADD COLUMN agent_id TEXT REFERENCES agents(id);
ALTER TABLE projects ADD COLUMN knowledge_base_id TEXT REFERENCES knowledge_bases(id);
ALTER TABLE projects ADD COLUMN template_id TEXT NOT NULL DEFAULT 'custom';
ALTER TABLE projects ADD COLUMN configuration TEXT NOT NULL DEFAULT '{}';
CREATE INDEX projects_agent ON projects(agent_id, tenant_id);

CREATE TABLE project_templates (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  configuration TEXT NOT NULL,
  created_at TEXT NOT NULL
);

CREATE TABLE skill_settings (
  tenant_id TEXT NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  configuration TEXT NOT NULL DEFAULT '{}',
  updated_at TEXT NOT NULL,
  PRIMARY KEY (tenant_id,user_id)
);
CREATE TABLE skill_runs (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  user_id TEXT REFERENCES users(id) ON DELETE CASCADE,
  agent_id TEXT REFERENCES agents(id) ON DELETE CASCADE,
  skill_id TEXT NOT NULL,
  status TEXT NOT NULL,
  summary TEXT NOT NULL DEFAULT '',
  error TEXT,
  created_at TEXT NOT NULL,
  completed_at TEXT
);
CREATE INDEX skill_runs_owner ON skill_runs(tenant_id,user_id,created_at);
CREATE TABLE reminders (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  title TEXT NOT NULL,
  due_at TEXT NOT NULL,
  dismissed_at TEXT,
  created_at TEXT NOT NULL
);
CREATE INDEX reminders_owner ON reminders(tenant_id,user_id,due_at);
CREATE TABLE generated_files (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  user_id TEXT REFERENCES users(id) ON DELETE CASCADE,
  api_key_id TEXT REFERENCES api_keys(id) ON DELETE CASCADE,
  conversation_id TEXT REFERENCES conversations(id) ON DELETE CASCADE,
  filename TEXT NOT NULL,
  mime TEXT NOT NULL,
  content BYTEA NOT NULL,
  sha256 TEXT NOT NULL,
  created_at TEXT NOT NULL,
  CHECK ((user_id IS NOT NULL) <> (api_key_id IS NOT NULL)),
  CHECK (octet_length(content) <= 10485760)
);
