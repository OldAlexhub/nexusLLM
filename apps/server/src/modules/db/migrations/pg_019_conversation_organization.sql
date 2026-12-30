ALTER TABLE conversations ADD COLUMN folder text NOT NULL DEFAULT '';
ALTER TABLE conversations ADD COLUMN pinned boolean NOT NULL DEFAULT false;
CREATE INDEX conversations_organized ON conversations (tenant_id, user_id, folder, pinned DESC, updated_at DESC) WHERE source = 'studio';
