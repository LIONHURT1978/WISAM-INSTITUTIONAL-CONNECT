# Architecture baseline

## Deployment model

The system uses a **central coordination and identity plane** with **local-first desktop clients**. Every workstation may retain its own local encrypted database and pending-operation queue. Local databases are not independent authorities for account status, role assignments, or organization-wide records.

A central PostgreSQL service is authoritative for users, departments, role assignments, device registrations, conversations, message delivery state, file metadata, audit events, and synchronization cursors.

## Connectivity

- Offline: the desktop client reads its local cache and records permitted operations in an outbox.
- Online: the client authenticates to the central API and submits queued operations using stable UUID idempotency keys.
- Reconciliation: the server validates current account status and permissions before accepting each operation.
- Conflict policy: append-only messages and audit events are not silently overwritten. Mutable records use version numbers and explicit conflict responses.
- File transfer: attempt peer-to-peer transfer only after authenticated signaling and authorization. Fall back to a server-side relay when direct connectivity is unavailable. Direct transfer is best-effort, not guaranteed by NAT/firewall conditions.

## Identity and authorization

- No public employee registration endpoint.
- First-run bootstrap is enabled only when no organization administrator exists and requires a one-time setup secret configured by the operator.
- The bootstrap flow must be disabled permanently after successful administrator creation.
- Only the designated super administrator can create accounts and assign roles.
- Authorization is enforced by the API, never only by hiding UI controls.
- The single-super-admin policy must be protected by database constraints/transactions and audited recovery procedures.

## Scale

The target is 500+ accounts. This is a design target, not a performance claim. Before production, run load tests against the intended server sizing, database, network, attachment sizes, and concurrent WebSocket sessions.

## Security baseline

- Argon2id password hashing.
- TLS for all network traffic.
- Short-lived access tokens and revocable refresh sessions.
- Device registration and session revocation.
- Rate limits and login throttling.
- Strict input validation and output encoding.
- File size/type limits, malware scanning integration, and storage quotas.
- Audit log for authentication, administration, permission changes, and file access.
- Encrypted backups with restore drills.
