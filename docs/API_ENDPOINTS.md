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
