# Windows desktop packaging plan

Tauri is the initial desktop-shell target. The browser client remains usable independently when connected to the institution API.

## Required desktop capabilities

- Signed Windows installer and application binary.
- Desktop shortcut and Start Menu entry.
- Managed local service lifecycle with clear startup/shutdown behavior.
- Per-device SQLite database and attachment cache.
- Protected local secrets using Windows credential storage/DPAPI through a reviewed implementation.
- Automatic application updates only from a signed, trusted update channel.
- Clear indication of online/offline/synchronizing states.
- Exportable diagnostic logs with secrets and message contents redacted.

## Local-first requirements

The desktop application must not silently delete pending messages or files on update/uninstall. Provide an explicit backup/export option and explain what is retained locally. A device reset must revoke the device registration centrally when connectivity returns.

## Release gate

Do not publish an installer until clean Windows 10/11 virtual-machine tests cover installation, first launch, offline launch, upgrade, uninstall, data retention, and recovery. A successful frontend build alone is not proof of a working Windows application.
