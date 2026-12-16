/**
 * Browser media inspection, WebM duration resolution, thumbnail strip generation,
 * codec capability probing, and deterministic smart metadata helpers.
 */

export function seekVideo(video, time) {
  return new Promise((resolve, reject) => {
    const target = Math.max(0, Number(time) || 0);
    if (Math.abs(video.currentTime - target) < 0.002 && video.readyState >= 2) {
      resolve();
      return;
    }
    let settled = false;
    const timer = setTimeout(() => {
      if (settled) return;
      settled = true;
      cleanup();
      resolve();
    }, 3000);

    const onSeeked = () => {
      if (settled) return;
      settled = true;
      cleanup();
      resolve();
    };
    const onError = () => {
      if (settled) return;
      settled = true;
      cleanup();
      reject(new Error("Video seek failed"));
    };
    const cleanup = () => {
      clearTimeout(timer);
      video.removeEventListener("seeked", onSeeked);
      video.removeEventListener("error", onError);
    };

    video.addEventListener("seeked", onSeeked);
    video.addEventListener("error", onError);
    video.currentTime = target;
  });
}

export function computeWaveformPeaks(audioBuffer, binCount = 96) {
  if (!audioBuffer || !audioBuffer.numberOfChannels || !audioBuffer.length) return [];
  const channels = audioBuffer.numberOfChannels;
  const totalLen = audioBuffer.length;
  const bins = Math.max(8, Math.min(binCount, totalLen));
  const step = Math.max(1, Math.floor(totalLen / bins));
  const chData = [];
  for (let c = 0; c < channels; c++) chData.push(audioBuffer.getChannelData(c));

  const peaks = new Array(bins).fill(0);
  let maxPeak = 0.001;
  for (let i = 0; i < bins; i++) {
    const start = i * step;
    const end = Math.min(totalLen, start + step);
    let peak = 0;
    const stride = Math.max(1, Math.floor((end - start) / 48));
    for (let j = start; j < end; j += stride) {
      for (let c = 0; c < channels; c++) {
        const v = Math.abs(chData[c][j]);
        if (v > peak) peak = v;
      }
    }
    peaks[i] = peak;
    if (peak > maxPeak) maxPeak = peak;
  }
  return peaks.map((p) => Number(Math.min(1, p / maxPeak).toFixed(3)));
}

export async function probeAudioFile(file) {
  if (!file) return { duration: 0, peaks: [] };
  let duration = 0;
  let peaks = [];

  const OAC = window.OfflineAudioContext || window.webkitOfflineAudioContext;
  const AC = window.AudioContext || window.webkitAudioContext;
  if ((OAC || AC) && file.size <= 150 * 1024 * 1024) {
    let ctx = null;
    try {
      ctx = OAC ? new OAC(1, 1, 44100) : new AC();
      const decoded = await ctx.decodeAudioData(await file.arrayBuffer());
      duration = Number((decoded.duration || 0).toFixed(3));
      peaks = computeWaveformPeaks(decoded, 96);
    } catch {
      // Fall through to <audio> element metadata duration probe
    } finally {
      if (ctx && typeof ctx.close === "function") {
        await ctx.close().catch(() => {});
      }
    }
  }

  if (!duration || !Number.isFinite(duration)) {
    const url = URL.createObjectURL(file);
    const el = document.createElement("audio");
    el.preload = "metadata";
    try {
      duration = await new Promise((resolve) => {
        const done = () => {
          el.removeEventListener("loadedmetadata", done);
          el.removeEventListener("error", done);
          resolve(Number.isFinite(el.duration) && el.duration > 0 ? Number(el.duration.toFixed(3)) : 0);
        };
        el.addEventListener("loadedmetadata", done);
        el.addEventListener("error", done);
        el.src = url;
        setTimeout(done, 2500);
      });
    } finally {
      el.removeAttribute("src");
      el.load();
      URL.revokeObjectURL(url);
    }
  }

  return { duration, peaks };
}

export async function probeVideoBlob(blob, fallbackMeta = {}) {
  const url = URL.createObjectURL(blob);
  const video = document.createElement("video");
  video.preload = "auto";
  video.muted = true;
  video.playsInline = true;

  try {
    await new Promise((resolve, reject) => {
      const onLoaded = () => { cleanup(); resolve(); };
      const onErr = () => {
        const msg = video.error ? `${video.error.message || "code " + video.error.code}` : "unknown";
        cleanup();
        reject(new Error(`Could not load video metadata (${msg})`));
      };
      const cleanup = () => {
        video.removeEventListener("loadedmetadata", onLoaded);
        video.removeEventListener("error", onErr);
      };
      video.addEventListener("loadedmetadata", onLoaded);
      video.addEventListener("error", onErr);
      video.src = url;
    });

    // Chrome/Firefox MediaRecorder WebM blobs often report duration === Infinity until seeked
    let duration = video.duration;
    if (!Number.isFinite(duration) || duration <= 0) {
      await new Promise((resolve) => {
        let done = false;
        const finish = () => {
          if (done) return;
          done = true;
          video.removeEventListener("timeupdate", finish);
          video.removeEventListener("seeked", finish);
          resolve();
        };
        video.addEventListener("timeupdate", finish);
        video.addEventListener("seeked", finish);
        video.currentTime = 1e101;
        setTimeout(finish, 1500);
      });
      duration = video.duration;
      await seekVideo(video, 0).catch(() => {});
    }

    if (!Number.isFinite(duration) || duration <= 0) {
      duration = Number(fallbackMeta.duration) || 1;
    }

    const width = video.videoWidth || Number(fallbackMeta.width) || 1280;
    const height = video.videoHeight || Number(fallbackMeta.height) || 720;

    // Detect if an audio track is present & extract waveform peaks cleanly without user-gesture traps
    let hasAudio = false;
    let audioPeaks = [];

    if (typeof video.mozHasAudio === "boolean" && video.mozHasAudio) {
      hasAudio = true;
    } else if (video.audioTracks && video.audioTracks.length > 0) {
      hasAudio = true;
    }

    const OAC = window.OfflineAudioContext || window.webkitOfflineAudioContext;
    const AC = window.AudioContext || window.webkitAudioContext;
    if ((OAC || AC) && blob.size <= 150 * 1024 * 1024) {
      let ctx = null;
      try {
        ctx = OAC ? new OAC(1, 1, 44100) : new AC();
        const buf = await blob.arrayBuffer();
        const decoded = await ctx.decodeAudioData(buf);
        if (decoded.numberOfChannels > 0 && decoded.length > 0) {
          hasAudio = true;
          audioPeaks = computeWaveformPeaks(decoded, 96);
        }
      } catch {
        // Container decode failed in decodeAudioData; fall back to <video> element probing below
      } finally {
        if (ctx && typeof ctx.close === "function") {
          await ctx.close().catch(() => {});
        }
      }
    } else if (blob.size > 150 * 1024 * 1024) {
      hasAudio = true;
    }

    // Chromium fallback: captureStream() and webkitAudioDecodedByteCount work on MP4/WebM/MKV containers
    if (!hasAudio) {
      try {
        if (video.readyState < 2) {
          await new Promise((resolve) => {
            const finish = () => {
              video.removeEventListener("loadeddata", finish);
              video.removeEventListener("error", finish);
              resolve();
            };
            video.addEventListener("loadeddata", finish);
            video.addEventListener("error", finish);
            setTimeout(finish, 1200);
          });
        }
        const capStream = typeof video.captureStream === "function"
          ? video.captureStream()
          : typeof video.mozCaptureStream === "function"
          ? video.mozCaptureStream()
          : null;
        if (capStream && capStream.getAudioTracks().length > 0) {
          hasAudio = true;
          capStream.getTracks().forEach((t) => t.stop());
        } else if (typeof video.webkitAudioDecodedByteCount === "number") {
          if (video.webkitAudioDecodedByteCount > 0) {
            hasAudio = true;
          } else {
            try {
              await video.play();
              await new Promise((r) => setTimeout(r, 90));
              video.pause();
            } catch { /* muted autoplay fallback */ }
            if (video.webkitAudioDecodedByteCount > 0) {
              hasAudio = true;
            }
          }
        }
      } catch {
        // Leave hasAudio false if all detection strategies found zero audio
      }
    }

    return {
      duration: Number(duration.toFixed(3)),
      width,
      height,
      fps: Number(fallbackMeta.fps) || 30,
      hasAudio,
      audioPeaks,
      mimeType: blob.type || fallbackMeta.mimeType || "video/webm",
      size: blob.size,
      cursorEvents: fallbackMeta.cursorEvents || null,
    };
  } finally {
    video.removeAttribute("src");
    video.load();
    URL.revokeObjectURL(url);
  }
}

export async function generateTimelineThumbnails(blob, duration, count = 12, signal) {
  if (!blob || !duration || duration <= 0) return [];
  const url = URL.createObjectURL(blob);
  const video = document.createElement("video");
  video.muted = true;
  video.playsInline = true;
  video.preload = "auto";

  const canvas = document.createElement("canvas");
  const thumbH = 54;
  let thumbW = 96;

  const thumbs = [];
  try {
    await new Promise((resolve, reject) => {
      const onData = () => { cleanup(); resolve(); };
      const onErr = () => { cleanup(); reject(new Error("Thumbnail load failed")); };
      const cleanup = () => {
        video.removeEventListener("loadeddata", onData);
        video.removeEventListener("error", onErr);
      };
      video.addEventListener("loadeddata", onData);
      video.addEventListener("error", onErr);
      video.src = url;
    });

    if (video.videoWidth && video.videoHeight) {
      thumbW = Math.max(48, Math.round((video.videoWidth / video.videoHeight) * thumbH));
    }
    canvas.width = thumbW;
    canvas.height = thumbH;
    const ctx = canvas.getContext("2d");

    for (let i = 0; i < count; i++) {
      if (signal?.aborted) break;
      const t = count === 1 ? 0 : (i / (count - 1)) * Math.max(0.05, duration - 0.05);
      await seekVideo(video, t);
      if (signal?.aborted) break;
      ctx.drawImage(video, 0, 0, thumbW, thumbH);
      thumbs.push({ time: t, dataUrl: canvas.toDataURL("image/jpeg", 0.55) });
    }
    return thumbs;
  } catch {
    return thumbs;
  } finally {
    video.removeAttribute("src");
    video.load();
    URL.revokeObjectURL(url);
  }
}

export async function probeExportCapabilities(width = 1280, height = 720, fps = 30) {
  // Ensure even dimensions for H.264 / VP9 encoders
  const w = Math.max(2, Math.floor(width / 2) * 2);
  const h = Math.max(2, Math.floor(height / 2) * 2);

  const webcodecsSupported =
    typeof VideoEncoder !== "undefined" && typeof VideoFrame !== "undefined";

  let webmCodec = null;
  let webmAudioCodec = null;
  let mp4Codec = null;
  let mp4AudioCodec = null;

  if (webcodecsSupported) {
    for (const codec of ["vp09.00.10.08", "vp8"]) {
      try {
        const res = await VideoEncoder.isConfigSupported({
          codec,
          width: w,
          height: h,
          bitrate: 2_500_000,
          framerate: fps,
        });
        if (res.supported) {
          webmCodec = codec;
          break;
        }
      } catch { /* unsupported */ }
    }

    for (const codec of ["avc1.4d002a", "avc1.42001f", "avc1.640028"]) {
      try {
        const res = await VideoEncoder.isConfigSupported({
          codec,
          width: w,
          height: h,
          bitrate: 2_500_000,
          framerate: fps,
        });
        if (res.supported) {
          mp4Codec = codec;
          break;
        }
      } catch { /* unsupported */ }
    }

    if (typeof AudioEncoder !== "undefined") {
      try {
        const res = await AudioEncoder.isConfigSupported({
          codec: "opus",
          sampleRate: 48000,
          numberOfChannels: 2,
          bitrate: 128_000,
        });
        if (res.supported) webmAudioCodec = "opus";
      } catch { /* unsupported */ }

      try {
        const res = await AudioEncoder.isConfigSupported({
          codec: "mp4a.40.2",
          sampleRate: 48000,
          numberOfChannels: 2,
          bitrate: 128_000,
        });
        if (res.supported) mp4AudioCodec = "mp4a.40.2";
      } catch { /* unsupported */ }
    }
  }

  const mrWebm =
    typeof MediaRecorder !== "undefined" &&
    ["video/webm;codecs=vp9,opus", "video/webm;codecs=vp8,opus", "video/webm"].find((m) =>
      MediaRecorder.isTypeSupported(m)
    );

  const mrMp4 =
    typeof MediaRecorder !== "undefined" &&
    ["video/mp4;codecs=avc1,mp4a.40.2", "video/mp4"].find((m) =>
      MediaRecorder.isTypeSupported(m)
    );

  return {
    webcodecsSupported,
    webm: {
      supported: Boolean(webmCodec || mrWebm),
      engine: webmCodec ? "webcodecs" : mrWebm ? "mediarecorder" : null,
      videoCodec: webmCodec,
      audioCodec: webmAudioCodec,
      mediaRecorderMime: mrWebm || null,
    },
    mp4: {
      supported: Boolean((mp4Codec && mp4AudioCodec) || mp4Codec || mrMp4),
      engine: mp4Codec ? "webcodecs" : mrMp4 ? "mediarecorder" : null,
      videoCodec: mp4Codec,
      audioCodec: mp4AudioCodec,
      mediaRecorderMime: mrMp4 || null,
    },
  };
}

/**
 * Deterministic (non-AI) audio pause/silence analyzer for future smart trim suggestions.
 * Returns silent intervals >= minSilenceSeconds.
 */
export async function detectSilenceIntervals(blob, { thresholdDb = -42, minSilenceSeconds = 1.5 } = {}) {
  if (!blob || blob.size > 150 * 1024 * 1024) return [];
  const AC = window.AudioContext || window.webkitAudioContext;
  if (!AC) return [];
  const ctx = new AC();
  try {
    const buffer = await ctx.decodeAudioData(await blob.arrayBuffer());
    const channel = buffer.getChannelData(0);
    const sampleRate = buffer.sampleRate;
    const windowSize = Math.floor(sampleRate * 0.1); // 100ms windows
    const thresholdAmp = Math.pow(10, thresholdDb / 20);
    const intervals = [];
    let silenceStart = null;

    for (let i = 0; i < channel.length; i += windowSize) {
      let peak = 0;
      const end = Math.min(channel.length, i + windowSize);
      for (let j = i; j < end; j++) {
        const v = Math.abs(channel[j]);
        if (v > peak) peak = v;
      }
      const time = i / sampleRate;
      if (peak < thresholdAmp) {
        if (silenceStart === null) silenceStart = time;
      } else if (silenceStart !== null) {
        if (time - silenceStart >= minSilenceSeconds) {
          intervals.push({ start: Number(silenceStart.toFixed(2)), end: Number(time.toFixed(2)) });
        }
        silenceStart = null;
      }
    }
    if (silenceStart !== null) {
      const endT = channel.length / sampleRate;
      if (endT - silenceStart >= minSilenceSeconds) {
        intervals.push({ start: Number(silenceStart.toFixed(2)), end: Number(endT.toFixed(2)) });
      }
    }
    return intervals;
  } catch {
    return [];
  } finally {
    await ctx.close().catch(() => {});
  }
}
