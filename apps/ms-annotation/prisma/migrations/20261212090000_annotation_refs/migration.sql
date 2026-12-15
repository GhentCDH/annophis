-- Members of relations (from/to) and chains (member, ordered): the platform's edge table.
CREATE TABLE annotation_ref (
  annotation_id      uuid    NOT NULL REFERENCES annotation (id) ON DELETE CASCADE,
  role               text    NOT NULL CHECK (role IN ('from', 'to', 'member')),
  ordinal            integer NOT NULL CHECK (ordinal >= 0),
  ref_annotation_id  uuid    NOT NULL REFERENCES annotation (id),   -- no cascade: deleting a referenced annotation is blocked (D29)
  PRIMARY KEY (annotation_id, role, ordinal),
  CHECK (role = 'member' OR ordinal = 0),
  CHECK (annotation_id <> ref_annotation_id)
);
-- Reverse lookups (what points at X, chains of X, the document read) from the index alone.
CREATE INDEX annotation_ref_ref_annotation_id_role_idx
  ON annotation_ref (ref_annotation_id, role) INCLUDE (annotation_id);
