-- Add HNSW vector index for fast similarity search
CREATE INDEX IF NOT EXISTS knowledge_chunks_embedding_hnsw_idx
  ON knowledge_chunks
  USING hnsw (embedding vector_cosine_ops)
  WITH (m = 16, ef_construction = 64);

-- Add composite indexes for common query patterns
CREATE INDEX IF NOT EXISTS "conversations_tenant_id_started_at_idx" ON "conversations"("tenant_id", "started_at");
CREATE INDEX IF NOT EXISTS "chat_messages_conversation_id_role_created_at_idx" ON "chat_messages"("conversation_id", "role", "created_at");
CREATE INDEX IF NOT EXISTS "analytics_events_tenant_id_created_at_idx" ON "analytics_events"("tenant_id", "created_at");

-- Add tokenHash column for SHA-256 hashed refresh token storage
ALTER TABLE "refresh_tokens" ADD COLUMN "token_hash" TEXT;
CREATE INDEX IF NOT EXISTS "refresh_tokens_token_hash_idx" ON "refresh_tokens"("token_hash");

-- Expire all existing refresh tokens since we can't hash them retroactively
DELETE FROM "refresh_tokens";
