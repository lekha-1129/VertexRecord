const DB_NAME = "vertex_record_local_db";
const DB_VERSION = 1;
const META_STORE = "recordings";
const BLOB_STORE = "recording_blobs";

function openDb() {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === "undefined") {
      reject(new Error("Local browser storage (IndexedDB) is unavailable"));
      return;
    }
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(META_STORE)) {
        const meta = db.createObjectStore(META_STORE, { keyPath: "id" });
        meta.createIndex("user_id", "user_id", { unique: false });
        meta.createIndex("created_at", "created_at", { unique: false });
      }
      if (!db.objectStoreNames.contains(BLOB_STORE)) {
        db.createObjectStore(BLOB_STORE, { keyPath: "id" });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error || new Error("Failed to open local storage"));
  });
}

function txDone(tx) {
  return new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error || new Error("Local storage transaction failed"));
    tx.onabort = () => reject(tx.error || new Error("Local storage transaction aborted"));
  });
}

function reqPromise(req) {
  return new Promise((resolve, reject) => {
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error || new Error("Local storage request failed"));
  });
}

export async function saveLocalRecording({
  userId,
  blob,
  title,
  quality,
  width = 0,
  height = 0,
  fps = 30,
  format = "webm",
  mimeType = "video/webm",
  durationSeconds = 1,
}) {
  const db = await openDb();
  const id = `local_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
  const fileName = `recording_${Date.now()}.${format}`;
  const storagePath = `local://${id}`;
  const record = {
    id,
    user_id: userId || "__local__",
    title,
    quality,
    width,
    height,
    fps,
    format,
    duration_seconds: durationSeconds,
    size_bytes: blob.size,
    mime_type: mimeType,
    file_name: fileName,
    storage_path: storagePath,
    is_backed_up: false,
    is_local: true,
    created_at: new Date().toISOString(),
  };

  const tx = db.transaction([META_STORE, BLOB_STORE], "readwrite");
  tx.objectStore(META_STORE).put(record);
  tx.objectStore(BLOB_STORE).put({ id, blob });
  await txDone(tx);

  return { id, storagePath, fileName, format, record };
}

export async function listLocalRecordings(userId) {
  const db = await openDb();
  const tx = db.transaction(META_STORE, "readonly");
  const all = await reqPromise(tx.objectStore(META_STORE).getAll());
  await txDone(tx);

  const filtered = userId
    ? all.filter((r) => !r.user_id || r.user_id === "__local__" || r.user_id === userId)
    : all;

  return filtered.sort((a, b) => new Date(b.created_at || 0) - new Date(a.created_at || 0));
}

export async function getLocalRecordingById(id, userId) {
  if (!id) return null;
  const db = await openDb();
  const tx = db.transaction(META_STORE, "readonly");
  const rec = await reqPromise(tx.objectStore(META_STORE).get(String(id)));
  await txDone(tx);
  if (!rec) return null;
  if (userId && rec.user_id && rec.user_id !== "__local__" && rec.user_id !== userId) {
    return null;
  }
  return rec;
}

export async function getLocalRecordingBlob(id) {
  if (!id) throw new Error("Missing local recording ID");
  const db = await openDb();
  const tx = db.transaction(BLOB_STORE, "readonly");
  const entry = await reqPromise(tx.objectStore(BLOB_STORE).get(String(id)));
  await txDone(tx);
  if (!entry?.blob) {
    throw new Error("Local recording file not found in browser storage");
  }
  return entry.blob;
}

export async function renameLocalRecording(id, newTitle) {
  const db = await openDb();
  const tx = db.transaction(META_STORE, "readwrite");
  const store = tx.objectStore(META_STORE);
  const rec = await reqPromise(store.get(String(id)));
  if (!rec) {
    throw new Error("Recording not found in local storage");
  }
  const updated = { ...rec, title: newTitle };
  store.put(updated);
  await txDone(tx);
  return updated;
}

export async function deleteLocalRecording(id) {
  const db = await openDb();
  const tx = db.transaction([META_STORE, BLOB_STORE], "readwrite");
  tx.objectStore(META_STORE).delete(String(id));
  tx.objectStore(BLOB_STORE).delete(String(id));
  await txDone(tx);
}
