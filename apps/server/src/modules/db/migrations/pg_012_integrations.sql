CREATE TABLE http_integrations (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL REFERENCES tenants(id),
  created_by TEXT NOT NULL REFERENCES users(id),
  name TEXT NOT NULL,
  description TEXT NOT NULL,
  endpoint TEXT NOT NULL,
  query_keys TEXT NOT NULL DEFAULT '[]',
  credential TEXT,
  enabled INTEGER NOT NULL DEFAULT 1 CHECK(enabled IN (0,1)),
  created_at TEXT NOT NULL,
  revoked_at TEXT
);
CREATE INDEX http_integrations_owner ON http_integrations(tenant_id,created_by,created_at);
