import { api } from "../api";
import { supabase } from "../supabase";
import { isMissingSchemaError } from "./supabaseErrors";

let recordingsTableUnavailable = false;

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
export async function listUserRecordings(userId) {
  if (supabase) {
    if (recordingsTableUnavailable) return [];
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
        // Retry without created_at ordering in case only that column is missing
        let fallbackQuery = supabase.from("recordings").select("*");
        if (userId) {
          fallbackQuery = fallbackQuery.eq("user_id", userId);
        }
        const { data: fbData, error: fbError } = await fallbackQuery;
        if (!fbError) return fbData || [];
        if (isMissingSchemaError(fbError)) {
          recordingsTableUnavailable = true;
          return [];
        }
        throw fbError;
      }
      throw error;
    }
    return data || [];
  }
  const res = await api.get("/recordings");
  return res.data || [];
}

/**
 * Fetch a single recording's metadata by ID (used when restoring /editor/:id on refresh).
 */
export async function getRecordingById(id, userId) {
  if (!id) return null;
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
  if (!supabase || !Array.isArray(recordings) || recordings.length === 0) {
    return {};
  }
  const paths = recordings.map((r) => r.storage_path).filter(Boolean);
  if (paths.length === 0) return {};

  const { data, error } = await supabase.storage
    .from("recordings")
    .createSignedUrls(paths, 3600);

  if (error || !Array.isArray(data)) return {};

  const map = {};
  for (const item of data) {
    if (item?.path && item?.signedUrl) {
      map[item.path] = item.signedUrl;
    }
  }
  return map;
}

/**
 * Download the recording video Blob from Supabase Storage or FastAPI backend.
 */
export async function fetchRecordingBlob(rec) {
  if (supabase) {
    if (!rec.storage_path) {
      throw new Error("No cloud recording file found for this entry");
    }
    const { data, error } = await supabase.storage
      .from("recordings")
      .download(rec.storage_path);
    if (error) throw error;
    return data;
  }
  const res = await api.get(`/recordings/${rec.id}/file`, {
    responseType: "blob",
    timeout: 0,
  });
  return res.data;
}

/**
 * Rename a recording's title.
 */
export async function renameRecording(recId, rawTitle) {
  const cleanTitle = String(rawTitle || "").trim().replace(/\s+/g, " ");
  if (!cleanTitle) throw new Error("Title cannot be empty");
  if (cleanTitle.length > 100) throw new Error("Title can be at most 100 characters");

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
