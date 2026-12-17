import { api } from "../api";
import { supabase, supabaseAnonKey, supabaseUrl } from "../supabase";
import { invalidateRecordingsCache } from "./recordingsApi";

const TUS_CHUNK_SIZE = 6 * 1024 * 1024; // 6 MB chunks (Supabase Storage TUS recommended)
const TUS_THRESHOLD_BYTES = 6 * 1024 * 1024;

function encodeBase64(str) {
  return btoa(unescape(encodeURIComponent(str)));
}

function formatUploadSizeError(err, sizeBytes) {
  const msg = String(err?.message || err || "");
  const isTooLarge =
    err?.status === 413 ||
    err?.statusCode === "413" ||
    /payload too large|maximum allowed size|exceeded.*size|entity too large|413/i.test(msg);
  if (isTooLarge) {
    const mb = (sizeBytes / (1024 * 1024)).toFixed(1);
    return new Error(
      `Recording (${mb} MB) exceeds your cloud bucket's max file size limit. Download it locally or trim/export at a smaller quality.`
    );
  }
  return err instanceof Error ? err : new Error(msg || "Upload failed");
}

async function uploadToSupabaseResumable({
  bucket,
  storagePath,
  blob,
  mimeType,
  accessToken,
  onProgress,
}) {
  const baseUrl = supabaseUrl.replace(/\/+$/, "");
  const endpoint = `${baseUrl}/storage/v1/upload/resumable`;
  const metadata = [
    `bucketName ${encodeBase64(bucket)}`,
    `objectName ${encodeBase64(storagePath)}`,
    `contentType ${encodeBase64(mimeType)}`,
    `cacheControl ${encodeBase64("3600")}`,
  ].join(",");

  const createRes = await fetch(endpoint, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${accessToken}`,
      apikey: supabaseAnonKey,
      "Tus-Resumable": "1.0.0",
      "Upload-Length": String(blob.size),
      "Upload-Metadata": metadata,
      "x-upsert": "false",
    },
  });

  if (!createRes.ok) {
    const errText = await createRes.text().catch(() => "");
    const err = new Error(errText || `Upload init failed (${createRes.status})`);
    err.status = createRes.status;
    throw formatUploadSizeError(err, blob.size);
  }

  const location = createRes.headers.get("Location");
  if (!location) {
    throw new Error("Storage server did not return an upload Location");
  }
  const uploadUrl = location.startsWith("http")
    ? location
    : new URL(location, `${baseUrl}/storage/v1/`).toString();

  let offset = 0;
  while (offset < blob.size) {
    const end = Math.min(offset + TUS_CHUNK_SIZE, blob.size);
    const chunk = blob.slice(offset, end);

    let patchRes = null;
    let lastErr = null;
    for (let attempt = 0; attempt < 3; attempt++) {
      try {
        patchRes = await fetch(uploadUrl, {
          method: "PATCH",
          headers: {
            Authorization: `Bearer ${accessToken}`,
            apikey: supabaseAnonKey,
            "Tus-Resumable": "1.0.0",
            "Upload-Offset": String(offset),
            "Content-Type": "application/offset+octet-stream",
          },
          body: chunk,
        });
        if (patchRes.ok) break;
        if (patchRes.status >= 400 && patchRes.status < 500 && patchRes.status !== 408 && patchRes.status !== 429) {
          break;
        }
      } catch (networkErr) {
        lastErr = networkErr;
      }
      await new Promise((r) => setTimeout(r, 500 * Math.pow(2, attempt)));
    }

    if (!patchRes) {
      throw lastErr || new Error("Network error while uploading recording chunk");
    }
    if (!patchRes.ok) {
      const errText = await patchRes.text().catch(() => "");
      const err = new Error(errText || `Chunk upload failed (${patchRes.status})`);
      err.status = patchRes.status;
      throw formatUploadSizeError(err, blob.size);
    }

    const serverOffset = Number(patchRes.headers.get("Upload-Offset"));
    offset = Number.isFinite(serverOffset) && serverOffset > offset ? serverOffset : end;
    onProgress?.(Math.min(78, 15 + Math.round((offset / blob.size) * 63)));
  }
}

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
  selectedQuality,
  selectedWidth = 0,
  selectedHeight = 0,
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

    onProgress?.(15);
    if (blob.size >= TUS_THRESHOLD_BYTES && supabaseUrl && supabaseAnonKey) {
      const {
        data: { session },
      } = await supabase.auth.getSession();
      if (!session?.access_token) throw new Error("Please log in again");
      await uploadToSupabaseResumable({
        bucket: "recordings",
        storagePath,
        blob,
        mimeType,
        accessToken: session.access_token,
        onProgress,
      });
    } else {
      const { error: uploadErr } = await supabase.storage
        .from("recordings")
        .upload(storagePath, blob, { contentType: mimeType, upsert: false });
      if (uploadErr) throw formatUploadSizeError(uploadErr, blob.size);
    }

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

    invalidateRecordingsCache();
    onProgress?.(100);
    return { storagePath, fileName, format: resolvedFormat };
  }

  const fd = new FormData();
  fd.append("title", cleanTitle);
  fd.append("quality", resolvedQuality);
  fd.append("selected_quality", selectedQuality || quality || resolvedQuality);
  fd.append("selected_width", Math.round(Number(selectedWidth) || 0));
  fd.append("selected_height", Math.round(Number(selectedHeight) || 0));
  fd.append("fps", Math.round(Number(fps) || 30));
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
  invalidateRecordingsCache();
  onProgress?.(100);
  return { format: resolvedFormat };
}
