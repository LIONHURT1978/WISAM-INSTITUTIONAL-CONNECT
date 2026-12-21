import { apiUrl } from "./apiUrl";
export type QueuedMessage = {
  id: string;
  type: "message.send";
  clientCreatedAt: string;
  schemaVersion: number;
  payload: { conversationId: string; body?: string; attachmentIds: string[] };
  status?: "pending" | "rejected";
  error?: string;
};
type CachedMessage = { id: string; conversation_id: string; sender_id: string; sender_name: string; body: string | null; created_at: string; attachments: Array<{id:string;name:string;size:number;mediaType:string}> };

const DB_NAME = "wisam-connect-local";
const DB_VERSION = 1;
let database: Promise<IDBDatabase> | undefined;


type TauriWindow = Window & { __TAURI__?: { core?: { invoke?: <T>(command: string, args?: Record<string, unknown>) => Promise<T> } } };
function nativeInvoke<T>(command: string, args?: Record<string, unknown>): Promise<T> | null {
  const invoke = (window as TauriWindow).__TAURI__?.core?.invoke;
  return invoke ? invoke<T>(command, args) : null;
}
async function acknowledgeOperations(ids: string[]) {
  const native = nativeInvoke<void>("local_ack_operations", { ids });
  if (native) { await native; return; }
  const db = await openDatabase();
  const tx = db.transaction("outbox", "readwrite");
  for (const id of ids) tx.objectStore("outbox").delete(id);
  await new Promise<void>((resolve, reject) => { tx.oncomplete=()=>resolve(); tx.onerror=()=>reject(tx.error); tx.onabort=()=>reject(tx.error); });
}

function openDatabase(): Promise<IDBDatabase> {
  if (database) return database;
  database = new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, DB_VERSION);
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains("meta")) db.createObjectStore("meta", { keyPath: "key" });
      if (!db.objectStoreNames.contains("outbox")) {
        const store = db.createObjectStore("outbox", { keyPath: "id" });
        store.createIndex("conversationId", "payload.conversationId", { unique: false });
      }
      if (!db.objectStoreNames.contains("messages")) {
        const store = db.createObjectStore("messages", { keyPath: "id" });
        store.createIndex("conversationId", "conversation_id", { unique: false });
      }
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error || new Error("LOCAL_DATABASE_OPEN_FAILED"));
  });
  return database;
}

async function requestResult<T>(request: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error || new Error("LOCAL_DATABASE_REQUEST_FAILED"));
  });
}
async function readMeta<T>(key: string, fallback: T): Promise<T> {
  const db = await openDatabase();
  const record = await requestResult(db.transaction("meta", "readonly").objectStore("meta").get(key)) as {key:string;value:T}|undefined;
  return record?.value ?? fallback;
}
async function writeMeta(key: string, value: unknown) {
  const db = await openDatabase();
  await requestResult(db.transaction("meta", "readwrite").objectStore("meta").put({ key, value }));
}
export async function queueMessage(operation: QueuedMessage) {
  const native = nativeInvoke<void>("local_queue_message", { operation });
  if (native) { await native; return; }
  const db = await openDatabase();
  await requestResult(db.transaction("outbox", "readwrite").objectStore("outbox").put(operation));
}
export async function pendingMessages(conversationId?: string): Promise<QueuedMessage[]> {
  const native = nativeInvoke<QueuedMessage[]>("local_list_outbox");
  if (native) {
    const records = await native;
    return records.filter(item => item.status !== "rejected" && (!conversationId || item.payload.conversationId === conversationId));
  }
  const db = await openDatabase();
  const store = db.transaction("outbox", "readonly").objectStore("outbox");
  const records = await requestResult(store.getAll()) as QueuedMessage[];
  return records.filter(item => item.status !== "rejected" && (!conversationId || item.payload.conversationId === conversationId));
}
export async function cacheMessages(messages: CachedMessage[]) {
  if (!messages.length) return;
  const native = nativeInvoke<void>("local_cache_messages", { messages });
  if (native) { await native; return; }
  const db = await openDatabase();
  const tx = db.transaction("messages", "readwrite");
  for (const message of messages) tx.objectStore("messages").put(message);
  await new Promise<void>((resolve, reject) => { tx.oncomplete=()=>resolve(); tx.onerror=()=>reject(tx.error); tx.onabort=()=>reject(tx.error); });
}
export async function cachedMessages(conversationId: string): Promise<CachedMessage[]> {
  const native = nativeInvoke<CachedMessage[]>("local_cached_messages", { conversationId });
  if (native) return native;
  const db = await openDatabase();
  const records = await requestResult(db.transaction("messages", "readonly").objectStore("messages").index("conversationId").getAll(conversationId)) as CachedMessage[];
  return records.sort((a,b)=>new Date(a.created_at).getTime()-new Date(b.created_at).getTime()).slice(-100);
}
export async function localDeviceId() {
  const native = nativeInvoke<string | null>("local_get_meta", { key: "deviceId" });
  if (native) return (await native) ?? null;
  return readMeta<string|null>("deviceId", null);
}
export async function saveDeviceId(id: string) {
  const native = nativeInvoke<void>("local_set_meta", { key: "deviceId", value: id });
  if (native) { await native; return; }
  await writeMeta("deviceId", id);
}
export async function syncCursor() {
  const native = nativeInvoke<number | null>("local_get_meta", { key: "syncCursor" });
  if (native) return (await native) ?? 0;
  return readMeta<number>("syncCursor", 0);
}
export async function saveSyncCursor(cursor: number) {
  const native = nativeInvoke<void>("local_set_meta", { key: "syncCursor", value: cursor });
  if (native) { await native; return; }
  await writeMeta("syncCursor", cursor);
}

export async function synchronize(token: string) {
  if (!navigator.onLine) return { sent: 0, received: 0, offline: true };
  let deviceId = await localDeviceId();
  if (!deviceId) {
    const registration = await fetch(apiUrl("/sync/devices/register"), {
      method: "POST", headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
      body: JSON.stringify({ deviceLabel: `${navigator.platform || "Browser"} · ${navigator.userAgent.slice(0,45)}` })
    });
    const data = await registration.json();
    if (!registration.ok) throw new Error(data.error || "DEVICE_REGISTRATION_FAILED");
    deviceId = data.device.id as string;
    await saveDeviceId(deviceId);
  }
  const queue = await pendingMessages();
  let sent = 0;
  for (let offset=0; offset<queue.length; offset+=50) {
    const batch = queue.slice(offset,offset+50);
    const response = await fetch(apiUrl("/sync/push"), {
      method: "POST", headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
      body: JSON.stringify({ deviceId, operations: batch })
    });
    const data = await response.json();
    if (!response.ok) throw new Error(data.error || "SYNC_PUSH_FAILED");
    const acknowledged: string[] = [];
    for (const outcome of data.outcomes as Array<{id:string;status:string;reason?:string}>) {
      if (outcome.status === "accepted" || outcome.status === "rejected") acknowledged.push(outcome.id);
      if (outcome.status === "accepted") sent++;
    }
    if (acknowledged.length) await acknowledgeOperations(acknowledged);
  }
  let cursor = await syncCursor();
  let received = 0;
  let hasMore = true;
  while (hasMore) {
    const pull = await fetch(apiUrl("/sync/pull"), {
      method: "POST", headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
      body: JSON.stringify({ deviceId, cursor, limit: 200 })
    });
    const pulled = await pull.json();
    if (!pull.ok) throw new Error(pulled.error || "SYNC_PULL_FAILED");
    const events = pulled.events as Array<{id:number;payload:{message?:CachedMessage}}>;
    await cacheMessages(events.map(event=>event.payload.message).filter((m):m is CachedMessage=>Boolean(m)));
    cursor = Number(pulled.nextCursor);
    await saveSyncCursor(cursor);
    received += events.length;
    hasMore = Boolean(pulled.hasMore);
    if (hasMore && events.length === 0) throw new Error("SYNC_CURSOR_DID_NOT_ADVANCE");
  }
  return { sent, received: received, offline: false };
}
