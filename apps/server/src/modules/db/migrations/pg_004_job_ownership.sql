ALTER TABLE jobs ADD COLUMN run_owner TEXT;
CREATE INDEX jobs_claims ON jobs (status, type, created_at);
