use aes_gcm::{aead::{Aead, KeyInit}, Aes256Gcm, Nonce};
use rand::{rngs::OsRng, RngCore};
use rusqlite::{params, Connection, OptionalExtension};
use serde_json::Value;
use std::{fs, path::PathBuf};
use tauri::{Manager, State};

struct LocalState {
    database_path: PathBuf,
    encryption_key: [u8; 32],
}

fn encrypt_json(key: &[u8; 32], value: &Value) -> Result<Vec<u8>, String> {
    let cipher = Aes256Gcm::new_from_slice(key).map_err(|_| "LOCAL_ENCRYPTION_KEY_INVALID")?;
    let mut nonce = [0_u8; 12];
    OsRng.fill_bytes(&mut nonce);
    let plaintext = serde_json::to_vec(value).map_err(|_| "LOCAL_SERIALIZATION_FAILED")?;
    let ciphertext = cipher.encrypt(Nonce::from_slice(&nonce), plaintext.as_ref())
        .map_err(|_| "LOCAL_ENCRYPTION_FAILED")?;
    let mut output = nonce.to_vec();
    output.extend(ciphertext);
    Ok(output)
}

fn decrypt_json(key: &[u8; 32], bytes: &[u8]) -> Result<Value, String> {
    if bytes.len() < 13 { return Err("LOCAL_CIPHERTEXT_INVALID".into()); }
    let cipher = Aes256Gcm::new_from_slice(key).map_err(|_| "LOCAL_ENCRYPTION_KEY_INVALID")?;
    let plaintext = cipher.decrypt(Nonce::from_slice(&bytes[..12]), &bytes[12..])
        .map_err(|_| "LOCAL_DECRYPTION_FAILED")?;
    serde_json::from_slice(&plaintext).map_err(|_| "LOCAL_DATA_INVALID".into())
}

#[cfg(windows)]
mod windows_protection {
    use std::{ffi::c_void, io, ptr};

    #[repr(C)]
    struct DataBlob {
        size: u32,
        data: *mut u8,
    }

    #[link(name = "Crypt32")]
    extern "system" {
        fn CryptProtectData(
            input: *const DataBlob,
            description: *const u16,
            entropy: *const DataBlob,
            reserved: *mut c_void,
            prompt: *mut c_void,
            flags: u32,
            output: *mut DataBlob,
        ) -> i32;
        fn CryptUnprotectData(
            input: *const DataBlob,
            description: *mut *mut u16,
            entropy: *const DataBlob,
            reserved: *mut c_void,
            prompt: *mut c_void,
            flags: u32,
            output: *mut DataBlob,
        ) -> i32;
    }

    #[link(name = "Kernel32")]
    extern "system" {
        fn LocalFree(memory: *mut c_void) -> *mut c_void;
    }

    pub fn protect(input: &[u8]) -> Result<Vec<u8>, String> {
        let size = u32::try_from(input.len()).map_err(|_| "DPAPI_INPUT_TOO_LARGE")?;
        let source = DataBlob { size, data: input.as_ptr() as *mut u8 };
        let mut output = DataBlob { size: 0, data: ptr::null_mut() };
        let ok = unsafe { CryptProtectData(&source, ptr::null(), ptr::null(), ptr::null_mut(), ptr::null_mut(), 1, &mut output) };
        if ok == 0 { return Err(format!("DPAPI_PROTECT_FAILED: {}", io::Error::last_os_error())); }
        let result = unsafe { std::slice::from_raw_parts(output.data, output.size as usize) }.to_vec();
        unsafe { LocalFree(output.data.cast()); }
        Ok(result)
    }

    pub fn unprotect(input: &[u8]) -> Result<Vec<u8>, String> {
        let size = u32::try_from(input.len()).map_err(|_| "DPAPI_INPUT_TOO_LARGE")?;
        let source = DataBlob { size, data: input.as_ptr() as *mut u8 };
        let mut output = DataBlob { size: 0, data: ptr::null_mut() };
        let mut description: *mut u16 = ptr::null_mut();
        let ok = unsafe { CryptUnprotectData(&source, &mut description, ptr::null(), ptr::null_mut(), ptr::null_mut(), 1, &mut output) };
        if ok == 0 { return Err(format!("DPAPI_UNPROTECT_FAILED: {}", io::Error::last_os_error())); }
        let result = unsafe { std::slice::from_raw_parts(output.data, output.size as usize) }.to_vec();
        unsafe {
            LocalFree(output.data.cast());
            if !description.is_null() { LocalFree(description.cast()); }
        }
        Ok(result)
    }
}

#[cfg(not(windows))]
mod windows_protection {
    pub fn protect(_input: &[u8]) -> Result<Vec<u8>, String> {
        Err("WINDOWS_DPAPI_REQUIRED_FOR_DESKTOP_LOCAL_KEY".into())
    }
    pub fn unprotect(_input: &[u8]) -> Result<Vec<u8>, String> {
        Err("WINDOWS_DPAPI_REQUIRED_FOR_DESKTOP_LOCAL_KEY".into())
    }
}

fn load_or_create_key(directory: &PathBuf) -> Result<[u8; 32], String> {
    let key_path = directory.join("local-key.dpapi");
    if key_path.exists() {
        let protected = fs::read(&key_path).map_err(|e| format!("LOCAL_KEY_READ_FAILED: {e}"))?;
        let raw = windows_protection::unprotect(&protected)?;
        return raw.try_into().map_err(|_| "LOCAL_KEY_LENGTH_INVALID".into());
    }
    let mut key = [0_u8; 32];
    OsRng.fill_bytes(&mut key);
    let protected = windows_protection::protect(&key)?;
    fs::write(&key_path, protected).map_err(|e| format!("LOCAL_KEY_WRITE_FAILED: {e}"))?;
    Ok(key)
}

fn open_database(state: &LocalState) -> Result<Connection, String> {
    let connection = Connection::open(&state.database_path).map_err(|e| format!("LOCAL_DATABASE_OPEN_FAILED: {e}"))?;
    connection.execute_batch(
        "PRAGMA journal_mode=WAL;
         PRAGMA foreign_keys=ON;
         PRAGMA busy_timeout=5000;
         CREATE TABLE IF NOT EXISTS local_outbox (
           id TEXT PRIMARY KEY NOT NULL,
           payload BLOB NOT NULL,
           created_at TEXT NOT NULL
         );
         CREATE INDEX IF NOT EXISTS local_outbox_created_idx ON local_outbox(created_at);
         CREATE TABLE IF NOT EXISTS local_messages (
           id TEXT PRIMARY KEY NOT NULL,
           conversation_id TEXT NOT NULL,
           payload BLOB NOT NULL,
           created_at TEXT NOT NULL
         );
         CREATE INDEX IF NOT EXISTS local_messages_conversation_idx
           ON local_messages(conversation_id, created_at);
         CREATE TABLE IF NOT EXISTS local_meta (
           key TEXT PRIMARY KEY NOT NULL,
           value BLOB NOT NULL
         );"
    ).map_err(|e| format!("LOCAL_DATABASE_SCHEMA_FAILED: {e}"))?;
    Ok(connection)
}

#[tauri::command]
fn local_queue_message(state: State<'_, LocalState>, operation: Value) -> Result<(), String> {
    let id = operation.get("id").and_then(Value::as_str).ok_or("OPERATION_ID_REQUIRED")?;
    let created_at = operation.get("clientCreatedAt").and_then(Value::as_str).unwrap_or("");
    let encrypted = encrypt_json(&state.encryption_key, &operation)?;
    let connection = open_database(&state)?;
    connection.execute(
        "INSERT OR IGNORE INTO local_outbox(id, payload, created_at) VALUES (?1, ?2, ?3)",
        params![id, encrypted, created_at],
    ).map_err(|e| format!("LOCAL_OUTBOX_WRITE_FAILED: {e}"))?;
    Ok(())
}

#[tauri::command]
fn local_list_outbox(state: State<'_, LocalState>) -> Result<Vec<Value>, String> {
    let connection = open_database(&state)?;
    let mut statement = connection.prepare("SELECT payload FROM local_outbox ORDER BY created_at, id")
        .map_err(|e| format!("LOCAL_OUTBOX_QUERY_FAILED: {e}"))?;
    let rows = statement.query_map([], |row| row.get::<_, Vec<u8>>(0))
        .map_err(|e| format!("LOCAL_OUTBOX_QUERY_FAILED: {e}"))?;
    let mut output = Vec::new();
    for row in rows {
        let encrypted = row.map_err(|e| format!("LOCAL_OUTBOX_READ_FAILED: {e}"))?;
        output.push(decrypt_json(&state.encryption_key, &encrypted)?);
    }
    Ok(output)
}

#[tauri::command]
fn local_ack_operations(state: State<'_, LocalState>, ids: Vec<String>) -> Result<(), String> {
    let mut connection = open_database(&state)?;
    let transaction = connection.transaction().map_err(|e| format!("LOCAL_OUTBOX_TX_FAILED: {e}"))?;
    for id in ids {
        transaction.execute("DELETE FROM local_outbox WHERE id = ?1", params![id])
            .map_err(|e| format!("LOCAL_OUTBOX_ACK_FAILED: {e}"))?;
    }
    transaction.commit().map_err(|e| format!("LOCAL_OUTBOX_COMMIT_FAILED: {e}"))?;
    Ok(())
}

#[tauri::command]
fn local_cache_messages(state: State<'_, LocalState>, messages: Vec<Value>) -> Result<(), String> {
    let mut connection = open_database(&state)?;
    let transaction = connection.transaction().map_err(|e| format!("LOCAL_MESSAGES_TX_FAILED: {e}"))?;
    for message in messages {
        let id = message.get("id").and_then(Value::as_str).ok_or("MESSAGE_ID_REQUIRED")?;
        let conversation_id = message.get("conversation_id").and_then(Value::as_str).ok_or("CONVERSATION_ID_REQUIRED")?;
        let created_at = message.get("created_at").and_then(Value::as_str).unwrap_or("");
        let encrypted = encrypt_json(&state.encryption_key, &message)?;
        transaction.execute(
            "INSERT INTO local_messages(id, conversation_id, payload, created_at) VALUES (?1, ?2, ?3, ?4)
             ON CONFLICT(id) DO UPDATE SET payload=excluded.payload, created_at=excluded.created_at",
            params![id, conversation_id, encrypted, created_at],
        ).map_err(|e| format!("LOCAL_MESSAGE_CACHE_FAILED: {e}"))?;
    }
    transaction.commit().map_err(|e| format!("LOCAL_MESSAGES_COMMIT_FAILED: {e}"))?;
    Ok(())
}

#[tauri::command]
fn local_cached_messages(state: State<'_, LocalState>, conversation_id: String) -> Result<Vec<Value>, String> {
    let connection = open_database(&state)?;
    let mut statement = connection.prepare(
        "SELECT payload FROM local_messages WHERE conversation_id = ?1 ORDER BY created_at DESC LIMIT 100"
    ).map_err(|e| format!("LOCAL_MESSAGES_QUERY_FAILED: {e}"))?;
    let rows = statement.query_map(params![conversation_id], |row| row.get::<_, Vec<u8>>(0))
        .map_err(|e| format!("LOCAL_MESSAGES_QUERY_FAILED: {e}"))?;
    let mut output = Vec::new();
    for row in rows {
        let encrypted = row.map_err(|e| format!("LOCAL_MESSAGES_READ_FAILED: {e}"))?;
        output.push(decrypt_json(&state.encryption_key, &encrypted)?);
    }
    output.reverse();
    Ok(output)
}

#[tauri::command]
fn local_get_meta(state: State<'_, LocalState>, key: String) -> Result<Option<Value>, String> {
    let connection = open_database(&state)?;
    let encrypted: Option<Vec<u8>> = connection.query_row(
        "SELECT value FROM local_meta WHERE key = ?1", params![key], |row| row.get(0)
    ).optional().map_err(|e| format!("LOCAL_META_READ_FAILED: {e}"))?;
    encrypted.map(|bytes| decrypt_json(&state.encryption_key, &bytes)).transpose()
}

#[tauri::command]
fn local_set_meta(state: State<'_, LocalState>, key: String, value: Value) -> Result<(), String> {
    let encrypted = encrypt_json(&state.encryption_key, &value)?;
    let connection = open_database(&state)?;
    connection.execute(
        "INSERT INTO local_meta(key, value) VALUES (?1, ?2)
         ON CONFLICT(key) DO UPDATE SET value=excluded.value",
        params![key, encrypted],
    ).map_err(|e| format!("LOCAL_META_WRITE_FAILED: {e}"))?;
    Ok(())
}

pub fn run() {
    tauri::Builder::default()
        .setup(|app| {
            let directory = app.path().app_data_dir()?;
            fs::create_dir_all(&directory)?;
            let encryption_key = load_or_create_key(&directory)
                .map_err(std::io::Error::other)?;
            let state = LocalState {
                database_path: directory.join("institutional-connect.sqlite3"),
                encryption_key,
            };
            open_database(&state).map_err(std::io::Error::other)?;
            app.manage(state);
            Ok(())
        })
        // Keep a native-side startup watchdog: if the packaged frontend fails
        // to mount, replace the empty WebView with actionable diagnostics.
        .on_page_load(|webview, payload| {
            if payload.event() == tauri::webview::PageLoadEvent::Finished {
                let _ = webview.eval(
                    r#"setTimeout(() => {
                        const root = document.getElementById('root');
                        const mounted = root && (root.querySelector('.auth-screen') || root.querySelector('.app-shell'));
                        if (!mounted) {
                            document.body.innerHTML = '<main dir="rtl" style="min-height:100vh;display:grid;place-items:center;padding:24px;box-sizing:border-box;background:#f3f6fb;font-family:Tahoma,Arial,sans-serif;color:#26364c"><section style="max-width:620px;padding:28px;background:white;border:1px solid #e1e7ef;border-radius:16px;box-shadow:0 12px 40px #172c4610"><h2 style="margin-top:0;color:#a33">تعذر تحميل واجهة WISAM</h2><p style="line-height:1.9">تم تشغيل نافذة البرنامج، لكن واجهة التطبيق لم تبدأ. أرسل هذه الشاشة إلى الدعم الفني.</p><p style="font-size:12px;color:#64748b;direction:ltr;overflow-wrap:anywhere">Page: ' + location.href + '</p><button onclick="location.reload()" style="padding:10px 18px;border:0;border-radius:8px;background:#245fc4;color:white">إعادة المحاولة</button></section></main>';
                        }
                    }, 6000);"#
                );
            }
        })
        .invoke_handler(tauri::generate_handler![
            local_queue_message,
            local_list_outbox,
            local_ack_operations,
            local_cache_messages,
            local_cached_messages,
            local_get_meta,
            local_set_meta
        ])
        .run(tauri::generate_context!())
        .expect("failed to run WISAM INSTITUTIONAL CONNECT");
}

#[cfg(test)]
mod tests {
    use super::{decrypt_json, encrypt_json};
    use serde_json::json;

    #[test]
    fn encrypted_local_payload_round_trips() {
        let key = [7_u8; 32];
        let value = json!({"body":"رسالة محلية","secret":"not-plaintext"});
        let encrypted = encrypt_json(&key, &value).expect("encrypt");
        assert!(!String::from_utf8_lossy(&encrypted).contains("رسالة محلية"));
        assert_eq!(decrypt_json(&key, &encrypted).expect("decrypt"), value);
    }

    #[test]
    fn encrypted_payload_rejects_wrong_key() {
        let encrypted = encrypt_json(&[1_u8; 32], &json!({"body":"test"})).expect("encrypt");
        assert!(decrypt_json(&[2_u8; 32], &encrypted).is_err());
    }
}
