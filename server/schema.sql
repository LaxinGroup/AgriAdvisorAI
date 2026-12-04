CREATE TABLE IF NOT EXISTS knowledge_sources (
  id uuid PRIMARY KEY,
  title text NOT NULL CHECK (length(trim(title)) BETWEEN 1 AND 200),
  source_type text NOT NULL CHECK (source_type IN ('webpage', 'pdf', 'paragraph')),
  source_url text,
  object_key text,
  created_by text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  deleted_at timestamptz,
  CHECK (source_type <> 'pdf' OR object_key IS NOT NULL),
  CHECK (source_type <> 'paragraph' OR source_url IS NULL)
);

CREATE INDEX IF NOT EXISTS knowledge_sources_active_created_idx
  ON knowledge_sources (created_at DESC)
  WHERE deleted_at IS NULL;

CREATE TABLE IF NOT EXISTS knowledge_source_chunks (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  source_id uuid NOT NULL REFERENCES knowledge_sources (id) ON DELETE CASCADE,
  chunk_index integer NOT NULL CHECK (chunk_index >= 0),
  location text NOT NULL,
  content text NOT NULL CHECK (length(trim(content)) > 0),
  search_vector tsvector GENERATED ALWAYS AS (to_tsvector('simple', content)) STORED,
  UNIQUE (source_id, chunk_index)
);

CREATE INDEX IF NOT EXISTS knowledge_source_chunks_search_idx
  ON knowledge_source_chunks USING gin (search_vector);

-- Meaning-based search: a 768-number embedding per passage (gemini-embedding-2).
-- Passages without an embedding are filled in by `pnpm backfill:embeddings`.
CREATE EXTENSION IF NOT EXISTS vector;

ALTER TABLE knowledge_source_chunks
  ADD COLUMN IF NOT EXISTS embedding vector(768);

CREATE INDEX IF NOT EXISTS knowledge_source_chunks_embedding_idx
  ON knowledge_source_chunks USING hnsw (embedding vector_cosine_ops);

CREATE TABLE IF NOT EXISTS curator_allowlist (
  auth_user_id text PRIMARY KEY,
  added_at timestamptz NOT NULL DEFAULT now()
);

-- Support: requests from users, threads of messages, and devices registered for push.
CREATE TABLE IF NOT EXISTS support_requests (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_id text NOT NULL,
  origin text NOT NULL CHECK (origin IN ('assistant', 'direct')),
  ai_reason text CHECK (ai_reason IN ('no_match', 'partial', 'eligibility')),
  language text NOT NULL CHECK (language IN ('en', 'afr', 'es', 'fr')),
  status text NOT NULL DEFAULT 'waiting' CHECK (status IN ('waiting', 'answered', 'closed')),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  last_message_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS support_requests_owner_idx
  ON support_requests (owner_id, last_message_at DESC);

CREATE INDEX IF NOT EXISTS support_requests_status_idx
  ON support_requests (status, last_message_at DESC);

CREATE TABLE IF NOT EXISTS support_messages (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  request_id uuid NOT NULL REFERENCES support_requests (id) ON DELETE CASCADE,
  sender_id text NOT NULL,
  sender_role text NOT NULL CHECK (sender_role IN ('user', 'curator')),
  body text NOT NULL CHECK (length(trim(body)) BETWEEN 1 AND 4000),
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS support_messages_request_idx
  ON support_messages (request_id, created_at);

CREATE TABLE IF NOT EXISTS push_tokens (
  token text PRIMARY KEY,
  user_id text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS push_tokens_user_idx ON push_tokens (user_id);

CREATE TABLE IF NOT EXISTS user_profiles (
  auth_user_id text PRIMARY KEY,
  display_name text NOT NULL CHECK (length(trim(display_name)) BETWEEN 1 AND 100),
  preferred_language text NOT NULL CHECK (preferred_language IN ('en', 'afr', 'es', 'fr')),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
