-- One-time bootstrap guard for the single institution deployment.
CREATE TABLE bootstrap_state (
  singleton_id BOOLEAN PRIMARY KEY DEFAULT TRUE CHECK (singleton_id = TRUE),
  consumed_at TIMESTAMPTZ,
  consumed_by UUID REFERENCES users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
INSERT INTO bootstrap_state (singleton_id) VALUES (TRUE) ON CONFLICT (singleton_id) DO NOTHING;
CREATE INDEX users_login_lookup_idx ON users (lower(username));
CREATE INDEX devices_active_user_idx ON devices (user_id) WHERE revoked_at IS NULL;
CREATE TABLE device_sync_cursors (
  device_id UUID PRIMARY KEY REFERENCES devices(id) ON DELETE CASCADE,
  last_server_cursor BIGINT NOT NULL DEFAULT 0,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);