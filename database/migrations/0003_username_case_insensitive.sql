DROP INDEX IF EXISTS users_login_lookup_idx;
CREATE UNIQUE INDEX users_username_case_insensitive_uidx ON users (organization_id, lower(username));