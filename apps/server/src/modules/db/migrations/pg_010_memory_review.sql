ALTER TABLE memories ADD COLUMN project_id TEXT;
ALTER TABLE memories ADD COLUMN fact_key TEXT;
ALTER TABLE memories ADD COLUMN fact_value TEXT;
ALTER TABLE memories ADD CONSTRAINT memory_project_owner FOREIGN KEY(project_id,tenant_id,user_id)
  REFERENCES projects(id,tenant_id,user_id) ON DELETE CASCADE;
ALTER TABLE memories ADD CONSTRAINT memory_project_scope CHECK (
  (scope='project' AND project_id IS NOT NULL AND user_id IS NOT NULL) OR
  (scope<>'project' AND project_id IS NULL)
);
CREATE INDEX memory_facts_scope ON memories(tenant_id,scope,user_id,project_id,fact_key) WHERE status='active';

CREATE TABLE memory_preferences (
  tenant_id TEXT NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  auto_suggest BOOLEAN NOT NULL DEFAULT FALSE,
  PRIMARY KEY(tenant_id,user_id)
);
CREATE UNIQUE INDEX messages_owned_source ON messages(id,conversation_id,tenant_id);
CREATE TABLE memory_suggestions (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL,
  user_id TEXT NOT NULL,
  project_id TEXT,
  conversation_id TEXT NOT NULL,
  message_id TEXT NOT NULL,
  fact_key TEXT NOT NULL,
  fact_value TEXT NOT NULL,
  content TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending' CHECK(status IN ('pending','approved','rejected')),
  memory_id TEXT REFERENCES memories(id) ON DELETE CASCADE,
  created_at TEXT NOT NULL,
  decided_at TEXT,
  FOREIGN KEY(conversation_id,tenant_id,user_id) REFERENCES conversations(id,tenant_id,user_id) ON DELETE CASCADE,
  FOREIGN KEY(message_id,conversation_id,tenant_id) REFERENCES messages(id,conversation_id,tenant_id) ON DELETE CASCADE,
  FOREIGN KEY(project_id,tenant_id,user_id) REFERENCES projects(id,tenant_id,user_id) ON DELETE CASCADE,
  UNIQUE(message_id,fact_key)
);
CREATE INDEX memory_suggestions_owner ON memory_suggestions(tenant_id,user_id,status,created_at);
