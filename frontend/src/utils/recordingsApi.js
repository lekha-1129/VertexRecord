import { api } from "../api";
import { supabase } from "../supabase";
import { isMissingSchemaError } from "./supabaseErrors";
import {
  deleteLocalRecording,
  getLocalRecordingBlob,
  getLocalRecordingById,
  listLocalRecordings,
  renameLocalRecording,
} from "./localRecordingsStore";

function isLocalRec(rec) {
  return Boolean(
    rec?.is_local ||
      String(rec?.id || "").startsWith("local_") ||
      String(rec?.storage_path || "").startsWith("local://")
  );
}

let recordingsTableUnavailable = false;
const MAX_CACHED_BLOBS = 2;
const MAX_CACHE_SINGLE_BYTES = 250 * 1024 * 1024;
const RECORDINGS_LIST_CACHE_TTL_MS = 60_000;
const recordingBlobCache = new Map();
const recordingsListCache = new Map(); // userIdKey -> { data, ts }
const thumbUrlsCache = new Map(); // storagePath -> { url, expiresAt }

export function invalidateRecordingsCache() {
  recordingsListCache.clear();
}

function getCachedBlob(key) {
  if (!key || !recordingBlobCache.has(key)) return null;
  const blob = recordingBlobCache.get(key);
  recordingBlobCache.delete(key);
  recordingBlobCache.set(key, blob);
  return blob;
}

function setCachedBlob(key, blob) {
  if (!key || !blob || !blob.size || blob.size > MAX_CACHE_SINGLE_BYTES) return;
  if (recordingBlobCache.has(key)) recordingBlobCache.delete(key);
  recordingBlobCache.set(key, blob);
  while (recordingBlobCache.size > MAX_CACHED_BLOBS) {
    const oldest = recordingBlobCache.keys().next().value;
    recordingBlobCache.delete(oldest);
  }
}

/**
 * Extract uppercase video format label (e.g. "MP4" or "WEBM") from a recording record.
 */
export function getRecordingFormat(rec) {
  if (!rec) return "WEBM";
  if (rec.format) return String(rec.format).toUpperCase();
  if (rec.mime_type?.includes("mp4")) return "MP4";
  if (rec.file_name?.toLowerCase().endsWith(".mp4")) return "MP4";
  return "WEBM";
}

/**
 * Fetch all recordings belonging to the currently authenticated user.
 */
export async function listUserRecordings(userId, { force = false } = {}) {
  const listKey = String(userId || "__anon__");
  if (!force) {
    const cached = recordingsListCache.get(listKey);
    if (cached && Date.now() - cached.ts < RECORDINGS_LIST_CACHE_TTL_MS) {
      return cached.data;
    }
  }

  const localRows = await listLocalRecordings(userId).catch(() => []);
  let cloudRows = [];

  if (supabase && !recordingsTableUnavailable) {
    try {
      let query = supabase
        .from("recordings")
        .select("*")
        .order("created_at", { ascending: false });
      if (userId) {
        query = query.eq("user_id", userId);
      }
      const { data, error } = await query;
      if (error) {
        if (isMissingSchemaError(error)) {
          let fallbackQuery = supabase.from("recordings").select("*");
          if (userId) {
            fallbackQuery = fallbackQuery.eq("user_id", userId);
          }
          const { data: fbData, error: fbError } = await fallbackQuery;
          if (!fbError) {
            cloudRows = fbData || [];
          } else if (isMissingSchemaError(fbError)) {
            recordingsTableUnavailable = true;
          }
        }
      } else {
        cloudRows = data || [];
      }
    } catch {
      // Ignore cloud errors so local recordings remain available
    }
  } else if (!supabase) {
    try {
      const res = await api.get("/recordings");
      cloudRows = res.data || [];
    } catch {
      // Ignore API errors so local recordings remain available
    }
  }

  const rows = [...localRows, ...cloudRows].sort(
    (a, b) => new Date(b.created_at || 0) - new Date(a.created_at || 0)
  );
  recordingsListCache.set(listKey, { data: rows, ts: Date.now() });
  return rows;
}

/**
 * Fetch a single recording's metadata by ID (used when restoring /editor/:id on refresh).
 */
export async function getRecordingById(id, userId) {
  if (!id) return null;
  const localRec = await getLocalRecordingById(id, userId).catch(() => null);
  if (localRec) return localRec;

  if (supabase) {
    if (recordingsTableUnavailable) return null;
    let query = supabase.from("recordings").select("*").eq("id", id);
    if (userId) {
      query = query.eq("user_id", userId);
    }
    const { data, error } = await query.maybeSingle();
    if (error) {
      if (isMissingSchemaError(error)) {
        recordingsTableUnavailable = true;
        return null;
      }
      throw error;
    }
    return data || null;
  }
  const all = await listUserRecordings(userId);
  return all.find((r) => String(r.id) === String(id)) || null;
}

/**
 * Batch-create signed URLs for Supabase storage recordings so cards can render video frame thumbnails.
 */
export async function getRecordingThumbnailUrls(recordings) {
  if (!Array.isArray(recordings) || recordings.length === 0) {
    return {};
  }
  const now = Date.now();
  const map = {};
  const missingCloudPaths = [];

  for (const r of recordings) {
    const p = r?.storage_path || (isLocalRec(r) ? `local://${r.id}` : "");
    if (!p) continue;
    const hit = thumbUrlsCache.get(p);
    if (hit && hit.expiresAt > now + 60_000) {
      map[p] = hit.url;
      continue;
    }
    if (isLocalRec(r)) {
      try {
        const blob = await getLocalRecordingBlob(r.id);
        const url = URL.createObjectURL(blob);
        thumbUrlsCache.set(p, { url, expiresAt: now + 3600 * 1000, isObjectUrl: true });
        map[p] = url;
      } catch {
        // Ignore missing local blob for thumbnail
      }
    } else if (supabase) {
      missingCloudPaths.push(p);
    }
  }

  if (!supabase || missingCloudPaths.length === 0) return map;

  const { data, error } = await supabase.storage
    .from("recordings")
    .createSignedUrls(missingCloudPaths, 3600);

  if (error || !Array.isArray(data)) return map;

  const expiresAt = now + 3600 * 1000;
  for (const item of data) {
    if (item?.path && item?.signedUrl) {
      map[item.path] = item.signedUrl;
      thumbUrlsCache.set(item.path, { url: item.signedUrl, expiresAt });
    }
  }
  return map;
}

export function getCachedRecordingBlob(rec) {
  const cacheKey = rec?.storage_path || String(rec?.id || "");
  return getCachedBlob(cacheKey);
}

/**
 * Download the recording video Blob from Supabase Storage or FastAPI backend,
 * caching recent blobs in memory and reporting download progress (0-100).
 */
export async function fetchRecordingBlob(rec, onProgress) {
  const cacheKey = rec?.storage_path || String(rec?.id || "");
  const cached = getCachedBlob(cacheKey);
  if (cached) {
    onProgress?.(100);
    return cached;
  }

  let blob = null;
  if (isLocalRec(rec)) {
    blob = await getLocalRecordingBlob(rec.id);
  } else if (supabase) {
    if (!rec.storage_path) {
      throw new Error("No cloud recording file found for this entry");
    }
    const { data: signed } = await supabase.storage
      .from("recordings")
      .createSignedUrl(rec.storage_path, 300);

    if (signed?.signedUrl) {
      const resp = await fetch(signed.signedUrl);
      if (!resp.ok) {
        throw new Error(`Failed to download recording (${resp.status})`);
      }
      const total = Number(resp.headers.get("content-length")) || Number(rec.size_bytes) || 0;
      if (resp.body && typeof resp.body.getReader === "function") {
        const reader = resp.body.getReader();
        const chunks = [];
        let loaded = 0;
        while (true) {
          const { done, value } = await reader.read();
          if (done) break;
          if (value) {
            chunks.push(value);
            loaded += value.byteLength;
            if (total > 0) {
              onProgress?.(Math.min(99, Math.round((loaded / total) * 100)));
            }
          }
        }
        const mime = rec.mime_type || resp.headers.get("content-type") || "video/webm";
        blob = new Blob(chunks, { type: mime });
      } else {
        blob = await resp.blob();
      }
    } else {
      const { data, error } = await supabase.storage
        .from("recordings")
        .download(rec.storage_path);
      if (error) throw error;
      blob = data;
    }
  } else {
    const res = await api.get(`/recordings/${rec.id}/file`, {
      responseType: "blob",
      timeout: 0,
      onDownloadProgress: (e) => {
        const total = e.total || Number(rec.size_bytes) || 0;
        if (total > 0) {
          onProgress?.(Math.min(99, Math.round((e.loaded * 100) / total)));
        }
      },
    });
    blob = res.data;
  }

  setCachedBlob(cacheKey, blob);
  onProgress?.(100);
  return blob;
}

/**
 * Rename a recording's title.
 */
export async function renameRecording(recId, rawTitle) {
  invalidateRecordingsCache();
  const cleanTitle = String(rawTitle || "").trim().replace(/\s+/g, " ");
  if (!cleanTitle) throw new Error("Title cannot be empty");
  if (cleanTitle.length > 100) throw new Error("Title can be at most 100 characters");

  if (String(recId || "").startsWith("local_")) {
    return renameLocalRecording(recId, cleanTitle);
  }

  if (supabase) {
    if (recordingsTableUnavailable) {
      throw new Error("Recordings table is unavailable");
    }
    const { data, error } = await supabase
      .from("recordings")
      .update({ title: cleanTitle })
      .eq("id", recId)
      .select()
      .single();
    if (error) {
      if (isMissingSchemaError(error)) {
        recordingsTableUnavailable = true;
      }
      throw error;
    }
    return data;
  }

  const res = await api.patch(`/recordings/${recId}`, { title: cleanTitle });
  return res.data;
}

/**
 * Permanently delete a recording from storage and database.
 */
export async function deleteRecording(rec) {
  invalidateRecordingsCache();
  const cacheKey = rec?.storage_path || String(rec?.id || "");
  if (cacheKey) recordingBlobCache.delete(cacheKey);
  if (isLocalRec(rec)) {
    const p = rec?.storage_path || `local://${rec?.id}`;
    const thumbHit = thumbUrlsCache.get(p);
    if (thumbHit?.isObjectUrl && thumbHit.url) {
      URL.revokeObjectURL(thumbHit.url);
    }
    thumbUrlsCache.delete(p);
    await deleteLocalRecording(rec.id);
    return;
  }
  if (supabase) {
    if (recordingsTableUnavailable) return;
    if (rec.storage_path) {
      await supabase.storage.from("recordings").remove([rec.storage_path]).catch(() => {});
    }
    const { error } = await supabase.from("recordings").delete().eq("id", rec.id);
    if (error) {
      if (isMissingSchemaError(error)) {
        recordingsTableUnavailable = true;
        return;
      }
      throw error;
    }
    return;
  }
  await api.delete(`/recordings/${rec.id}`);
}

/**
 * Build the recording payload expected by VideoEditor from a saved recording and its Blob.
 */
export function toEditorRecording(rec, blob) {
  return {
    id: rec.id,
    blob,
    duration: rec.duration_seconds || 1,
    width: rec.width || 0,
    height: rec.height || 0,
    quality: rec.quality || "720p",
    fps: rec.fps || 30,
    title: rec.title,
  };
}
