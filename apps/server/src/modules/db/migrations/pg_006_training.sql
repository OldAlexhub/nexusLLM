CREATE TABLE training_datasets (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL REFERENCES tenants(id),
  created_by TEXT NOT NULL REFERENCES users(id),
  name TEXT NOT NULL,
  storage_path TEXT NOT NULL,
  sha256 TEXT NOT NULL,
  train_examples INTEGER NOT NULL,
  validation_examples INTEGER NOT NULL,
  created_at TEXT NOT NULL
);
CREATE INDEX training_datasets_owner ON training_datasets(tenant_id,created_by,created_at);
CREATE UNIQUE INDEX training_datasets_tenant ON training_datasets(id,tenant_id,created_by);
CREATE TABLE training_runs (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL REFERENCES tenants(id),
  created_by TEXT NOT NULL REFERENCES users(id),
  dataset_id TEXT NOT NULL REFERENCES training_datasets(id),
  base_model_id TEXT NOT NULL REFERENCES models(id),
  name TEXT NOT NULL,
  configuration TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'queued' CHECK (status IN ('queued','running','cancelled','failed','trained','approved')),
  job_id TEXT REFERENCES jobs(id),
  storage_path TEXT NOT NULL,
  adapter_sha256 TEXT,
  metrics TEXT,
  error TEXT,
  approved_by TEXT REFERENCES users(id),
  approved_at TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  FOREIGN KEY (dataset_id,tenant_id,created_by) REFERENCES training_datasets(id,tenant_id,created_by)
);
CREATE INDEX training_runs_owner ON training_runs(tenant_id,created_by,created_at);
CREATE UNIQUE INDEX training_runs_one_active ON training_runs(tenant_id) WHERE status IN ('queued','running');
