import { supabase } from "../supabase";
import { saveLocalRecording } from "./localRecordingsStore";
import { invalidateRecordingsCache } from "./recordingsApi";

export function inferQualityLabel(width, height, fallback = "720p") {
  const h = Number(height) || 0;
  if (!h) return fallback || "720p";
  if (h <= 180) return "144p";
  if (h <= 300) return "240p";
  if (h <= 540) return "480p";
  if (h <= 800) return "720p";
  if (h <= 1150) return "1080p";
  if (h <= 1600) return "2k";
  return "4k";
}

export async function saveRecordingToCloud({
  blob,
  title,
  quality,
  duration,
  width = 0,
  height = 0,
  fps = 30,
  format,
  onProgress,
}) {
  const cleanTitle = String(title || "").trim().replace(/\s+/g, " ");
  if (!cleanTitle) throw new Error("Give your recording a title");
  if (cleanTitle.length > 100) throw new Error("Title can be at most 100 characters");
  if (!blob || !blob.size) throw new Error("Recording file is empty");

  const resolvedFormat =
    format || (blob.type && blob.type.includes("mp4") ? "mp4" : "webm");
  const mimeType =
    blob.type || (resolvedFormat === "mp4" ? "video/mp4" : "video/webm");
  const resolvedQuality = inferQualityLabel(width, height, quality);
  const roundedDuration = Math.max(1, Math.round(Number(duration) || 1));

  onProgress?.(10);

  let userId = "__local__";
  if (supabase) {
    try {
      const { data } = await supabase.auth.getUser();
      if (data?.user?.id) userId = data.user.id;
    } catch {
      // Fallback to local user key if auth lookup fails
    }
  }

  onProgress?.(40);

  const saved = await saveLocalRecording({
    userId,
    blob,
    title: cleanTitle,
    quality: resolvedQuality,
    width: Math.round(Number(width) || 0),
    height: Math.round(Number(height) || 0),
    fps: Math.round(Number(fps) || 30),
    format: resolvedFormat,
    mimeType,
    durationSeconds: roundedDuration,
  });

  invalidateRecordingsCache();
  onProgress?.(100);
  return {
    id: saved.id,
    storagePath: saved.storagePath,
    fileName: saved.fileName,
    format: saved.format,
  };
}
