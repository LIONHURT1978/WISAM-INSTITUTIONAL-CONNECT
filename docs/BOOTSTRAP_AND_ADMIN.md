# First-run administrator bootstrap

This document defines the required behavior. The endpoint is intentionally not exposed until its transactional implementation and tests are added.

## Required operator setup

1. Provision PostgreSQL and apply all migrations.
2. Configure a high-entropy one-time `BOOTSTRAP_SETUP_SECRET` outside source control.
3. Run the API over HTTPS in a trusted administrative network.
4. The operator enters the setup secret in the first-run setup screen and chooses the organization name, administrator username, display name, and password.

## Server-side invariants

- Bootstrap is allowed only if the target organization has no super administrator.
- The setup secret must be compared safely and must never be logged or returned.
- Passwords are hashed with Argon2id; plaintext passwords are never persisted.
- Administrator creation, organization creation, and bootstrap-consumed state are committed in one database transaction.
- Concurrent bootstrap requests must not create multiple administrators. Use a transaction-level lock/advisory lock and verify the unique partial index.
- Once successful, the setup secret is invalidated/removed from runtime configuration and bootstrap is permanently closed for that organization.
- No public employee sign-up endpoint exists.
- Recovery must be a documented, audited, offline operator procedure; there is no hidden default password.

## Administrator authority

Only the super administrator may create, disable, or edit employee accounts, assign departments, and grant roles. The API must validate this on every administrative request. UI visibility is not authorization.

## Session security

Use Argon2id password hashes, short-lived access tokens, refresh-token rotation, hashed refresh-token storage, device/session revocation, login throttling, and audit events. Do not store long-lived bearer tokens in browser localStorage.

## Acceptance tests

- First bootstrap succeeds once.
- Second bootstrap fails.
- Two concurrent bootstrap requests result in exactly one administrator.
- Wrong setup secret fails without leaking which field was correct.
- Employee registration is unavailable.
- Disabled administrator/employee sessions are rejected according to the recovery policy.
- No employee can grant themselves a role or create another super administrator.
