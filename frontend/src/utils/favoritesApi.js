import { supabase } from "../supabase";
import { api } from "../api";
import { listUserRecordings } from "./recordingsApi";
import { isMissingSchemaError } from "./supabaseErrors";

let userFavoritesUnavailable = false;

function getLocalFavoriteIds() {
  const keys = Object.keys(localStorage).filter((k) => k.startsWith("vc_fav_"));
  return new Set(
    keys
      .filter((k) => localStorage.getItem(k) === "true")
      .map((k) => k.replace("vc_fav_", ""))
  );
}

function toggleLocalFavorite(recordingId, forceValue) {
  const key = `vc_fav_${recordingId}`;
  const next = typeof forceValue === "boolean" ? forceValue : localStorage.getItem(key) !== "true";
  localStorage.setItem(key, String(next));
  return { favorited: next };
}

/**
 * Check if a recording is favorited by the current user.
 */
export async function isRecordingFavorited(userId, recordingId) {
  if (!recordingId) return false;
  if (!supabase || userFavoritesUnavailable || !userId) {
    return localStorage.getItem(`vc_fav_${recordingId}`) === "true";
  }
  const { data, error } = await supabase
    .from("user_favorites")
    .select("id")
    .eq("user_id", userId)
    .eq("recording_id", recordingId)
    .maybeSingle();
  if (error) {
    if (isMissingSchemaError(error)) {
      userFavoritesUnavailable = true;
      return localStorage.getItem(`vc_fav_${recordingId}`) === "true";
    }
    throw error;
  }
  return !!data;
}

/**
 * Fetch favorite recording IDs for the current user.
 */
export async function fetchUserFavoriteIds(userId) {
  if (!supabase || userFavoritesUnavailable) {
    return getLocalFavoriteIds();
  }
  if (!userId) {
    return new Set();
  }
  const { data, error } = await supabase
    .from("user_favorites")
    .select("recording_id")
    .eq("user_id", userId);
  if (error) {
    if (isMissingSchemaError(error)) {
      userFavoritesUnavailable = true;
      return getLocalFavoriteIds();
    }
    throw error;
  }
  return new Set((data || []).map((d) => d.recording_id));
}

/**
 * Toggle favorite for a recording. Returns { favorited: boolean }.
 * Uses optimistic UI pattern: caller applies change first, calls this, rolls back on error.
 */
export async function toggleFavorite(userId, recordingId) {
  if (!supabase || userFavoritesUnavailable) {
    return toggleLocalFavorite(recordingId);
  }

  const { data: { user } } = await supabase.auth.getUser();
  if (!user) throw new Error("Please log in again");
  const effectiveUserId = userId || user.id;

  const already = await isRecordingFavorited(effectiveUserId, recordingId);
  if (userFavoritesUnavailable) {
    return toggleLocalFavorite(recordingId);
  }

  if (already) {
    const { error } = await supabase
      .from("user_favorites")
      .delete()
      .eq("user_id", effectiveUserId)
      .eq("recording_id", recordingId);
    if (error) {
      if (isMissingSchemaError(error)) {
        userFavoritesUnavailable = true;
        return toggleLocalFavorite(recordingId, false);
      }
      throw error;
    }
    return { favorited: false };
  } else {
    const { error } = await supabase
      .from("user_favorites")
      .insert({ user_id: effectiveUserId, recording_id: recordingId });
    if (error) {
      if (isMissingSchemaError(error)) {
        userFavoritesUnavailable = true;
        return toggleLocalFavorite(recordingId, true);
      }
      throw error;
    }
    return { favorited: true };
  }
}

/**
 * Fetch recordings that the current user has favorited, joined with recordings metadata.
 */
export async function fetchFavoritedRecordings(userId) {
  if (!supabase || userFavoritesUnavailable) {
    const list = supabase
      ? await listUserRecordings(userId)
      : (await api.get("/recordings")).data || [];
    const favIds = getLocalFavoriteIds();
    return list.filter((r) => favIds.has(String(r.id)));
  }
  if (!userId) return [];

  const { data, error } = await supabase
    .from("user_favorites")
    .select(`
      recording_id,
      recordings (*)
    `)
    .eq("user_id", userId)
    .order("created_at", { ascending: false });
  if (error) {
    if (isMissingSchemaError(error)) {
      userFavoritesUnavailable = true;
      const list = await listUserRecordings(userId);
      const favIds = getLocalFavoriteIds();
      return list.filter((r) => favIds.has(String(r.id)));
    }
    throw error;
  }
  return (data || []).map((row) => row.recordings).filter(Boolean);
}
