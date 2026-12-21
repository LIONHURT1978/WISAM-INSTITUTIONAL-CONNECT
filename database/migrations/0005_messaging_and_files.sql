-- Messaging delivery/read markers and query indexes.
ALTER TABLE conversation_members
  ADD COLUMN IF NOT EXISTS last_read_at TIMESTAMPTZ;

CREATE INDEX IF NOT EXISTS conversation_members_user_active_idx
  ON conversation_members (user_id, conversation_id)
  WHERE left_at IS NULL;

CREATE INDEX IF NOT EXISTS messages_conversation_cursor_idx
  ON messages (conversation_id, created_at DESC, id DESC)
  WHERE deleted_at IS NULL;

CREATE INDEX IF NOT EXISTS file_objects_org_created_idx
  ON file_objects (organization_id, created_at DESC);
