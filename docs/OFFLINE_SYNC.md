# Offline-first synchronization contract

## Local data

Each enrolled Windows device has its own local database. Local storage is a cache and an operation queue, not an independent authority for organization-wide identity or permissions. Device-local records are not automatically shared with other computers.

## Outbox operation envelope

Every queued operation includes:
- globally unique operation UUID,
- registered device UUID,
- authenticated user UUID,
- operation type and validated payload,
- client creation timestamp,
- schema version.

The server stores the operation UUID with a unique constraint so retrying a request cannot create duplicate messages or attachments.

## Synchronization sequence

1. Establish TLS connection and authenticate the device session.
2. Refresh account status and authorization grants.
3. Upload pending operations in bounded batches.
4. Validate each operation against current server-side policy.
5. Return accepted, rejected, or conflict outcomes per operation.
6. Download changes after the last acknowledged server cursor.
7. Commit local changes and cursor atomically.
8. Retry transient network failures with exponential backoff and jitter.

## Conflict handling

Messages and audit events are append-only. They must not be overwritten by last-write-wins. Mutable resources carry a server version; stale updates receive a conflict response and are resolved explicitly. Account disablement and permission revocation take effect centrally when the client reconnects; offline actions must be re-authorized before acceptance.

## File exchange

Files are chunked and hashed. Transfer metadata is authorized before bytes are accepted. Direct peer transfer requires authenticated signaling and an explicit fallback to a relay. The relay enforces quotas, expiry, access checks, and malware-scanning policy. Do not promise direct connectivity across all networks.
