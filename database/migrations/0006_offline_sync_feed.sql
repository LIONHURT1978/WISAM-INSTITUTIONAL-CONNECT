-- Device enrollment and durable server change feed for offline-first clients.
CREATE TABLE IF NOT EXISTS sync_events (
  id BIGSERIAL PRIMARY KEY,
  organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  conversation_id UUID REFERENCES conversations(id) ON DELETE CASCADE,
  event_type TEXT NOT NULL,
  entity_id UUID NOT NULL,
  payload JSONB NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS sync_events_org_cursor_idx ON sync_events (organization_id, id);
CREATE INDEX IF NOT EXISTS sync_events_conversation_cursor_idx ON sync_events (conversation_id, id);

CREATE INDEX IF NOT EXISTS sync_operations_user_created_idx ON sync_operations (user_id, created_at);
CREATE INDEX IF NOT EXISTS devices_user_revoked_idx ON devices (user_id, revoked_at);

ALTER TABLE sync_operations
  ADD COLUMN IF NOT EXISTS client_created_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS schema_version INTEGER NOT NULL DEFAULT 1;

ALTER TABLE devices
  ADD COLUMN IF NOT EXISTS last_sync_at TIMESTAMPTZ;

