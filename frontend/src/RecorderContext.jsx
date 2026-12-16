import { createContext, useCallback, useContext, useEffect, useRef, useState } from "react";
import toast from "react-hot-toast";
import { FPS_OPTIONS, QUALITIES, fmtDuration } from "./constants";
import { connectCompanionBridge } from "./utils/companionBridge";
import { createComposedStream } from "./utils/compositionPipeline";
import { isDocumentPipSupported, openPipToolbar } from "./utils/pipToolbar";
import { recordDownload } from "./utils/recordingStats";
import { saveRecordingToCloud } from "./utils/saveRecording";
import { useAuth } from "./AuthContext";
import { errMsg } from "./api";

const RecorderContext = createContext(null);

const pickMime = () =>
  ["video/webm;codecs=vp9,opus", "video/webm;codecs=vp8,opus", "video/webm"].find((t) =>
    MediaRecorder.isTypeSupported(t)
  );

export function RecorderProvider({ children, onSaved }) {
  const { user } = useAuth();
  const [phase, setPhase] = useState("idle"); // idle | countdown | recording | paused | review | editing
  const [immersive, setImmersive] = useState(true);
  const [filterNotifications, setFilterNotifications] = useState(false);
  const [cameraEnabled, setCameraEnabled] = useState(false);
  const [cameraStream, setCameraStream] = useState(null);
  const [cameraConfig, setCameraConfig] = useState({
    visible: true,
    shape: "circle",
    xRatio: 0.8,
    yRatio: 0.74,
    sizeRatio: 0.16,
    borderWidth: 3,
    borderColor: "#6366f1",
    shadow: true,
  });
  const [savingSnapshot, setSavingSnapshot] = useState(false);
  const [companionConnected, setCompanionConnected] = useState(false);

  const [qualityId, setQualityId] = useState("1080p");
  const [fpsId, setFpsId] = useState("30");
  const [audio, setAudio] = useState(true);
  const [count, setCount] = useState(3);
  const [elapsed, setElapsed] = useState(0);
  const [result, setResult] = useState(null);
  const [title, setTitle] = useState("");
  const [titleErr, setTitleErr] = useState("");
  const [progress, setProgress] = useState(null);
  const [actual, setActual] = useState(null);

  const pipelineRef = useRef(null);
  const pipRef = useRef(null);
  const companionRef = useRef(null);
  const startedAtRef = useRef(0);
  const pausedMsRef = useRef(0);
  const pauseStartRef = useRef(0);
  const streamRef = useRef(null);
  const recRef = useRef(null);
  const chunksRef = useRef([]);
  const timerRef = useRef(null);
  const cancelRef = useRef(false);
  const elapsedRef = useRef(0);
  const onSavedRef = useRef(onSaved);
  onSavedRef.current = onSaved;

  const quality = QUALITIES.find((q) => q.id === qualityId) || QUALITIES[0];
  const fpsOption = FPS_OPTIONS.find((f) => f.id === fpsId) || FPS_OPTIONS[0];
  const fps = fpsOption?.fps ?? 30;

  const cleanup = useCallback(() => {
    clearInterval(timerRef.current);
    pipelineRef.current?.cleanup();
    pipelineRef.current = null;
    pipRef.current?.close();
    pipRef.current = null;
    companionRef.current?.sendState({ active: false });
    streamRef.current?.getTracks().forEach((t) => t.stop());
    streamRef.current = null;
    recRef.current = null;
  }, []);

  useEffect(() => () => { cleanup(); }, [cleanup]);

  useEffect(() => {
    if (phase === "idle") return;
    const warn = (e) => {
      e.preventDefault();
      e.returnValue = "";
    };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [phase]);

  const stop = useCallback(() => {
    const rec = recRef.current;
    if (rec && rec.state !== "inactive") {
      rec.stop();
    } else {
      cancelRef.current = true;
      cleanup();
      setPhase("idle");
    }
  }, [cleanup]);

  const begin = useCallback(
    (stream, q, settings, targetFps) => {
      const mimeType = pickMime();
      const effectiveBitrate = Math.min(50_000_000, Math.round(q.bitrate * (targetFps / 30)));
      const rec = new MediaRecorder(stream, {
        mimeType,
        videoBitsPerSecond: effectiveBitrate,
        audioBitsPerSecond: 192_000,
      });
      chunksRef.current = [];
      elapsedRef.current = 0;
      setElapsed(0);
      rec.ondataavailable = (e) => e.data.size && chunksRef.current.push(e.data);
      rec.onstop = () => {
        const blob = new Blob(chunksRef.current, { type: mimeType || "video/webm" });
        const duration = Math.max(1, elapsedRef.current);
        cleanup();
        if (!blob.size) {
          toast.error("Nothing was captured. Please try again.");
          setPhase("idle");
          return;
        }
        setResult({
          blob,
          url: URL.createObjectURL(blob),
          duration,
          width: settings.width || 0,
          height: settings.height || 0,
          quality: q.id,
          fps: settings.frameRate || targetFps,
        });
        setTitle(`Recording ${new Date().toISOString().slice(0, 16).replace("T", " ")}`);
        setPhase("review");
      };
      rec.onerror = () => {
        toast.error("Recording failed unexpectedly.");
        stop();
      };
      recRef.current = rec;
      startedAtRef.current = Date.now();
      pausedMsRef.current = 0;
      pauseStartRef.current = 0;
      rec.start(1000);
      timerRef.current = setInterval(() => {
        if (rec.state === "recording") {
          const secs = Math.floor((Date.now() - startedAtRef.current - pausedMsRef.current) / 1000);
          if (secs !== elapsedRef.current) {
            elapsedRef.current = secs;
            setElapsed(secs);
          }
        }
      }, 500);
      setPhase("recording");
    },
    [cleanup, stop]
  );

  const start = useCallback(async () => {
    if (!navigator.mediaDevices?.getDisplayMedia || typeof MediaRecorder === "undefined") {
      return toast.error("This browser can't record the screen. Use the latest Chrome, Edge or Firefox on desktop.");
    }

    if (fpsOption?.experimental) {
      toast("Experimental FPS: actual capture rate depends on your display and system. Dropped frames may occur.", {
        icon: "⚠️",
        duration: 6000,
      });
    }

    let stream;
    let requestedFps = fps;
    const audioConstraint = audio
      ? {
          echoCancellation: false,
          noiseSuppression: false,
          autoGainControl: false,
          channelCount: 2,
          sampleRate: 48000,
        }
      : false;
    const videoConstraint = {
      width: { ideal: quality.w },
      height: { ideal: quality.h },
      frameRate: { ideal: requestedFps, max: requestedFps },
    };
    try {
      try {
        stream = await navigator.mediaDevices.getDisplayMedia({
          video: videoConstraint,
          audio: audioConstraint,
        });
      } catch (firstErr) {
        if (firstErr.name === "NotAllowedError" || !audio) throw firstErr;
        // Fallback if browser rejects advanced audio constraints on display capture
        stream = await navigator.mediaDevices.getDisplayMedia({
          video: videoConstraint,
          audio: true,
        });
      }
    } catch (e) {
      if (e.name === "NotAllowedError") {
        toast.error("Screen sharing was cancelled or blocked.");
        return;
      }
      if (requestedFps !== 30) {
        toast.warn(`Could not capture at ${requestedFps} FPS (${e.name}). Falling back to 30 FPS.`);
        requestedFps = 30;
        try {
          stream = await navigator.mediaDevices.getDisplayMedia({
            video: { width: { ideal: quality.w }, height: { ideal: quality.h }, frameRate: { ideal: 30, max: 30 } },
            audio: audio ? true : false,
          });
        } catch (e2) {
          toast.error(e2.name === "NotAllowedError" ? "Screen sharing was cancelled or blocked." : `Could not start capture: ${e2.message}`);
          return;
        }
      } else {
        toast.error(`Could not start capture: ${e.message}`);
        return;
      }
    }

    const track = stream.getVideoTracks()[0];
    if ("contentHint" in track) {
      track.contentHint = "detail"; // Prioritize sharp text & UI edges over motion blur
    }
    try {
      await track.applyConstraints({ width: { ideal: quality.w }, height: { ideal: quality.h } });
    } catch {
      /* keep default */
    }
    const settings = track.getSettings();
    const actualFps = settings.frameRate || requestedFps;
    setActual({ w: settings.width, h: settings.height, fps: actualFps });
    streamRef.current = stream;
    track.addEventListener("ended", stop);
    cancelRef.current = false;
    setPhase("countdown");
    for (let i = 3; i > 0; i--) {
      setCount(i);
      await new Promise((r) => setTimeout(r, 1000));
      if (cancelRef.current) return;
    }

    let recordStream = stream;
    if (filterNotifications || cameraEnabled) {
      const composed = createComposedStream({
        screenStream: stream,
        webcamStream: cameraEnabled ? cameraStream : null,
        fps: requestedFps,
        filterNotifications,
        initialCameraConfig: cameraConfig,
      });
      if (composed.supported) {
        recordStream = composed.stream;
        pipelineRef.current = composed;
      } else {
        toast.error("Canvas composition is not supported in this browser.");
      }
    }
    begin(recordStream, quality, settings, requestedFps);
  }, [fpsOption, fps, quality, audio, stop, filterNotifications, cameraEnabled, cameraStream, cameraConfig, begin]);

  useEffect(() => {
    const onStart = () => start();
    window.addEventListener("vertex-start-recording", onStart);
    return () => window.removeEventListener("vertex-start-recording", onStart);
  }, [start]);

  const togglePause = useCallback(() => {
    const rec = recRef.current;
    if (!rec) return;
    if (rec.state === "recording") {
      pauseStartRef.current = Date.now();
      rec.pause();
      setPhase("paused");
    } else if (rec.state === "paused") {
      if (pauseStartRef.current) pausedMsRef.current += Date.now() - pauseStartRef.current;
      pauseStartRef.current = 0;
      rec.resume();
      setPhase("recording");
    }
  }, []);

  const saveTillThisPoint = useCallback(async () => {
    const rec = recRef.current;
    if (!rec) return;
    setSavingSnapshot(true);
    try {
      if (rec.state === "recording" && typeof rec.requestData === "function") {
        await new Promise((resolve) => {
          const timer = setTimeout(resolve, 400);
          const onData = () => {
            clearTimeout(timer);
            rec.removeEventListener("dataavailable", onData);
            resolve();
          };
          rec.addEventListener("dataavailable", onData, { once: true });
          try {
            rec.requestData();
          } catch {
            clearTimeout(timer);
            resolve();
          }
        });
      }
      if (!chunksRef.current.length) {
        toast.error("No recorded chunks available yet. Wait a moment and try again.");
        return;
      }
      const snapshotBlob = new Blob([...chunksRef.current], { type: rec.mimeType || "video/webm" });
      await saveRecordingToCloud({
        blob: snapshotBlob,
        title: `Snapshot ${new Date().toLocaleTimeString()}`,
        quality: quality.id,
        selectedQuality: quality.id,
        selectedWidth: quality.w,
        selectedHeight: quality.h,
        duration: Math.max(1, elapsedRef.current),
        width: actual?.w || quality.w,
        height: actual?.h || quality.h,
        fps: actual?.fps || fps,
        format: "webm",
      });
      toast.success("Saved recording up to this point!");
      onSavedRef.current?.();
    } catch (e) {
      toast.error(e?.message || "Failed to save snapshot");
    } finally {
      setSavingSnapshot(false);
    }
  }, [quality, actual, fps]);

  const takeScreenshot = useCallback(async () => {
    let dataUrl = pipelineRef.current?.captureScreenshot?.();
    if (!dataUrl && streamRef.current) {
      const track = streamRef.current.getVideoTracks()[0];
      if (track) {
        const video = document.createElement("video");
        video.srcObject = new MediaStream([track]);
        video.muted = true;
        await video.play().catch(() => {});
        const c = document.createElement("canvas");
        c.width = video.videoWidth || 1280;
        c.height = video.videoHeight || 720;
        c.getContext("2d").drawImage(video, 0, 0, c.width, c.height);
        dataUrl = c.toDataURL("image/png");
        video.pause();
        video.srcObject = null;
      }
    }
    if (!dataUrl) {
      toast.error("Could not capture screenshot");
      return;
    }
    const a = document.createElement("a");
    a.href = dataUrl;
    a.download = `VertexRecord_${new Date().toISOString().replace(/[:.]/g, "-")}.png`;
    a.click();
    toast.success("Screenshot saved (PNG)");
  }, []);

  const toggleCameraVisible = useCallback(() => {
    setCameraConfig((prev) => {
      const next = { ...prev, visible: !prev.visible };
      pipelineRef.current?.updateCameraConfig(next);
      return next;
    });
  }, []);

  const openPip = useCallback(async () => {
    try {
      pipRef.current?.close();
      pipRef.current = await openPipToolbar({
        phase,
        elapsedText: fmtDuration(elapsedRef.current),
        cameraEnabled,
        cameraVisible: cameraConfig.visible,
        onTogglePause: togglePause,
        onSaveTillNow: saveTillThisPoint,
        onScreenshot: takeScreenshot,
        onToggleCameraVisible: toggleCameraVisible,
        onEndRecording: stop,
      });
    } catch (e) {
      toast.error(e?.message || "Could not open floating window");
    }
  }, [phase, cameraEnabled, cameraConfig.visible, togglePause, saveTillThisPoint, takeScreenshot, toggleCameraVisible, stop]);

  const actionsRef = useRef({});
  actionsRef.current = { togglePause, saveTillThisPoint, takeScreenshot, toggleCameraVisible, stop };

  useEffect(() => {
    const bridge = connectCompanionBridge({
      onStatusChange: setCompanionConnected,
      onCommand: (action) => {
        if (action === "toggle_pause") actionsRef.current.togglePause?.();
        else if (action === "save_till_now") actionsRef.current.saveTillThisPoint?.();
        else if (action === "screenshot") actionsRef.current.takeScreenshot?.();
        else if (action === "toggle_camera") actionsRef.current.toggleCameraVisible?.();
        else if (action === "stop") actionsRef.current.stop?.();
      },
    });
    companionRef.current = bridge;
    return () => bridge.close();
  }, []);

  useEffect(() => {
    const isLive = phase === "recording" || phase === "paused";
    const payload = {
      active: isLive,
      phase,
      elapsedText: fmtDuration(elapsed),
      cameraEnabled,
      cameraVisible: cameraConfig.visible,
    };
    companionRef.current?.sendState(payload);
    pipRef.current?.update(payload);
  }, [phase, elapsed, cameraEnabled, cameraConfig.visible]);

  const discard = useCallback(() => {
    if (result?.url) URL.revokeObjectURL(result.url);
    setResult(null);
    setPhase("idle");
  }, [result]);

  const save = useCallback(async () => {
    if (!result) return;
    const t = title.trim().replace(/\s+/g, " ");
    if (!t) return setTitleErr("Give your recording a title");
    if (t.length > 100) return setTitleErr("Title can be at most 100 characters");
    setProgress(0);
    try {
      await saveRecordingToCloud({
        blob: result.blob,
        title: t,
        quality: result.quality,
        selectedQuality: quality.id,
        selectedWidth: quality.w,
        selectedHeight: quality.h,
        duration: result.duration,
        width: result.width,
        height: result.height,
        fps: result.fps || 30,
        format: "webm",
        onProgress: setProgress,
      });
      toast.success("Saved to your library");
      discard();
      onSavedRef.current?.();
    } catch (e) {
      toast.error(e.message || errMsg(e));
    } finally {
      setProgress(null);
    }
  }, [result, title, discard]);

  const downloadLocal = useCallback(() => {
    if (!result) return;
    const a = document.createElement("a");
    a.href = result.url;
    a.download = `${title.trim().replace(/[^\w\- ]+/g, "") || "recording"}.webm`;
    a.click();
    recordDownload(user?.id);
  }, [result, title, user?.id]);

  const value = {
    phase,
    setPhase,
    immersive,
    setImmersive,
    filterNotifications,
    setFilterNotifications,
    cameraEnabled,
    setCameraEnabled,
    cameraStream,
    setCameraStream,
    cameraConfig,
    setCameraConfig,
    savingSnapshot,
    companionConnected,
    qualityId,
    setQualityId,
    fpsId,
    setFpsId,
    audio,
    setAudio,
    count,
    elapsed,
    result,
    title,
    setTitle,
    titleErr,
    setTitleErr,
    progress,
    actual,
    quality,
    fpsOption,
    fps,
    pipelineRef,
    start,
    stop,
    togglePause,
    saveTillThisPoint,
    takeScreenshot,
    toggleCameraVisible,
    openPip,
    pipSupported: isDocumentPipSupported(),
    discard,
    save,
    downloadLocal,
    onSaved: () => onSavedRef.current?.(),
  };

  return <RecorderContext.Provider value={value}>{children}</RecorderContext.Provider>;
}

export function useRecorder() {
  const ctx = useContext(RecorderContext);
  if (!ctx) throw new Error("useRecorder must be used within RecorderProvider");
  return ctx;
}
