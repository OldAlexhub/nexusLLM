
    CREATE TABLE settings (key TEXT PRIMARY KEY, value TEXT NOT NULL, updated_at TEXT NOT NULL);

    CREATE TABLE tenants (
      id TEXT PRIMARY KEY,
      slug TEXT NOT NULL UNIQUE,
      name TEXT NOT NULL,
      kind TEXT NOT NULL DEFAULT 'client',          -- 'owner' (the platform owner's workspace) | 'client'
      status TEXT NOT NULL DEFAULT 'active',
      limits TEXT NOT NULL DEFAULT '{}',
      created_at TEXT NOT NULL
    );

    CREATE TABLE users (
      id TEXT PRIMARY KEY,
      username TEXT NOT NULL UNIQUE,
      display_name TEXT NOT NULL,
      password_hash TEXT NOT NULL,
      platform_role TEXT,                            -- 'owner' | 'admin' | NULL
      totp_secret TEXT,                              -- encrypted
      totp_enabled INTEGER NOT NULL DEFAULT 0,
      status TEXT NOT NULL DEFAULT 'active',
      created_at TEXT NOT NULL,
      last_login_at TEXT
    );

    CREATE TABLE memberships (
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      tenant_id TEXT NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
      role TEXT NOT NULL,
      created_at TEXT NOT NULL,
      PRIMARY KEY (user_id, tenant_id)
    );

    CREATE TABLE sessions (
      id TEXT PRIMARY KEY,                           -- sha256 of the cookie token
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      tenant_id TEXT REFERENCES tenants(id) ON DELETE SET NULL,
      mfa INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL,
      expires_at TEXT NOT NULL,
      last_seen_at TEXT NOT NULL,
      ip TEXT,
      user_agent TEXT
    );
    CREATE INDEX sessions_user ON sessions(user_id);

    CREATE TABLE audit_log (
      seq BIGSERIAL PRIMARY KEY,
      at TEXT NOT NULL,
      actor_type TEXT NOT NULL,                      -- user | api_key | system
      actor_id TEXT,
      actor_name TEXT,
      tenant_id TEXT,
      action TEXT NOT NULL,
      target_type TEXT,
      target_id TEXT,
      details TEXT NOT NULL DEFAULT '{}',
      ip TEXT,
      prev_hash TEXT NOT NULL,
      hash TEXT NOT NULL
    );
    CREATE INDEX audit_tenant ON audit_log(tenant_id, seq);

    CREATE TABLE leases (name TEXT PRIMARY KEY, owner TEXT NOT NULL, expires_at BIGINT NOT NULL);

    CREATE TABLE jobs (
      id TEXT PRIMARY KEY,
      type TEXT NOT NULL,
      tenant_id TEXT,
      status TEXT NOT NULL,                          -- queued | running | succeeded | failed | cancelled
      title TEXT NOT NULL,
      payload TEXT NOT NULL DEFAULT '{}',
      progress TEXT NOT NULL DEFAULT '{}',
      result TEXT,
      error TEXT,
      attempts INTEGER NOT NULL DEFAULT 0,
      cancel_requested INTEGER NOT NULL DEFAULT 0,
      created_by TEXT,
      created_at TEXT NOT NULL,
      started_at TEXT,
      finished_at TEXT,
      heartbeat_at TEXT
    );
    CREATE INDEX jobs_status ON jobs(status, created_at);

    CREATE TABLE models (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      kind TEXT NOT NULL,                            -- chat | embedding
      file_path TEXT NOT NULL,
      file_size BIGINT NOT NULL,
      sha256 TEXT,
      catalog_id TEXT,
      source TEXT NOT NULL DEFAULT '{}',
      license TEXT,
      license_verified INTEGER NOT NULL DEFAULT 0,
      metadata TEXT NOT NULL DEFAULT '{}',
      capabilities TEXT NOT NULL DEFAULT '[]',
      status TEXT NOT NULL DEFAULT 'installed',
      enabled INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL
    );

    CREATE TABLE conversations (
      id TEXT PRIMARY KEY,
      tenant_id TEXT NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
      user_id TEXT REFERENCES users(id) ON DELETE SET NULL,
      agent_id TEXT,
      title TEXT NOT NULL,
      profile TEXT NOT NULL DEFAULT 'balanced',
      source TEXT NOT NULL DEFAULT 'studio',         -- studio | api
      external_id TEXT,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
    CREATE INDEX conversations_owner ON conversations(tenant_id, user_id, updated_at);

    CREATE TABLE messages (
      id TEXT PRIMARY KEY,
      conversation_id TEXT NOT NULL REFERENCES conversations(id) ON DELETE CASCADE,
      tenant_id TEXT NOT NULL,
      parent_id TEXT,
      role TEXT NOT NULL,                            -- system | user | assistant
      content TEXT NOT NULL,
      model TEXT,
      status TEXT NOT NULL DEFAULT 'complete',       -- complete | cancelled | failed
      usage TEXT,
      meta TEXT NOT NULL DEFAULT '{}',
      created_at TEXT NOT NULL
    );
    CREATE INDEX messages_conversation ON messages(conversation_id, created_at);

    CREATE TABLE api_keys (
      id TEXT PRIMARY KEY,
      tenant_id TEXT NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
      name TEXT NOT NULL,
      prefix TEXT NOT NULL,
      digest TEXT NOT NULL UNIQUE,
      scopes TEXT NOT NULL DEFAULT '[]',
      agent_ids TEXT NOT NULL DEFAULT '[]',          -- empty = no agent restriction within the tenant
      rate_limit_per_minute INTEGER NOT NULL DEFAULT 60,
      expires_at TEXT,
      created_by TEXT,
      created_at TEXT NOT NULL,
      last_used_at TEXT,
      revoked_at TEXT
    );

    CREATE TABLE usage_events (
      id BIGSERIAL PRIMARY KEY,
      at TEXT NOT NULL,
      tenant_id TEXT NOT NULL,
      api_key_id TEXT,
      user_id TEXT,
      agent_id TEXT,
      model TEXT,
      endpoint TEXT NOT NULL,
      status INTEGER NOT NULL,
      prompt_tokens INTEGER NOT NULL DEFAULT 0,
      completion_tokens INTEGER NOT NULL DEFAULT 0,
      latency_ms INTEGER NOT NULL DEFAULT 0,
      ttft_ms INTEGER
    );
    CREATE INDEX usage_tenant_at ON usage_events(tenant_id, at);
    CREATE INDEX usage_key_at ON usage_events(api_key_id, at);
    
CREATE UNIQUE INDEX users_username_folded ON users (lower(username));
ALTER TABLE messages ADD COLUMN ordinal BIGSERIAL;
ALTER TABLE messages ADD COLUMN search_vector tsvector GENERATED ALWAYS AS (to_tsvector('simple', content)) STORED;
CREATE INDEX messages_search ON messages USING GIN (search_vector);
