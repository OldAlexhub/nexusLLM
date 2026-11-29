
    CREATE TABLE knowledge_bases (
      id TEXT PRIMARY KEY,
      tenant_id TEXT NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
      name TEXT NOT NULL,
      description TEXT NOT NULL DEFAULT '',
      embedding_model_id TEXT,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE documents (
      id TEXT PRIMARY KEY,
      kb_id TEXT NOT NULL REFERENCES knowledge_bases(id) ON DELETE CASCADE,
      tenant_id TEXT NOT NULL,
      title TEXT NOT NULL,
      filename TEXT NOT NULL,
      mime TEXT NOT NULL,
      size INTEGER NOT NULL,
      sha256 TEXT NOT NULL,
      version INTEGER NOT NULL DEFAULT 1,
      lineage_id TEXT NOT NULL,                      -- same for every version of one document
      status TEXT NOT NULL,                          -- pending | indexed | failed | superseded
      error TEXT,
      storage_path TEXT NOT NULL,
      chunk_count INTEGER NOT NULL DEFAULT 0,
      embedded INTEGER NOT NULL DEFAULT 0,
      expires_at TEXT,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
    CREATE INDEX documents_kb ON documents(kb_id, status);

    CREATE TABLE chunks (
      id TEXT PRIMARY KEY,
      document_id TEXT NOT NULL REFERENCES documents(id) ON DELETE CASCADE,
      kb_id TEXT NOT NULL,
      tenant_id TEXT NOT NULL,
      ord INTEGER NOT NULL,
      heading TEXT NOT NULL DEFAULT '',
      text TEXT NOT NULL,
      embedding BYTEA,
      embedding_model_id TEXT
    );
    CREATE INDEX chunks_kb ON chunks(kb_id);
    CREATE INDEX chunks_doc ON chunks(document_id, ord);

    CREATE TABLE memories (
      id TEXT PRIMARY KEY,
      tenant_id TEXT NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
      scope TEXT NOT NULL,                           -- user | agent | customer | organization
      user_id TEXT,
      agent_id TEXT,
      customer_ref TEXT,
      kind TEXT NOT NULL DEFAULT 'semantic',         -- semantic | episodic | procedural | preference
      content TEXT NOT NULL,
      source TEXT NOT NULL,                          -- user_stated | owner_entered | approved_correction | api
      confidence DOUBLE PRECISION NOT NULL DEFAULT 1.0,
      status TEXT NOT NULL DEFAULT 'active',         -- active | archived
      importance DOUBLE PRECISION NOT NULL DEFAULT 0.5,
      valid_until TEXT,
      embedding BYTEA,
      embedding_model_id TEXT,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
    CREATE INDEX memories_scope ON memories(tenant_id, scope, status);

    CREATE TABLE agents (
      id TEXT PRIMARY KEY,
      tenant_id TEXT NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
      slug TEXT NOT NULL UNIQUE,
      name TEXT NOT NULL,
      description TEXT NOT NULL DEFAULT '',
      template TEXT NOT NULL DEFAULT 'custom',
      status TEXT NOT NULL DEFAULT 'draft',          -- draft | published | archived
      draft TEXT NOT NULL,                           -- working configuration (JSON)
      published_version INTEGER,
      created_by TEXT,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
    CREATE INDEX agents_tenant ON agents(tenant_id);

    CREATE TABLE agent_versions (
      agent_id TEXT NOT NULL REFERENCES agents(id) ON DELETE CASCADE,
      version INTEGER NOT NULL,
      config TEXT NOT NULL,
      note TEXT NOT NULL DEFAULT '',
      created_by TEXT,
      created_at TEXT NOT NULL,
      PRIMARY KEY (agent_id, version)
    );

    CREATE TABLE feedback (
      id TEXT PRIMARY KEY,
      tenant_id TEXT NOT NULL,
      agent_id TEXT,
      message_id TEXT,
      rating INTEGER,
      correction TEXT,
      status TEXT NOT NULL DEFAULT 'pending',        -- pending | approved_knowledge | approved_training | rejected
      created_by TEXT,
      created_at TEXT NOT NULL
    );
    
ALTER TABLE chunks ADD COLUMN search_vector tsvector GENERATED ALWAYS AS (to_tsvector('simple', heading || ' ' || text)) STORED;
CREATE INDEX chunks_search ON chunks USING GIN (search_vector);
ALTER TABLE memories ADD COLUMN search_vector tsvector GENERATED ALWAYS AS (to_tsvector('simple', content)) STORED;
CREATE INDEX memories_search ON memories USING GIN (search_vector);
