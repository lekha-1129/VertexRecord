import { supabase } from "../supabase";
import { isMissingSchemaError } from "./supabaseErrors";

export const STATS_UPDATED_EVENT = "vertex-stats-updated";

const STORAGE_PREFIX = "vr_recording_stats_";
let remoteMetricsUnavailable = false;

function getStorageKey(userId) {
  return `${STORAGE_PREFIX}${userId || "anon"}`;
}

function readLocalStats(userId) {
  try {
    const raw = localStorage.getItem(getStorageKey(userId));
    if (!raw) return { totalViews: 0, totalDownloads: 0, byId: {} };
    const parsed = JSON.parse(raw);
    return {
      totalViews: Math.max(0, Number(parsed?.totalViews) || 0),
      totalDownloads: Math.max(0, Number(parsed?.totalDownloads) || 0),
      byId: parsed?.byId && typeof parsed.byId === "object" ? parsed.byId : {},
    };
  } catch {
    return { totalViews: 0, totalDownloads: 0, byId: {} };
  }
}

function writeLocalStats(userId, stats) {
  try {
    localStorage.setItem(getStorageKey(userId), JSON.stringify(stats));
  } catch {
    // Ignore storage quota errors
  }
  window.dispatchEvent(new CustomEvent(STATS_UPDATED_EVENT, { detail: { userId, stats } }));
}

async function incrementRemoteColumn(recId, column, nextLocalValue) {
  if (!supabase || !recId || remoteMetricsUnavailable) return;
  try {
    const { data, error } = await supabase
      .from("recordings")
      .select(column)
      .eq("id", recId)
      .maybeSingle();

    if (error) {
      if (isMissingSchemaError(error)) remoteMetricsUnavailable = true;
      return;
    }

    const currentRemote = Math.max(0, Number(data?.[column]) || 0);
    const nextValue = Math.max(currentRemote + 1, nextLocalValue);
    const { error: updateError } = await supabase
      .from("recordings")
      .update({ [column]: nextValue })
      .eq("id", recId);

    if (updateError && isMissingSchemaError(updateError)) {
      remoteMetricsUnavailable = true;
    }
  } catch {
    // Non-blocking best-effort sync
  }
}

export function getRecordingStats(userId, items = []) {
  const local = readLocalStats(userId);
  let dbViews = 0;
  let dbDownloads = 0;

  if (Array.isArray(items)) {
    for (const item of items) {
      dbViews += Math.max(0, Number(item?.views_count) || 0);
      dbDownloads += Math.max(0, Number(item?.downloads_count) || 0);
    }
  }

  return {
    totalViews: Math.max(local.totalViews, dbViews),
    totalDownloads: Math.max(local.totalDownloads, dbDownloads),
  };
}

export function recordView(userId, recId) {
  const stats = readLocalStats(userId);
  stats.totalViews += 1;
  let nextRecViews = 1;
  if (recId) {
    const prev = stats.byId[recId] || { views: 0, downloads: 0 };
    nextRecViews = (Number(prev.views) || 0) + 1;
    stats.byId[recId] = { ...prev, views: nextRecViews };
  }
  writeLocalStats(userId, stats);
  if (recId) incrementRemoteColumn(recId, "views_count", nextRecViews);
  return stats;
}

export function recordDownload(userId, recId) {
  const stats = readLocalStats(userId);
  stats.totalDownloads += 1;
  let nextRecDownloads = 1;
  if (recId) {
    const prev = stats.byId[recId] || { views: 0, downloads: 0 };
    nextRecDownloads = (Number(prev.downloads) || 0) + 1;
    stats.byId[recId] = { ...prev, downloads: nextRecDownloads };
  }
  writeLocalStats(userId, stats);
  if (recId) incrementRemoteColumn(recId, "downloads_count", nextRecDownloads);
  return stats;
}
