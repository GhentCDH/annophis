-- Annotations: spans and document-level annotations (relations and chains: 0002).
CREATE TABLE annotation (
  id           uuid PRIMARY KEY DEFAULT uuidv7(),   -- or client-supplied (D32)
  project_uri  text NOT NULL,
  layer_uri    text NOT NULL,
  schema_uri   text NOT NULL,                       -- versioned layer definition
  kind         text NOT NULL CHECK (kind IN ('span', 'document', 'relation', 'chain')),
  body         jsonb NOT NULL,
  status       text NOT NULL CHECK (status ~ '^[a-z][a-z0-9-]*$'),
  creator_id   text NOT NULL,
  generator    text,                                -- model version URL; null = a person
  origin_uri   text,                                -- ML run / import source (W3C via)
  confidence   double precision CHECK (confidence BETWEEN 0 AND 1),
  revision     integer NOT NULL DEFAULT 1 CHECK (revision > 0),
  created_at   timestamptz(3) NOT NULL DEFAULT now(),
  modified_at  timestamptz(3) NOT NULL DEFAULT now(),
  modified_by  text NOT NULL
);
CREATE INDEX annotation_project_layer_idx ON annotation (project_uri, layer_uri);
CREATE INDEX annotation_schema_uri_idx    ON annotation (schema_uri text_pattern_ops); -- exact + prefix
CREATE INDEX annotation_generator_idx     ON annotation (generator)  WHERE generator IS NOT NULL;
CREATE INDEX annotation_origin_uri_idx    ON annotation (origin_uri) WHERE origin_uri IS NOT NULL;

-- Targets of span and document annotations (several rows = several separate regions).
CREATE TABLE annotation_target (
  annotation_id  uuid NOT NULL REFERENCES annotation (id) ON DELETE CASCADE,
  ordinal        integer NOT NULL CHECK (ordinal >= 0),
  source_uri     text NOT NULL,                     -- normalized by the client
  document_uri   text,                              -- optional, unversioned
  selectors      jsonb CHECK (selectors IS NULL OR jsonb_typeof(selectors) = 'array'),
  covered_text   text,                              -- optional, supplied by the client
  PRIMARY KEY (annotation_id, ordinal)
);
CREATE INDEX annotation_target_source_uri_idx   ON annotation_target (source_uri);
CREATE INDEX annotation_target_document_uri_idx ON annotation_target (document_uri) WHERE document_uri IS NOT NULL;

-- Ids of deleted annotations: an id is never reused (D32) and GET returns 410.
CREATE TABLE annotation_tombstone (
  id          uuid PRIMARY KEY,
  deleted_at  timestamptz(3) NOT NULL,
  deleted_by  text NOT NULL
);
