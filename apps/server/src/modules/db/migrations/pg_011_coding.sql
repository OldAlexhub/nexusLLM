CREATE TABLE coding_repositories (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL,
  user_id TEXT NOT NULL,
  project_id TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  source_sha256 TEXT NOT NULL,
  revision INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  FOREIGN KEY(project_id,tenant_id,user_id) REFERENCES projects(id,tenant_id,user_id) ON DELETE CASCADE,
  UNIQUE(id,tenant_id,user_id)
);
CREATE TABLE coding_files (
  repository_id TEXT NOT NULL REFERENCES coding_repositories(id) ON DELETE CASCADE,
  path TEXT NOT NULL,
  content TEXT NOT NULL,
  sha256 TEXT NOT NULL,
  language TEXT NOT NULL,
  symbols TEXT NOT NULL,
  imports TEXT NOT NULL,
  diagnostics TEXT NOT NULL,
  PRIMARY KEY(repository_id,path)
);
CREATE UNIQUE INDEX coding_path_case ON coding_files(repository_id,lower(path));
CREATE TABLE coding_changes (
  id TEXT PRIMARY KEY,
  repository_id TEXT NOT NULL,
  tenant_id TEXT NOT NULL,
  user_id TEXT NOT NULL,
  base_revision INTEGER NOT NULL,
  job_id TEXT UNIQUE REFERENCES jobs(id) ON DELETE SET NULL,
  instruction TEXT NOT NULL,
  edits TEXT NOT NULL,
  diff TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending' CHECK(status IN ('pending','applied','rejected')),
  created_at TEXT NOT NULL,
  decided_at TEXT,
  FOREIGN KEY(repository_id,tenant_id,user_id) REFERENCES coding_repositories(id,tenant_id,user_id) ON DELETE CASCADE
);
CREATE INDEX coding_changes_owner ON coding_changes(repository_id,created_at);
