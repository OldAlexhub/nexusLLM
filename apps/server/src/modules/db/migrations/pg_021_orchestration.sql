CREATE TABLE routing_policies (
 revision BIGSERIAL PRIMARY KEY, tenant_id TEXT NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
 user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE, policy TEXT NOT NULL, created_at TEXT NOT NULL
);
CREATE INDEX routing_policy_owner ON routing_policies(tenant_id,user_id,revision DESC);
CREATE TABLE routing_decisions (
 id TEXT PRIMARY KEY, tenant_id TEXT NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
 user_id TEXT REFERENCES users(id) ON DELETE CASCADE,
 conversation_id TEXT REFERENCES conversations(id) ON DELETE CASCADE,
 agent_id TEXT REFERENCES agents(id) ON DELETE CASCADE, channel TEXT NOT NULL,
 category TEXT NOT NULL, outcome TEXT NOT NULL, verified BOOLEAN NOT NULL,
 decision TEXT NOT NULL, feedback TEXT CHECK(feedback IN ('approval','correction')), created_at TEXT NOT NULL
);
CREATE INDEX routing_history ON routing_decisions(tenant_id,user_id,created_at DESC);
