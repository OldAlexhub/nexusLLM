-- Existing documents become searchable by title without re-upload or weight training.
CREATE INDEX documents_title_search ON documents USING GIN (to_tsvector('simple', title));
