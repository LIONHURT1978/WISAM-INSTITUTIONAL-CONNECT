# Local development setup

## Prerequisites

- Node.js 22+
- npm 10+
- PostgreSQL 16+
- Git

## Prepare the database

Create a database named `wisam_institutional_connect`, then apply migrations in numeric order:

```bash
psql "postgresql://postgres:YOUR_PASSWORD@localhost:5432/wisam_institutional_connect" -f database/migrations/0001_initial.sql
psql "postgresql://postgres:YOUR_PASSWORD@localhost:5432/wisam_institutional_connect" -f database/migrations/0002_bootstrap_and_auth.sql
psql "postgresql://postgres:YOUR_PASSWORD@localhost:5432/wisam_institutional_connect" -f database/migrations/0003_username_case_insensitive.sql
psql "postgresql://postgres:YOUR_PASSWORD@localhost:5432/wisam_institutional_connect" -f database/migrations/0004_seed_permissions.sql
psql "postgresql://postgres:YOUR_PASSWORD@localhost:5432/wisam_institutional_connect" -f database/migrations/0005_messaging_and_files.sql
psql "postgresql://postgres:YOUR_PASSWORD@localhost:5432/wisam_institutional_connect" -f database/migrations/0006_offline_sync_feed.sql
psql "postgresql://postgres:YOUR_PASSWORD@localhost:5432/wisam_institutional_connect" -f database/migrations/0006_offline_sync_feed.sql
```

Use a dedicated PostgreSQL role with only the permissions the service needs for production.

## Configure API

Copy `.env.example` to `apps/api/.env` and set the values. Use independently generated random secrets of at least 32 characters. Never commit the real `.env` file.

Example secret generation with Node.js:

```bash
node -e "console.log(require('crypto').randomBytes(48).toString('base64url'))"
```

Set `DATABASE_URL` to the PostgreSQL connection string and `FILE_STORAGE_DIR` to a private directory with enough disk capacity for institutional attachments. Restrict filesystem access to the API service account and include this directory in encrypted backups. The bootstrap setup secret is required only for first-run setup; keep it private and remove it from the service environment after the administrator is created.

## Install and run

From the repository root:

```bash
npm install
npm run dev --workspace @wisam-connect/api
```

In a second terminal:

```bash
npm run dev --workspace @wisam-connect/web
```

Open `http://localhost:5173`. The web development server proxies API requests to `http://127.0.0.1:4000`.

## First-run setup

The setup screen appears only while `bootstrap_state.consumed_at` is null. Enter the configured one-time setup secret and create the institution's main administrator. Choose a password with at least 12 characters. Once created, bootstrap is closed by the database guard.

## Important limitations of this development milestone

- The current login uses short-lived 15-minute bearer tokens held in application memory. Refresh-token rotation, persistent device sessions, and revocation lists are not implemented yet.
- The first administrator dashboard screens now cover employee creation, department creation, role creation, permission selection, and audit history. Role permissions are catalogued and assigned to roles; fine-grained permission enforcement on individual employee actions is a later security milestone.
- Messaging now supports direct and group conversations with five-second polling, plus authenticated server-side file upload/download (25 MiB per file). It is not yet WebSocket push or peer-to-peer transfer.
- The API supports device registration/revocation, idempotent message outbox submission, and a cursor-based message event feed. The browser client queues text messages in IndexedDB and retries when connectivity returns.
- Offline attachment queuing, durable offline login/relaunch, per-device SQLite, Tauri Windows packaging, end-to-end encryption, TLS deployment, production hosting, and WebRTC peer transfer are not implemented yet.
- This repository has not yet been built or tested on a Windows machine. Treat it as development software, not production-ready software.
