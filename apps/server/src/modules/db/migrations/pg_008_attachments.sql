CREATE UNIQUE INDEX conversations_owner_identity ON conversations(id,tenant_id,user_id);
CREATE TABLE conversation_attachments (
 id TEXT PRIMARY KEY,
 conversation_id TEXT NOT NULL,
 tenant_id TEXT NOT NULL,
 user_id TEXT NOT NULL,
 filename TEXT NOT NULL,
 sha256 TEXT NOT NULL,
 size_bytes INTEGER NOT NULL CHECK(size_bytes>0 AND size_bytes<=5242880),
 content BYTEA NOT NULL,
 extracted_text TEXT NOT NULL,
 format TEXT NOT NULL,
 created_at TEXT NOT NULL,
 UNIQUE(conversation_id,sha256),
 FOREIGN KEY(conversation_id,tenant_id,user_id) REFERENCES conversations(id,tenant_id,user_id) ON DELETE CASCADE
);
CREATE INDEX conversation_attachments_owner ON conversation_attachments(tenant_id,user_id,conversation_id);
