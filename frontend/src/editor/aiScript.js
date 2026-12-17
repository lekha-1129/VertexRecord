import { editedTimeToSource, getEditedDuration, nextId } from "./edl.js";
import { DEFAULT_TEXT_FONT } from "./fontCatalog.js";
import { seekVideo } from "./mediaProbe.js";

export const AI_VOICE_OPTIONS = [
  { id: "Kore", label: "Kore (Clear)" },
  { id: "Puck", label: "Puck (Upbeat)" },
  { id: "Charon", label: "Charon (Deep)" },
  { id: "Aoede", label: "Aoede (Warm)" },
  { id: "Fenrir", label: "Fenrir (Bold)" },
];

export async function sampleVideoFramesForAi(sourceBlob, segments, maxFrames = 14) {
  if (!sourceBlob) return [];
  const totalEdited = Math.max(0.2, getEditedDuration(segments));
  const count = Math.max(2, Math.min(maxFrames, Math.ceil(totalEdited / 2)));

  const url = URL.createObjectURL(sourceBlob);
  const video = document.createElement("video");
  video.muted = true;
  video.playsInline = true;
  video.preload = "metadata";

  try {
    await new Promise((resolve, reject) => {
      const onReady = () => {
        cleanup();
        resolve();
      };
      const onErr = () => {
        cleanup();
        reject(new Error("Could not load video for AI frame sampling"));
      };
      const cleanup = () => {
        video.removeEventListener("loadeddata", onReady);
        video.removeEventListener("error", onErr);
      };
      video.addEventListener("loadeddata", onReady);
      video.addEventListener("error", onErr);
      video.src = url;
    });

    const w = Math.min(960, video.videoWidth || 960);
    const h = Math.max(180, Math.round((w * (video.videoHeight || 540)) / Math.max(1, video.videoWidth || 960)));
    const canvas = document.createElement("canvas");
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext("2d", { alpha: false });

    const frames = [];
    for (let i = 0; i < count; i++) {
      const ratio = count === 1 ? 0.5 : i / (count - 1);
      const editedTime = Math.max(0, Math.min(totalEdited - 0.05, ratio * totalEdited));
      const { sourceTime } = editedTimeToSource(segments, editedTime);
      await seekVideo(video, sourceTime);
      ctx.drawImage(video, 0, 0, w, h);
      frames.push({
        time: Number(editedTime.toFixed(2)),
        dataUrl: canvas.toDataURL("image/jpeg", 0.82),
      });
    }
    return frames;
  } finally {
    video.removeAttribute("src");
    video.load();
    URL.revokeObjectURL(url);
  }
}

export function splitNarrationIntoCaptions(text, startTime, endTime, maxWordsPerChunk = 8) {
  const clean = String(text || "").trim().replace(/\s+/g, " ");
  if (!clean) return [];
  const words = clean.split(" ");
  const totalWords = words.length;
  const dur = Math.max(0.3, (Number(endTime) || 0) - (Number(startTime) || 0));

  const chunks = [];
  for (let i = 0; i < totalWords; i += maxWordsPerChunk) {
    chunks.push(words.slice(i, i + maxWordsPerChunk));
  }

  let cursor = Number(startTime) || 0;
  return chunks.map((chunkWords, idx) => {
    const isLast = idx === chunks.length - 1;
    const portion = (chunkWords.length / totalWords) * dur;
    const chunkStart = Number(cursor.toFixed(2));
    const chunkEnd = isLast
      ? Number(Math.max(chunkStart + 0.25, endTime).toFixed(2))
      : Number(Math.max(chunkStart + 0.25, cursor + portion).toFixed(2));
    cursor = chunkEnd;
    return {
      text: chunkWords.join(" "),
      startTime: chunkStart,
      endTime: chunkEnd,
    };
  });
}

export function buildTextOverlaysFromBeats(beats = [], beatTimings = null) {
  const timingMap = new Map();
  if (Array.isArray(beatTimings)) {
    for (const t of beatTimings) {
      if (t?.id) timingMap.set(t.id, t);
    }
  }

  const overlays = [];
  for (const beat of beats) {
    const timing = timingMap.get(beat.id);
    const start = timing ? timing.startTime : beat.startTime;
    const end = timing ? timing.endTime : beat.endTime;
    const chunks = splitNarrationIntoCaptions(beat.narration, start, end, 8);
    for (const chunk of chunks) {
      overlays.push({
        id: nextId("txt"),
        text: chunk.text,
        x: 0.5,
        y: 0.86,
        fontSize: 28,
        ...DEFAULT_TEXT_FONT,
        color: "#ffffff",
        bgColor: "#0b1026",
        bgOpacity: 0.78,
        startTime: chunk.startTime,
        endTime: chunk.endTime,
        aiGenerated: true,
        aiBeatId: beat.id,
      });
    }
  }
  return overlays;
}

export function mergeAiTextOverlays(existingOverlays = [], generatedOverlays = []) {
  const manual = (existingOverlays || []).filter((t) => !t.aiGenerated);
  return [...manual, ...generatedOverlays];
}

export function base64WavToFile(base64, filename = "AI Voiceover.wav") {
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  const blob = new Blob([bytes], { type: "audio/wav" });
  return new File([blob], filename, { type: "audio/wav" });
}
