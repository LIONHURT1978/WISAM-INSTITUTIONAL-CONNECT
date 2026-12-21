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
