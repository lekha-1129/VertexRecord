import { api } from "../api";
import { supabase } from "../supabase";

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

  onProgress?.(5);

  if (supabase) {
    const {
      data: { user },
      error: authErr,
    } = await supabase.auth.getUser();
    if (authErr || !user) throw new Error("Please log in again");

    const fileName = `recording_${Date.now()}.${resolvedFormat}`;
    const storagePath = `${user.id}/${fileName}`;

    onProgress?.(20);
    const { error: uploadErr } = await supabase.storage
      .from("recordings")
      .upload(storagePath, blob, { contentType: mimeType, upsert: false });
    if (uploadErr) throw uploadErr;

    onProgress?.(80);
    const { error: dbErr } = await supabase.from("recordings").insert({
      user_id: user.id,
      title: cleanTitle,
      quality: resolvedQuality,
      width: Math.round(Number(width) || 0),
      height: Math.round(Number(height) || 0),
      fps: Math.round(Number(fps) || 30),
      format: resolvedFormat,
      duration_seconds: roundedDuration,
      size_bytes: blob.size,
      mime_type: mimeType,
      file_name: fileName,
      storage_path: storagePath,
      is_backed_up: true,
    });

    if (dbErr) {
      // Clean up orphaned object if metadata insert fails so retry is clean
      await supabase.storage.from("recordings").remove([storagePath]).catch(() => {});
      throw dbErr;
    }

    onProgress?.(100);
    return { storagePath, fileName, format: resolvedFormat };
  }

  const fd = new FormData();
  fd.append("title", cleanTitle);
  fd.append("quality", resolvedQuality);
  fd.append("duration", roundedDuration);
  fd.append("width", Math.round(Number(width) || 0));
  fd.append("height", Math.round(Number(height) || 0));
  fd.append("file", blob, `recording.${resolvedFormat}`);

  await api.post("/recordings", fd, {
    timeout: 0,
    onUploadProgress: (e) => {
      const pct = Math.round((e.loaded * 100) / (e.total || blob.size));
      onProgress?.(Math.min(99, pct));
    },
  });
  onProgress?.(100);
  return { format: resolvedFormat };
}
