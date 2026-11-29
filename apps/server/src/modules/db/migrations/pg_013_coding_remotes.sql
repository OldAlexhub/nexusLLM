CREATE TABLE coding_remotes (
  repository_id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL,
  user_id TEXT NOT NULL,
  owner TEXT NOT NULL,
  name TEXT NOT NULL,
  branch TEXT NOT NULL,
  base_commit TEXT NOT NULL,
  tree_entries TEXT NOT NULL,
  baseline TEXT NOT NULL,
  credential TEXT,
  created_at TEXT NOT NULL,
  FOREIGN KEY(repository_id,tenant_id,user_id) REFERENCES coding_repositories(id,tenant_id,user_id) ON DELETE CASCADE
);
