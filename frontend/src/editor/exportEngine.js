import { Muxer as Mp4Muxer, ArrayBufferTarget as Mp4ArrayBufferTarget } from "mp4-muxer";
import { Muxer as WebmMuxer, ArrayBufferTarget as WebmArrayBufferTarget } from "webm-muxer";
import { editedTimeToSource, getEditedDuration, getSegmentLayouts } from "./edl";
import { ensureFontLoaded } from "./fontCatalog";
import { getCroppedSourceRect, renderCompositeFrame } from "./renderFrame";
import { probeExportCapabilities, seekVideo } from "./mediaProbe";
import { findActiveTransitionAtTime } from "./transitionCatalog";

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

function resolveSourceBlobsMap(primaryBlob, edl, mediaSources = {}) {
  const map = { primary: primaryBlob };
  if (mediaSources && typeof mediaSources === "object") {
    for (const [k, v] of Object.entries(mediaSources)) {
      if (v?.blob) map[k] = v.blob;
    }
  }
  return map;
}

async function renderEditedAudioBuffer(blob, edl, mediaSources = {}) {
  const hasExtra = Boolean(edl?.audio?.extraTrack?.file);
  if (!edl?.audio || (edl.audio.muted && !hasExtra)) return null;
  const AC = window.AudioContext || window.webkitAudioContext;
  if (!AC || typeof OfflineAudioContext === "undefined") return null;

  const layouts = getSegmentLayouts(edl.segments);
  const totalDuration = getEditedDuration(edl.segments);
  if (totalDuration <= 0) return null;

  const sourceBlobs = resolveSourceBlobsMap(blob, edl, mediaSources);
  const usedSourceIds = Array.from(
    new Set(layouts.map((s) => s.sourceId || "primary"))
  );

  const decodeCtx = new AC();
  const decodedBuffers = {};
  let extraBuffer = null;
  try {
    if (!edl.audio.muted) {
      for (const sid of usedSourceIds) {
        const b = sourceBlobs[sid] || blob;
        if (!b) continue;
        try {
          decodedBuffers[sid] = await decodeCtx.decodeAudioData(await b.arrayBuffer());
        } catch {
          decodedBuffers[sid] = null;
        }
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

  const validSourceBuffers = Object.values(decodedBuffers).filter(
    (buf) => buf && buf.length > 0 && buf.numberOfChannels > 0
  );
  const hasValidSource = validSourceBuffers.length > 0;
  const hasValidExtra = extraBuffer && extraBuffer.length > 0 && extraBuffer.numberOfChannels > 0;
  if (!hasValidSource && !hasValidExtra) return null;

  const sampleRate = 48000;
  const maxSrcChannels = validSourceBuffers.reduce(
    (mx, buf) => Math.max(mx, buf.numberOfChannels),
    0
  );
  const channels = Math.min(2, Math.max(maxSrcChannels, hasValidExtra ? extraBuffer.numberOfChannels : 0) || 2);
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
      const segBuffer = decodedBuffers[seg.sourceId || "primary"];
      if (!segBuffer || !segBuffer.length || !segBuffer.numberOfChannels) continue;
      const segGain = offline.createGain();
      const vol = Math.max(0, Math.min(2, Number(seg.volume) ?? 1));
      segGain.gain.setValueAtTime(vol, 0);
      segGain.connect(masterGain);

      const segSpeed = seg.speed || 1;
      const src = offline.createBufferSource();
      src.buffer = segBuffer;
      src.playbackRate.setValueAtTime(segSpeed, 0);
      src.connect(segGain);
      const offset = Math.max(0, Math.min(seg.sourceStart, segBuffer.duration - 0.01));
      const maxSourceDur = Math.max(0.01, segBuffer.duration - offset);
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
  mediaSources,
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
  const anySegmentHasAudio = Boolean(
    mediaInfo.hasAudio ||
      Object.values(mediaSources || {}).some((s) => s?.hasAudio) ||
      edl?.audio?.extraTrack?.file
  );
  const audioBuffer = anySegmentHasAudio ? await renderEditedAudioBuffer(sourceBlob, edl, mediaSources) : null;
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

  const sourceBlobs = resolveSourceBlobsMap(sourceBlob, edl, mediaSources);
  const usedSourceIds = Array.from(
    new Set((edl.segments || []).map((s) => s.sourceId || "primary"))
  );
  const loadedVideos = {};
  const loadedUrls = [];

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

    for (const sid of usedSourceIds) {
      const blob = sourceBlobs[sid] || sourceBlob;
      const vidUrl = URL.createObjectURL(blob);
      loadedUrls.push(vidUrl);
      const vid = document.createElement("video");
      vid.muted = true;
      vid.playsInline = true;
      vid.preload = "auto";
      await new Promise((resolve, reject) => {
        const onReady = () => { cleanup(); resolve(); };
        const onErr = () => { cleanup(); reject(new Error("Could not load source video for export")); };
        const cleanup = () => {
          vid.removeEventListener("loadeddata", onReady);
          vid.removeEventListener("error", onErr);
        };
        vid.addEventListener("loadeddata", onReady);
        vid.addEventListener("error", onErr);
        vid.src = vidUrl;
      });
      loadedVideos[sid] = vid;
    }

    if (typeof document !== "undefined") {
      await Promise.all(
        (edl?.textOverlays || []).map((t) => ensureFontLoaded(t.fontFamily, t.fontWeight, t.fontStyle))
      );
      if (document.fonts?.ready) await document.fonts.ready.catch(() => {});
    }
    const layouts = getSegmentLayouts(edl.segments);
    const frameDurationUs = Math.round(1_000_000 / exportFps);
    const keyFrameInterval = exportFps * 2;
    const trFromCanvas = document.createElement("canvas");

    for (let i = 0; i < totalFrames; i++) {
      if (signal?.aborted) throw new DOMException("Export cancelled", "AbortError");
      if (encoderError) throw encoderError;

      const editedTime = Math.min(totalDuration - 0.001, i / exportFps);
      const { segment, sourceTime } = editedTimeToSource(edl.segments, editedTime);
      const activeVideo = loadedVideos[segment?.sourceId || "primary"] || loadedVideos.primary;
      const srcWidth = activeVideo?.videoWidth || mediaInfo.width;
      const srcHeight = activeVideo?.videoHeight || mediaInfo.height;

      let transitionBlend = null;
      const activeTr = findActiveTransitionAtTime(layouts, editedTime);
      if (activeTr) {
        const fromSid = activeTr.prevSeg.sourceId || "primary";
        const toSid = activeTr.nextSeg.sourceId || "primary";
        const fromVid = loadedVideos[fromSid] || loadedVideos.primary;
        const toVid = loadedVideos[toSid] || loadedVideos.primary;
        const fromTime =
          editedTime < activeTr.seamTime
            ? Math.min(activeTr.prevSeg.sourceEnd, sourceTime)
            : activeTr.prevSeg.sourceEnd;
        const toTime =
          editedTime >= activeTr.seamTime
            ? Math.max(activeTr.nextSeg.sourceStart, sourceTime)
            : activeTr.nextSeg.sourceStart;

        await seekVideo(fromVid, fromTime);
        if (signal?.aborted) throw new DOMException("Export cancelled", "AbortError");
        const fw = fromVid.videoWidth || mediaInfo.width;
        const fh = fromVid.videoHeight || mediaInfo.height;
        if (fromSid === toSid) {
          if (trFromCanvas.width !== fw || trFromCanvas.height !== fh) {
            trFromCanvas.width = fw;
            trFromCanvas.height = fh;
          }
          trFromCanvas.getContext("2d", { alpha: false })?.drawImage(fromVid, 0, 0, fw, fh);
        }
        await seekVideo(toVid, toTime);
        if (signal?.aborted) throw new DOMException("Export cancelled", "AbortError");
        const tw = toVid.videoWidth || mediaInfo.width;
        const th = toVid.videoHeight || mediaInfo.height;
        transitionBlend = {
          fromSource: fromSid === toSid ? trFromCanvas : fromVid,
          fromW: fw,
          fromH: fh,
          toSource: toVid,
          toW: tw,
          toH: th,
          type: activeTr.type,
          direction: activeTr.direction,
          progress: activeTr.progress,
        };
      } else {
        await seekVideo(activeVideo, sourceTime);
        if (signal?.aborted) throw new DOMException("Export cancelled", "AbortError");
      }

      renderCompositeFrame({
        ctx,
        source: activeVideo,
        srcWidth,
        srcHeight,
        outWidth: width,
        outHeight: height,
        edl,
        editedTime,
        sourceTime,
        cursorEvents: !segment?.sourceId || segment.sourceId === "primary" ? mediaInfo.cursorEvents : null,
        transitionBlend,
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
    for (const vid of Object.values(loadedVideos)) {
      vid.removeAttribute("src");
      vid.load();
    }
    for (const u of loadedUrls) {
      URL.revokeObjectURL(u);
    }
  }
}

async function exportWithMediaRecorder({
  sourceBlob,
  mediaSources,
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

  const sourceBlobs = resolveSourceBlobsMap(sourceBlob, edl, mediaSources);
  const usedSourceIds = Array.from(new Set(layouts.map((s) => s.sourceId || "primary")));
  const loadedVideos = {};
  const loadedUrls = [];

  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d", { alpha: false });

  let audioCtx = null;
  let rec = null;
  let rafId = null;

  try {
    for (const sid of usedSourceIds) {
      const b = sourceBlobs[sid] || sourceBlob;
      const vidUrl = URL.createObjectURL(b);
      loadedUrls.push(vidUrl);
      const vid = document.createElement("video");
      vid.playsInline = true;
      vid.preload = "auto";
      vid.muted = false;
      await new Promise((resolve, reject) => {
        const onReady = () => { cleanup(); resolve(); };
        const onErr = () => { cleanup(); reject(new Error("Could not load video for export")); };
        const cleanup = () => {
          vid.removeEventListener("loadeddata", onReady);
          vid.removeEventListener("error", onErr);
        };
        vid.addEventListener("loadeddata", onReady);
        vid.addEventListener("error", onErr);
        vid.src = vidUrl;
      });
      loadedVideos[sid] = vid;
    }

    const stream = canvas.captureStream(exportFps);
    const gainBySource = {};
    const anyAudio = Boolean(
      mediaInfo.hasAudio || Object.values(mediaSources || {}).some((s) => s?.hasAudio)
    );

    if (anyAudio && !edl.audio?.muted) {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (AC) {
        audioCtx = new AC();
        const dest = audioCtx.createMediaStreamDestination();
        for (const [sid, vid] of Object.entries(loadedVideos)) {
          try {
            const sourceNode = audioCtx.createMediaElementSource(vid);
            const g = audioCtx.createGain();
            sourceNode.connect(g);
            g.connect(dest);
            gainBySource[sid] = g;
          } catch {
            vid.muted = true;
          }
        }
        dest.stream.getAudioTracks().forEach((t) => stream.addTrack(t));
      }
    } else {
      for (const vid of Object.values(loadedVideos)) vid.muted = true;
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
    const trFromCanvas = document.createElement("canvas");
    let trSnapshotSeam = -1;

    for (let idx = 0; idx < layouts.length; idx++) {
      const seg = layouts[idx];
      const sid = seg.sourceId || "primary";
      const vid = loadedVideos[sid] || loadedVideos.primary;
      const srcWidth = vid.videoWidth || mediaInfo.width;
      const srcHeight = vid.videoHeight || mediaInfo.height;
      const gainNode = gainBySource[sid] || null;
      const segSpeed = seg.speed || 1;
      if (signal?.aborted) throw new DOMException("Export cancelled", "AbortError");
      await seekVideo(vid, seg.sourceStart);
      vid.playbackRate = segSpeed;
      if (audioCtx && audioCtx.state === "suspended") await audioCtx.resume();

      await new Promise((resolveSeg, rejectSeg) => {
        let finished = false;
        const finishSeg = () => {
          if (finished) return;
          finished = true;
          cancelAnimationFrame(rafId);
          vid.pause();
          resolveSeg();
        };

        const tick = () => {
          if (signal?.aborted) {
            finished = true;
            cancelAnimationFrame(rafId);
            vid.pause();
            rejectSeg(new DOMException("Export cancelled", "AbortError"));
            return;
          }
          const curSrc = vid.currentTime;
          const local = Math.max(0, (curSrc - seg.sourceStart) / segSpeed);
          const editedTime = seg.editedStart + Math.min(seg.duration, local);

          if (gainNode && audioCtx) {
            let gain = seg.muted ? 0 : baseVolume * (seg.volume ?? 1);
            if (fadeIn > 0.01 && editedTime < fadeIn) {
              gain *= editedTime / fadeIn;
            }
            if (fadeOut > 0.01 && editedTime > totalDuration - fadeOut) {
              gain *= Math.max(0, (totalDuration - editedTime) / fadeOut);
            }
            gainNode.gain.setValueAtTime(Math.max(0, gain), audioCtx.currentTime);
          }

          let transitionBlend = null;
          const activeTr = findActiveTransitionAtTime(layouts, editedTime);
          if (activeTr) {
            const fromSid = activeTr.prevSeg.sourceId || "primary";
            const toSid = activeTr.nextSeg.sourceId || "primary";
            const fromVid = loadedVideos[fromSid] || loadedVideos.primary;
            const toVid = loadedVideos[toSid] || loadedVideos.primary;
            if (editedTime < activeTr.seamTime && fromVid?.readyState >= 2) {
              const fw = fromVid.videoWidth || mediaInfo.width;
              const fh = fromVid.videoHeight || mediaInfo.height;
              if (trFromCanvas.width !== fw || trFromCanvas.height !== fh) {
                trFromCanvas.width = fw;
                trFromCanvas.height = fh;
              }
              trFromCanvas.getContext("2d", { alpha: false })?.drawImage(fromVid, 0, 0, fw, fh);
              trSnapshotSeam = activeTr.seamIndex;
            }
            if (fromSid !== toSid && fromVid?.readyState >= 2 && toVid?.readyState >= 2) {
              transitionBlend = {
                fromSource: fromVid,
                fromW: fromVid.videoWidth || mediaInfo.width,
                fromH: fromVid.videoHeight || mediaInfo.height,
                toSource: toVid,
                toW: toVid.videoWidth || mediaInfo.width,
                toH: toVid.videoHeight || mediaInfo.height,
                type: activeTr.type,
                direction: activeTr.direction,
                progress: activeTr.progress,
              };
            } else if (
              editedTime >= activeTr.seamTime &&
              trSnapshotSeam === activeTr.seamIndex &&
              toVid?.readyState >= 2
            ) {
              transitionBlend = {
                fromSource: trFromCanvas,
                fromW: trFromCanvas.width,
                fromH: trFromCanvas.height,
                toSource: toVid,
                toW: toVid.videoWidth || mediaInfo.width,
                toH: toVid.videoHeight || mediaInfo.height,
                type: activeTr.type,
                direction: activeTr.direction,
                progress: activeTr.progress,
              };
            }
          }

          renderCompositeFrame({
            ctx,
            source: vid,
            srcWidth,
            srcHeight,
            outWidth: width,
            outHeight: height,
            edl,
            editedTime,
            sourceTime: curSrc,
            cursorEvents: sid === "primary" ? mediaInfo.cursorEvents : null,
            transitionBlend,
          });

          onProgress?.({
            percent: Math.min(96, Math.round((editedTime / totalDuration) * 95)),
            stage: `Recording edited stream (${Math.round(editedTime)}s / ${Math.round(totalDuration)}s)...`,
          });

          if (curSrc >= seg.sourceEnd - 0.02 * segSpeed || vid.ended) {
            finishSeg();
            return;
          }
          rafId = requestAnimationFrame(tick);
        };

        vid.play().then(() => {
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
      hasAudio: Boolean((anyAudio && !edl.audio?.muted) || edl?.audio?.extraTrack?.file),
    };
  } finally {
    cancelAnimationFrame(rafId);
    if (rec && rec.state !== "inactive") {
      try { rec.stop(); } catch { /* ignore */ }
    }
    if (audioCtx) {
      await audioCtx.close().catch(() => {});
    }
    for (const vid of Object.values(loadedVideos)) {
      vid.removeAttribute("src");
      vid.load();
    }
    for (const u of loadedUrls) {
      URL.revokeObjectURL(u);
    }
  }
}

export async function exportEditedVideo({
  sourceBlob,
  mediaSources,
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
        mediaSources,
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
          mediaSources,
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
    mediaSources,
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
