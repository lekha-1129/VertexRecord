import { Muxer as Mp4Muxer, ArrayBufferTarget as Mp4ArrayBufferTarget } from "mp4-muxer";
import { Muxer as WebmMuxer, ArrayBufferTarget as WebmArrayBufferTarget } from "webm-muxer";
import { editedTimeToSource, getEditedDuration, getSegmentLayouts } from "./edl";
import { ensureFontLoaded } from "./fontCatalog";
import { getCroppedSourceRect, renderCompositeFrame } from "./renderFrame";
import { probeExportCapabilities, seekVideo } from "./mediaProbe";

export const RESOLUTION_PRESETS = [
  { id: "original", label: "Original", maxHeight: null },
  { id: "1080p", label: "1080p", maxHeight: 1080 },
  { id: "720p", label: "720p", maxHeight: 720 },
  { id: "480p", label: "480p", maxHeight: 480 },
];

export const QUALITY_PRESETS = [
  { id: "high", label: "High", tag: "Crisp detail", factor: 1.0 },
  { id: "balanced", label: "Balanced", tag: "Recommended", factor: 0.55 },
  { id: "smaller", label: "Smaller file", tag: "Compact", factor: 0.28 },
];

const even = (n) => Math.max(2, Math.floor(n / 2) * 2);

export function computeExportDimensions(srcWidth, srcHeight, crop, resolutionId) {
  const rect = getCroppedSourceRect(srcWidth || 1280, srcHeight || 720, crop);
  let baseW = rect.sw;
  let baseH = rect.sh;

  if (crop?.enabled && crop.aspect === "custom" && crop.outputWidth >= 64 && crop.outputHeight >= 64) {
    // Do not unnecessarily upscale custom output beyond cropped source unless explicitly chosen
    baseW = Math.min(rect.sw, Math.round(crop.outputWidth));
    baseH = Math.min(rect.sh, Math.round(crop.outputHeight));
  }

  const preset = RESOLUTION_PRESETS.find((r) => r.id === resolutionId) || RESOLUTION_PRESETS[0];
  let outW = baseW;
  let outH = baseH;

  // Never upscale above source cropped height
  if (preset.maxHeight && baseH > preset.maxHeight) {
    const scale = preset.maxHeight / baseH;
    outH = preset.maxHeight;
    outW = baseW * scale;
  }

  return {
    width: even(outW),
    height: even(outH),
  };
}

export function computeTargetBitrate(width, height, fps, qualityId) {
  const q = QUALITY_PRESETS.find((p) => p.id === qualityId) || QUALITY_PRESETS[1];
  const pixels = width * height;
  const refPixels = 1920 * 1080;
  const scale = Math.max(0.12, pixels / refPixels);
  const fpsScale = Math.max(0.5, Math.min(2, (fps || 30) / 30));
  const base1080p30High = 5_000_000;
  const bps = Math.round(base1080p30High * scale * fpsScale * q.factor);
  return Math.max(200_000, Math.min(20_000_000, bps));
}

async function renderEditedAudioBuffer(blob, edl) {
  const hasExtra = Boolean(edl?.audio?.extraTrack?.file);
  if (!edl?.audio || (edl.audio.muted && !hasExtra)) return null;
  const AC = window.AudioContext || window.webkitAudioContext;
  if (!AC || typeof OfflineAudioContext === "undefined") return null;

  const decodeCtx = new AC();
  let sourceBuffer = null;
  let extraBuffer = null;
  try {
    if (!edl.audio.muted) {
      try {
        sourceBuffer = await decodeCtx.decodeAudioData(await blob.arrayBuffer());
      } catch {
        sourceBuffer = null;
      }
    }
    if (hasExtra) {
      try {
        extraBuffer = await decodeCtx.decodeAudioData(await edl.audio.extraTrack.file.arrayBuffer());
      } catch {
        extraBuffer = null;
      }
    }
  } finally {
    await decodeCtx.close().catch(() => {});
  }

  const hasValidSource = sourceBuffer && sourceBuffer.length > 0 && sourceBuffer.numberOfChannels > 0;
  const hasValidExtra = extraBuffer && extraBuffer.length > 0 && extraBuffer.numberOfChannels > 0;
  if (!hasValidSource && !hasValidExtra) return null;

  const layouts = getSegmentLayouts(edl.segments);
  const totalDuration = getEditedDuration(edl.segments);
  if (totalDuration <= 0) return null;

  const sampleRate = 48000;
  const channels = Math.min(2, Math.max(hasValidSource ? sourceBuffer.numberOfChannels : 0, hasValidExtra ? extraBuffer.numberOfChannels : 0) || 2);
  const totalSamples = Math.max(1, Math.ceil(totalDuration * sampleRate));

  const offline = new OfflineAudioContext(channels, totalSamples, sampleRate);

  if (hasValidSource) {
    const masterGain = offline.createGain();
    const baseVolume = Math.max(0, Math.min(2, Number(edl.audio.volume) ?? 1));
    let fadeIn = Math.max(0, Number(edl.audio.fadeIn) || 0);
    let fadeOut = Math.max(0, Number(edl.audio.fadeOut) || 0);
    if (fadeIn + fadeOut > totalDuration) {
      const ratio = totalDuration / (fadeIn + fadeOut);
      fadeIn *= ratio;
      fadeOut *= ratio;
    }
    if (fadeIn > 0.01) {
      masterGain.gain.setValueAtTime(0.0001, 0);
      masterGain.gain.linearRampToValueAtTime(baseVolume, fadeIn);
    } else {
      masterGain.gain.setValueAtTime(baseVolume, 0);
    }
    if (fadeOut > 0.01) {
      const fadeStart = Math.max(fadeIn, totalDuration - fadeOut);
      masterGain.gain.setValueAtTime(baseVolume, fadeStart);
      masterGain.gain.linearRampToValueAtTime(0.0001, totalDuration);
    }
    masterGain.connect(offline.destination);

    for (const seg of layouts) {
      if (seg.muted) continue;
      const segGain = offline.createGain();
      const vol = Math.max(0, Math.min(2, Number(seg.volume) ?? 1));
      segGain.gain.setValueAtTime(vol, 0);
      segGain.connect(masterGain);

      const segSpeed = seg.speed || 1;
      const src = offline.createBufferSource();
      src.buffer = sourceBuffer;
      src.playbackRate.setValueAtTime(segSpeed, 0);
      src.connect(segGain);
      const offset = Math.max(0, Math.min(seg.sourceStart, sourceBuffer.duration - 0.01));
      const maxSourceDur = Math.max(0.01, sourceBuffer.duration - offset);
      const playEditedDur = Math.max(0.01, Math.min(seg.duration, maxSourceDur / segSpeed));
      src.start(seg.editedStart, offset);
      src.stop(seg.editedStart + playEditedDur);
    }
  }

  if (hasValidExtra) {
    const extra = edl.audio.extraTrack;
    const extraGain = offline.createGain();
    extraGain.gain.setValueAtTime(Math.max(0, Math.min(2, Number(extra.volume) ?? 1)), 0);
    extraGain.connect(offline.destination);

    const startAt = Math.max(0, Math.min(totalDuration, Number(extra.startAt) || 0));
    const availableDur = Math.max(0, totalDuration - startAt);
    if (availableDur > 0.01) {
      const extraSrc = offline.createBufferSource();
      extraSrc.buffer = extraBuffer;
      extraSrc.loop = Boolean(extra.loop);
      extraSrc.connect(extraGain);
      extraSrc.start(startAt, 0, extra.loop ? availableDur : Math.min(availableDur, extraBuffer.duration));
    }
  }

  return offline.startRendering();
}

async function encodeAudioBufferWithWebCodecs(audioBuffer, audioCodec, muxer, signal) {
  if (!audioBuffer || !audioCodec || typeof AudioEncoder === "undefined") return;

  const sampleRate = audioBuffer.sampleRate;
  const numberOfChannels = audioBuffer.numberOfChannels;
  let encoderError = null;

  const encoder = new AudioEncoder({
    output: (chunk, meta) => muxer.addAudioChunk(chunk, meta),
    error: (err) => { encoderError = err; },
  });

  try {
    encoder.configure({
      codec: audioCodec,
      sampleRate,
      numberOfChannels,
      bitrate: 128_000,
    });

    const chunkFrames = 1024;
    const totalFrames = audioBuffer.length;
    const planarBuffer = new Float32Array(chunkFrames * numberOfChannels);

    for (let offset = 0; offset < totalFrames; offset += chunkFrames) {
      if (signal?.aborted) throw new DOMException("Export cancelled", "AbortError");
      if (encoderError) throw encoderError;

      const count = Math.min(chunkFrames, totalFrames - offset);
      const data = count === chunkFrames
        ? planarBuffer
        : new Float32Array(count * numberOfChannels);

      for (let ch = 0; ch < numberOfChannels; ch++) {
        const channelData = audioBuffer.getChannelData(ch);
        data.set(channelData.subarray(offset, offset + count), ch * count);
      }

      const timestamp = Math.round((offset / sampleRate) * 1_000_000);
      const audioData = new AudioData({
        format: "f32-planar",
        sampleRate,
        numberOfFrames: count,
        numberOfChannels,
        timestamp,
        data,
      });

      try {
        while (encoder.encodeQueueSize > 16) {
          await new Promise((r) => setTimeout(r, 5));
        }
        encoder.encode(audioData);
      } finally {
        audioData.close();
      }
    }

    await encoder.flush();
    if (encoderError) throw encoderError;
  } finally {
    if (encoder.state !== "closed") encoder.close();
  }
}

async function exportWithWebCodecs({
  sourceBlob,
  mediaInfo,
  edl,
  format,
  resolutionId,
  qualityId,
  fps,
  caps,
  onProgress,
  signal,
}) {
  const { width, height } = computeExportDimensions(mediaInfo.width, mediaInfo.height, edl.crop, resolutionId);
  const exportFps = Math.min(60, Math.max(15, Math.round(fps || mediaInfo.fps || 30)));
  const bitrate = computeTargetBitrate(width, height, exportFps, qualityId);
  const totalDuration = getEditedDuration(edl.segments);
  const totalFrames = Math.max(1, Math.round(totalDuration * exportFps));

  const formatCap = format === "mp4" ? caps.mp4 : caps.webm;
  if (!formatCap?.videoCodec) {
    throw new Error(`${format.toUpperCase()} video encoding is not supported in this browser.`);
  }

  // Re-verify exact target resolution codec config
  let videoCodec = formatCap.videoCodec;
  const candidateVideoCodecs = format === "mp4"
    ? ["avc1.4d002a", "avc1.42001f", "avc1.640028", "avc1.42E01E"]
    : ["vp09.00.10.08", "vp8"];

  let verifiedCodec = null;
  for (const c of candidateVideoCodecs) {
    try {
      const check = await VideoEncoder.isConfigSupported({
        codec: c,
        width,
        height,
        bitrate,
        framerate: exportFps,
      });
      if (check.supported) {
        verifiedCodec = c;
        break;
      }
    } catch { /* try next */ }
  }
  if (!verifiedCodec) {
    throw new Error(`Encoder does not support ${width}x${height} for ${format.toUpperCase()}.`);
  }
  videoCodec = verifiedCodec;

  onProgress?.({ percent: 2, stage: "Preparing audio track..." });
  const hasAnyExportAudio = Boolean(mediaInfo.hasAudio || edl?.audio?.extraTrack?.file);
  const audioBuffer = hasAnyExportAudio ? await renderEditedAudioBuffer(sourceBlob, edl) : null;
  if (signal?.aborted) throw new DOMException("Export cancelled", "AbortError");

  const hasEncodedAudio = Boolean(audioBuffer && formatCap.audioCodec);

  let target;
  let muxer;
  if (format === "mp4") {
    target = new Mp4ArrayBufferTarget();
    muxer = new Mp4Muxer({
      target,
      video: {
        codec: "avc",
        width,
        height,
        frameRate: exportFps,
      },
      audio: hasEncodedAudio
        ? {
            codec: formatCap.audioCodec === "opus" ? "opus" : "aac",
            numberOfChannels: audioBuffer.numberOfChannels,
            sampleRate: audioBuffer.sampleRate,
          }
        : undefined,
      fastStart: "in-memory",
    });
  } else {
    target = new WebmArrayBufferTarget();
    muxer = new WebmMuxer({
      target,
      video: {
        codec: videoCodec.startsWith("vp09") ? "V_VP9" : "V_VP8",
        width,
        height,
        frameRate: exportFps,
      },
      audio: hasEncodedAudio
        ? {
            codec: "A_OPUS",
            numberOfChannels: audioBuffer.numberOfChannels,
            sampleRate: audioBuffer.sampleRate,
          }
        : undefined,
    });
  }

  let encoderError = null;
  const videoEncoder = new VideoEncoder({
    output: (chunk, meta) => muxer.addVideoChunk(chunk, meta),
    error: (err) => { encoderError = err; },
  });

  const videoUrl = URL.createObjectURL(sourceBlob);
  const video = document.createElement("video");
  video.muted = true;
  video.playsInline = true;
  video.preload = "auto";

  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d", { alpha: false });

  try {
    videoEncoder.configure({
      codec: videoCodec,
      width,
      height,
      bitrate,
      framerate: exportFps,
      latencyMode: "quality",
    });

    await new Promise((resolve, reject) => {
      const onReady = () => { cleanup(); resolve(); };
      const onErr = () => { cleanup(); reject(new Error("Could not load source video for export")); };
      const cleanup = () => {
        video.removeEventListener("loadeddata", onReady);
        video.removeEventListener("error", onErr);
      };
      video.addEventListener("loadeddata", onReady);
      video.addEventListener("error", onErr);
      video.src = videoUrl;
    });

    const srcWidth = video.videoWidth || mediaInfo.width;
    const srcHeight = video.videoHeight || mediaInfo.height;
    if (typeof document !== "undefined") {
      await Promise.all(
        (edl?.textOverlays || []).map((t) => ensureFontLoaded(t.fontFamily, t.fontWeight, t.fontStyle))
      );
      if (document.fonts?.ready) await document.fonts.ready.catch(() => {});
    }
    const frameDurationUs = Math.round(1_000_000 / exportFps);
    const keyFrameInterval = exportFps * 2;

    for (let i = 0; i < totalFrames; i++) {
      if (signal?.aborted) throw new DOMException("Export cancelled", "AbortError");
      if (encoderError) throw encoderError;

      const editedTime = Math.min(totalDuration - 0.001, i / exportFps);
      const { sourceTime } = editedTimeToSource(edl.segments, editedTime);

      await seekVideo(video, sourceTime);
      if (signal?.aborted) throw new DOMException("Export cancelled", "AbortError");

      renderCompositeFrame({
        ctx,
        source: video,
        srcWidth,
        srcHeight,
        outWidth: width,
        outHeight: height,
        edl,
        editedTime,
        sourceTime,
        cursorEvents: mediaInfo.cursorEvents,
      });

      const timestampUs = Math.round((i / exportFps) * 1_000_000);
      const frame = new VideoFrame(canvas, {
        timestamp: timestampUs,
        duration: frameDurationUs,
      });

      try {
        while (videoEncoder.encodeQueueSize > 6) {
          if (signal?.aborted) throw new DOMException("Export cancelled", "AbortError");
          await new Promise((r) => setTimeout(r, 8));
        }
        videoEncoder.encode(frame, { keyFrame: i % keyFrameInterval === 0 });
      } finally {
        frame.close();
      }

      if (i % 4 === 0 || i === totalFrames - 1) {
        const videoPct = Math.round(((i + 1) / totalFrames) * (hasEncodedAudio ? 85 : 95));
        onProgress?.({
          percent: Math.min(95, 4 + videoPct),
          stage: `Encoding video frames (${i + 1}/${totalFrames})...`,
        });
        await new Promise((r) => setTimeout(r, 0));
      }
    }

    await videoEncoder.flush();
    if (encoderError) throw encoderError;

    if (hasEncodedAudio) {
      onProgress?.({ percent: 92, stage: "Encoding audio track..." });
      await encodeAudioBufferWithWebCodecs(audioBuffer, formatCap.audioCodec, muxer, signal);
    }

    onProgress?.({ percent: 98, stage: `Finalizing ${format.toUpperCase()} container...` });
    muxer.finalize();

    const mimeType = format === "mp4" ? "video/mp4" : "video/webm";
    const blob = new Blob([target.buffer], { type: mimeType });
    return {
      blob,
      mimeType,
      format,
      width,
      height,
      fps: exportFps,
      duration: totalDuration,
      hasAudio: hasEncodedAudio,
    };
  } finally {
    if (videoEncoder.state !== "closed") {
      try { videoEncoder.close(); } catch { /* ignore */ }
    }
    video.removeAttribute("src");
    video.load();
    URL.revokeObjectURL(videoUrl);
  }
}

async function exportWithMediaRecorder({
  sourceBlob,
  mediaInfo,
  edl,
  format,
  resolutionId,
  qualityId,
  fps,
  caps,
  onProgress,
  signal,
}) {
  const formatCap = format === "mp4" ? caps.mp4 : caps.webm;
  const mimeType = formatCap?.mediaRecorderMime;
  if (!mimeType) {
    throw new Error(`${format.toUpperCase()} export is not supported in this browser.`);
  }

  const { width, height } = computeExportDimensions(mediaInfo.width, mediaInfo.height, edl.crop, resolutionId);
  const exportFps = Math.min(60, Math.max(15, Math.round(fps || mediaInfo.fps || 30)));
  const bitrate = computeTargetBitrate(width, height, exportFps, qualityId);
  const layouts = getSegmentLayouts(edl.segments);
  const totalDuration = getEditedDuration(edl.segments);

  const videoUrl = URL.createObjectURL(sourceBlob);
  const video = document.createElement("video");
  video.playsInline = true;
  video.preload = "auto";
  video.muted = false;

  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d", { alpha: false });

  let audioCtx = null;
  let rec = null;
  let rafId = null;

  try {
    await new Promise((resolve, reject) => {
      const onReady = () => { cleanup(); resolve(); };
      const onErr = () => { cleanup(); reject(new Error("Could not load video for export")); };
      const cleanup = () => {
        video.removeEventListener("loadeddata", onReady);
        video.removeEventListener("error", onErr);
      };
      video.addEventListener("loadeddata", onReady);
      video.addEventListener("error", onErr);
      video.src = videoUrl;
    });

    const stream = canvas.captureStream(exportFps);
    let gainNode = null;

    if (mediaInfo.hasAudio && !edl.audio?.muted) {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (AC) {
        audioCtx = new AC();
        const sourceNode = audioCtx.createMediaElementSource(video);
        gainNode = audioCtx.createGain();
        const dest = audioCtx.createMediaStreamDestination();
        sourceNode.connect(gainNode);
        gainNode.connect(dest);
        dest.stream.getAudioTracks().forEach((t) => stream.addTrack(t));
      }
    } else {
      video.muted = true;
    }

    const chunks = [];
    rec = new MediaRecorder(stream, {
      mimeType,
      videoBitsPerSecond: bitrate,
      audioBitsPerSecond: 128_000,
    });
    rec.ondataavailable = (e) => { if (e.data && e.data.size > 0) chunks.push(e.data); };

    const stopPromise = new Promise((resolve, reject) => {
      rec.onstop = () => resolve();
      rec.onerror = (e) => reject(e.error || new Error("MediaRecorder export failed"));
    });

    const baseVolume = Math.max(0, Math.min(2, Number(edl.audio?.volume) ?? 1));
    let fadeIn = Math.max(0, Number(edl.audio?.fadeIn) || 0);
    let fadeOut = Math.max(0, Number(edl.audio?.fadeOut) || 0);
    if (fadeIn + fadeOut > totalDuration) {
      const ratio = totalDuration / (fadeIn + fadeOut);
      fadeIn *= ratio;
      fadeOut *= ratio;
    }

    if (typeof document !== "undefined") {
      await Promise.all(
        (edl?.textOverlays || []).map((t) => ensureFontLoaded(t.fontFamily, t.fontWeight, t.fontStyle))
      );
      if (document.fonts?.ready) await document.fonts.ready.catch(() => {});
    }

    rec.start(250);
    const srcWidth = video.videoWidth || mediaInfo.width;
    const srcHeight = video.videoHeight || mediaInfo.height;

    for (let idx = 0; idx < layouts.length; idx++) {
      const seg = layouts[idx];
      const segSpeed = seg.speed || 1;
      if (signal?.aborted) throw new DOMException("Export cancelled", "AbortError");
      await seekVideo(video, seg.sourceStart);
      video.playbackRate = segSpeed;
      if (audioCtx && audioCtx.state === "suspended") await audioCtx.resume();

      await new Promise((resolveSeg, rejectSeg) => {
        let finished = false;
        const finishSeg = () => {
          if (finished) return;
          finished = true;
          cancelAnimationFrame(rafId);
          video.pause();
          resolveSeg();
        };

        const tick = () => {
          if (signal?.aborted) {
            finished = true;
            cancelAnimationFrame(rafId);
            video.pause();
            rejectSeg(new DOMException("Export cancelled", "AbortError"));
            return;
          }
          const curSrc = video.currentTime;
          const local = Math.max(0, (curSrc - seg.sourceStart) / segSpeed);
          const editedTime = seg.editedStart + Math.min(seg.duration, local);

          if (gainNode && audioCtx) {
            let gain = baseVolume;
            if (fadeIn > 0.01 && editedTime < fadeIn) {
              gain *= editedTime / fadeIn;
            }
            if (fadeOut > 0.01 && editedTime > totalDuration - fadeOut) {
              gain *= Math.max(0, (totalDuration - editedTime) / fadeOut);
            }
            gainNode.gain.setValueAtTime(Math.max(0, gain), audioCtx.currentTime);
          }

          renderCompositeFrame({
            ctx,
            source: video,
            srcWidth,
            srcHeight,
            outWidth: width,
            outHeight: height,
            edl,
            editedTime,
            sourceTime: curSrc,
            cursorEvents: mediaInfo.cursorEvents,
          });

          onProgress?.({
            percent: Math.min(96, Math.round((editedTime / totalDuration) * 95)),
            stage: `Recording edited stream (${Math.round(editedTime)}s / ${Math.round(totalDuration)}s)...`,
          });

          if (curSrc >= seg.sourceEnd - 0.02 * segSpeed || video.ended) {
            finishSeg();
            return;
          }
          rafId = requestAnimationFrame(tick);
        };

        video.play().then(() => {
          rafId = requestAnimationFrame(tick);
        }).catch(rejectSeg);
      });
    }

    if (rec.state !== "inactive") rec.stop();
    await stopPromise;

    const blob = new Blob(chunks, { type: mimeType });
    return {
      blob,
      mimeType,
      format,
      width,
      height,
      fps: exportFps,
      duration: totalDuration,
      hasAudio: Boolean((mediaInfo.hasAudio && !edl.audio?.muted) || edl?.audio?.extraTrack?.file),
    };
  } finally {
    cancelAnimationFrame(rafId);
    if (rec && rec.state !== "inactive") {
      try { rec.stop(); } catch { /* ignore */ }
    }
    if (audioCtx) {
      await audioCtx.close().catch(() => {});
    }
    video.removeAttribute("src");
    video.load();
    URL.revokeObjectURL(videoUrl);
  }
}

export async function exportEditedVideo({
  sourceBlob,
  mediaInfo,
  edl,
  format = "webm",
  resolutionId = "original",
  qualityId = "balanced",
  onProgress,
  signal,
}) {
  const { width, height } = computeExportDimensions(mediaInfo.width, mediaInfo.height, edl.crop, resolutionId);
  const fps = Math.min(60, Math.max(15, Math.round(mediaInfo.fps || 30)));
  const caps = await probeExportCapabilities(width, height, fps);

  const cap = format === "mp4" ? caps.mp4 : caps.webm;
  if (!cap.supported) {
    throw new Error(`Exporting to ${format.toUpperCase()} is not supported by this browser.`);
  }

  if (cap.engine === "webcodecs") {
    try {
      return await exportWithWebCodecs({
        sourceBlob,
        mediaInfo,
        edl,
        format,
        resolutionId,
        qualityId,
        fps,
        caps,
        onProgress,
        signal,
      });
    } catch (err) {
      if (err?.name === "AbortError") throw err;
      // If a browser reports WebCodecs support but rejects at encode time, fall back to MediaRecorder if available
      if (cap.mediaRecorderMime) {
        onProgress?.({ percent: 5, stage: "Switching to browser stream fallback..." });
        return exportWithMediaRecorder({
          sourceBlob,
          mediaInfo,
          edl,
          format,
          resolutionId,
          qualityId,
          fps,
          caps,
          onProgress,
          signal,
        });
      }
      throw err;
    }
  }

  return exportWithMediaRecorder({
    sourceBlob,
    mediaInfo,
    edl,
    format,
    resolutionId,
    qualityId,
    fps,
    caps,
    onProgress,
    signal,
  });
}
