CREATE TABLE mcp_servers (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL REFERENCES tenants(id),
  created_by TEXT NOT NULL REFERENCES users(id),
  name TEXT NOT NULL,
  endpoint TEXT NOT NULL,
  credential TEXT,
  enabled INTEGER NOT NULL DEFAULT 1 CHECK(enabled IN (0,1)),
  created_at TEXT NOT NULL,
  revoked_at TEXT
);
CREATE INDEX mcp_servers_owner ON mcp_servers(tenant_id,created_by);
CREATE TABLE mcp_tools (
  id TEXT PRIMARY KEY,
  server_id TEXT NOT NULL REFERENCES mcp_servers(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  definition TEXT NOT NULL,
  definition_hash TEXT NOT NULL,
  supported INTEGER NOT NULL CHECK(supported IN (0,1)),
  approved INTEGER NOT NULL DEFAULT 0 CHECK(approved IN (0,1)),
  UNIQUE(server_id,name)
);
