# Windows desktop client

The Tauri v2 desktop shell and local encrypted SQLite store are now present in the repository.

## Build prerequisites

- Windows 10/11 x64.
- Node.js 22 or later and npm.
- Rust stable toolchain with the MSVC target.
- Microsoft C++ Build Tools (MSVC) and WebView2 Runtime.
- An institution API endpoint reachable over HTTPS.

## Configure the API endpoint

Before packaging, set `VITE_API_BASE_URL` in the build environment to the institution's HTTPS API origin, for example:

```powershell
$env:VITE_API_BASE_URL = "https://connect.example.org"
npm install
```

The first-run sign-in screen also contains **إعداد عنوان خادم المؤسسة** for setting or changing the API origin. A remote endpoint must use HTTPS; plain HTTP is accepted only for localhost development.

## Run in desktop development mode

```powershell
npm install
npm run desktop:dev
```

## Build Windows installers

```powershell
$env:VITE_API_BASE_URL = "https://connect.example.org"
npm install
npm run desktop:build
```

Tauri produces NSIS and MSI packages under `apps/desktop/src-tauri/target/release/bundle`.

## Local data protection implemented in this milestone

- One SQLite database per Windows user profile in the Tauri application data directory.
- Message outbox, cached messages, device ID and synchronization cursor stored locally.
- JSON payloads encrypted with AES-256-GCM.
- The random database encryption key is protected with Windows DPAPI for the current Windows user.
- The application refuses to create an unprotected local key on non-Windows platforms.

## Not yet a production release

- The installer has not yet been built or installed on a clean Windows 10/11 machine.
- The API origin must be configured and the central API/PostgreSQL service must be running for online login and synchronization. Configure the API's `CORS_ORIGINS` to include the exact deployed web origin plus `http://tauri.localhost` (Windows Tauri) and/or `tauri://localhost` where applicable.
- Local attachment/file caching, offline sign-in, device key enrollment, signed auto-updates, direct WebRTC file transfer and end-to-end encryption are not implemented.
- Existing browser mode continues to use IndexedDB; the Tauri desktop shell uses encrypted SQLite through its native bridge.
- No 500-user load test or multi-device field test has been completed.

Do not distribute this installer to handle confidential production data until clean-machine installation, upgrade, recovery, backup/restore, authorization-revocation and synchronization tests pass.
