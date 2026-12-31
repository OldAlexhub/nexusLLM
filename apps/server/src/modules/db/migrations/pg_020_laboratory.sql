ALTER TABLE evaluation_suites ADD COLUMN lab_pack TEXT, ADD COLUMN revision INTEGER;
CREATE UNIQUE INDEX laboratory_revision ON evaluation_suites(tenant_id,created_by,lab_pack,revision) WHERE revision IS NOT NULL;
ALTER TABLE evaluation_runs ADD COLUMN lab_config TEXT, ADD COLUMN lab_summary TEXT,
 DROP CONSTRAINT evaluation_runs_status_check,
 ADD CHECK(status IN ('queued','running','paused','succeeded','cancelled','failed'));
CREATE TABLE evaluation_observations (
 run_id TEXT NOT NULL REFERENCES evaluation_runs(id),
 target_index INTEGER NOT NULL, case_index INTEGER NOT NULL, trial INTEGER NOT NULL, attempt INTEGER NOT NULL,
 payload TEXT NOT NULL, created_at TEXT NOT NULL,
 PRIMARY KEY(run_id,target_index,case_index,trial,attempt)
);
CREATE TABLE evaluation_reviews (
 id BIGSERIAL PRIMARY KEY, run_id TEXT NOT NULL, target_index INTEGER NOT NULL, case_index INTEGER NOT NULL,
 trial INTEGER NOT NULL, attempt INTEGER NOT NULL, reviewer TEXT NOT NULL REFERENCES users(id),
 score DOUBLE PRECISION NOT NULL CHECK(score BETWEEN 0 AND 1), note TEXT NOT NULL, created_at TEXT NOT NULL,
 FOREIGN KEY(run_id,target_index,case_index,trial,attempt) REFERENCES evaluation_observations
);
CREATE INDEX laboratory_reviews ON evaluation_reviews(run_id,id);
