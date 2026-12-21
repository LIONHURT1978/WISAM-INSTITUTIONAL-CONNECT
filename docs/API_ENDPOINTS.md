# Initial API endpoints

Base URL in local development: `http://127.0.0.1:4000`.

| Method | Path | Access | Purpose |
|---|---|---|---|
| GET | `/health` | Public | Process health |
| GET | `/ready` | Public | Database readiness |
| GET | `/auth/bootstrap/status` | Public | Indicates whether first-run setup is required |
| POST | `/auth/bootstrap` | One-time setup secret | Create institution and its first super administrator |
| POST | `/auth/login` | Public, rate-limited | Authenticate an active user |
| GET | `/auth/me` | Authenticated | Return current account profile |
| GET | `/admin/users` | Super administrator | List institution users |
| POST | `/admin/users` | Super administrator | Create an employee account |
| PATCH | `/admin/users/:userId/status` | Super administrator | Enable or disable an employee |
| GET | `/admin/departments` | Super administrator | List departments |
| POST | `/admin/departments` | Super administrator | Create a department |

Authenticated endpoints currently accept a short-lived JWT in the `Authorization: Bearer <token>` header.

## Bootstrap request

```json
{
  "setupSecret": "the one-time secret from the server environment",
  "organizationName": "اسم المؤسسة",
  "username": "admin",
  "displayName": "مدير النظام",
  "password": "choose-a-long-unique-password"
}
```

The bootstrap operation is protected by a PostgreSQL transaction-level advisory lock, a singleton bootstrap-state row, and the unique super-administrator index. Repeated setup requests are rejected.

## Employee creation request

```json
{
  "username": "employee01",
  "displayName": "اسم الموظف",
  "password": "choose-a-long-unique-password",
  "departmentId": null,
  "roleIds": []
}
```

Never expose the bootstrap secret or password hashes to the browser logs, API logs, or client error messages.

## Messaging and file exchange

All endpoints below require an active bearer token. A user can read or write only conversations in which they are an active member.

| Method | Path | Access | Purpose |
|---|---|---|---|
| GET | `/messaging/contacts` | Authenticated | List active colleagues in the same institution |
| GET | `/messaging/conversations` | Authenticated member | List the user's conversations and unread counts |
| POST | `/messaging/conversations/direct` | Authenticated | Open or create a direct conversation |
| POST | `/messaging/conversations/group` | Authenticated | Create a group conversation |
| GET | `/messaging/conversations/:conversationId/messages` | Conversation member | Read the latest messages |
| POST | `/messaging/conversations/:conversationId/messages` | Conversation member | Send a message and attach previously uploaded files |
| POST | `/messaging/conversations/:conversationId/read` | Conversation member | Update the read marker |
| GET | `/files` | Authenticated | List files uploaded by the user or shared in their conversations |
| POST | `/files/upload` | Authenticated | Stream a file to the API server (multipart field: `file`) |
| GET | `/files/:fileId/download` | Owner or conversation member | Download a file after an access check |

Message request:

```json
{
  "id": "client-generated-uuid",
  "body": "نص الرسالة",
  "attachmentIds": []
}
```

The client-generated message UUID makes retries idempotent. The API currently limits a single uploaded file to 25 MiB. Files are stored in the API server's local `FILE_STORAGE_DIR`; downloads are authorized against the uploader or active conversation membership. The web client refreshes the conversation list and open chat every five seconds. This is polling-based near-real-time delivery, not a WebSocket push channel.

Peer-to-peer WebRTC transfer, end-to-end encryption, offline queues, SQLite device storage, and automatic multi-device synchronization are not implemented in this milestone.

## Device synchronization

All routes require an active bearer token. A device is registered to the authenticated user; a revoked or unknown device cannot push or pull operations.

| Method | Path | Purpose |
|---|---|---|
| POST | `/sync/devices/register` | Register this installation and initialize its server cursor |
| GET | `/sync/devices` | List the user's active devices |
| POST | `/sync/devices/:deviceId/revoke` | Revoke one of the user's devices |
| POST | `/sync/push` | Submit up to 50 idempotent queued message operations |
| POST | `/sync/pull` | Fetch authorized message events after a server cursor |

Example push envelope:

```json
{
  "deviceId": "registered-device-uuid",
  "operations": [{
    "id": "client-operation-uuid",
    "type": "message.send",
    "clientCreatedAt": "2026-12-21T12:00:00.000Z",
    "schemaVersion": 1,
    "payload": {
      "conversationId": "conversation-uuid",
      "body": "رسالة كتبت دون اتصال",
      "attachmentIds": []
    }
  }]
}
```

Operation IDs are persisted in `sync_operations`; retries return the prior outcome instead of creating a second message. Pull events are scoped to active conversation membership. The client stores its outbox, cached messages, device ID and acknowledged cursor in browser IndexedDB, and caches the application shell with a service worker.

Current offline scope: text messages can be queued while an already-open authenticated browser session loses connectivity and are submitted after reconnection. Attachments still require connectivity to upload. This browser storage is not the planned per-device SQLite store; browser authentication is not yet persisted for offline relaunch, and native Windows/Tauri packaging is still a separate milestone.


**Local-data security note:** this browser milestone stores the offline outbox and cached message bodies in the browser's IndexedDB without application-level encryption. Use test/non-sensitive data only until encrypted local storage and the Windows DPAPI/credential-storage implementation are delivered. Do not treat browser offline storage as production-ready for confidential institutional records.
