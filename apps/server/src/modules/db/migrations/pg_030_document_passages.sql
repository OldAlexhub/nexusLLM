-- Non-overlapping source passages for named-document answers.
-- Unlike the smaller retrieval chunks these preserve continuous page quotations.
CREATE TABLE document_passages (
  document_id TEXT NOT NULL REFERENCES documents(id) ON DELETE CASCADE,
  version INTEGER NOT NULL,
  source_sha256 TEXT NOT NULL,
  ord INTEGER NOT NULL,
  heading TEXT NOT NULL,
  body TEXT NOT NULL,
  PRIMARY KEY (document_id, ord)
);
