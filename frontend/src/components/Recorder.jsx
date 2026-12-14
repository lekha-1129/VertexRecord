import { useCallback, useEffect, useRef, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import toast from "react-hot-toast";
import { Circle, Download, Monitor, Pause, Play, Save, Scissors, Square, Trash2, Volume2, VolumeX } from "lucide-react";
import { errMsg } from "../api";
import NotificationHidingSetting from "./NotificationHidingSetting";
import FloatingToolbar from "./FloatingToolbar";
import WebcamSettings from "./WebcamSettings";
import { createComposedStream } from "../utils/compositionPipeline";
import { isDocumentPipSupported, openPipToolbar } from "../utils/pipToolbar";
import { connectCompanionBridge } from "../utils/companionBridge";
import { QUALITIES, FPS_OPTIONS, fmtBytes, fmtDuration } from "../constants";
import { saveRecordingToCloud } from "../utils/saveRecording";
import { recordDownload } from "../utils/recordingStats";
import { useAuth } from "../AuthContext";
import VideoEditor from "./editor/VideoEditor";
import { Button } from "./ui";

const pickMime = () =>
  ["video/webm;codecs=vp9,opus", "video/webm;codecs=vp8,opus", "video/webm"].find((t) => MediaRecorder.isTypeSupported(t));

export default function Recorder({ onSaved }) {
  const { user } = useAuth();
  const [phase, setPhase] = useState("idle"); // idle | countdown | recording | paused | review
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
  const pipelineRef = useRef(null);
  const pipRef = useRef(null);
  const companionRef = useRef(null);
  const startedAtRef = useRef(0);
  const pausedMsRef = useRef(0);
  const pauseStartRef = useRef(0);
  const [qualityId, setQualityId] = useState("720p");
  const [fpsId, setFpsId] = useState("30");
  const [audio, setAudio] = useState(true);
  const [count, setCount] = useState(3);
  const [elapsed, setElapsed] = useState(0);
  const [result, setResult] = useState(null);
  const [title, setTitle] = useState("");
  const [titleErr, setTitleErr] = useState("");
  const [progress, setProgress] = useState(null);
  const [actual, setActual] = useState(null);

  const streamRef = useRef(null);
  const recRef = useRef(null);
  const chunksRef = useRef([]);
  const timerRef = useRef(null);
  const cancelRef = useRef(false);
  const elapsedRef = useRef(0);
  const quality = QUALITIES.find((q) => q.id === qualityId);
  const fpsOption = FPS_OPTIONS.find((f) => f.id === fpsId);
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
    const warn = (e) => { e.preventDefault(); e.returnValue = ""; };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [phase]);

  const stop = useCallback(() => {
    const rec = recRef.current;
    if (rec && rec.state !== "inactive") rec.stop();
    else { cancelRef.current = true; cleanup(); setPhase("idle"); }
  }, [cleanup]);

  const begin = (stream, q, settings, fps) => {
    const mimeType = pickMime();
    // Scale bitrate with frame rate so per-frame quality is preserved at higher FPS
    // without changing resolution (requirement: do not auto-increase resolution).
    const effectiveBitrate = Math.round(q.bitrate * (fps / 30));
    const rec = new MediaRecorder(stream, { mimeType, videoBitsPerSecond: effectiveBitrate, audioBitsPerSecond: 128_000 });
    chunksRef.current = [];
    elapsedRef.current = 0;
    setElapsed(0);
    rec.ondataavailable = (e) => e.data.size && chunksRef.current.push(e.data);
    rec.onstop = () => {
      const blob = new Blob(chunksRef.current, { type: mimeType || "video/webm" });
      const duration = Math.max(1, elapsedRef.current);
      cleanup();
      if (!blob.size) { toast.error("Nothing was captured. Please try again."); setPhase("idle"); return; }
      setResult({ blob, url: URL.createObjectURL(blob), duration, width: settings.width || 0, height: settings.height || 0, quality: q.id, fps: settings.frameRate || fps });
      setTitle(`Recording ${new Date().toISOString().slice(0, 16).replace("T", " ")}`);
      setPhase("review");
    };
    rec.onerror = () => { toast.error("Recording failed unexpectedly."); stop(); };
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
  };

  const start = async () => {
    if (!navigator.mediaDevices?.getDisplayMedia || typeof MediaRecorder === "undefined")
      return toast.error("This browser can't record the screen. Use the latest Chrome, Edge or Firefox on desktop.");

    if (fpsOption?.experimental) {
      toast("Experimental FPS: actual capture rate depends on your display and system. Dropped frames may occur.", { icon: "⚠️", duration: 6000 });
    }

    let stream;
    let requestedFps = fps;
    try {
      stream = await navigator.mediaDevices.getDisplayMedia({
        video: { width: { ideal: quality.w }, height: { ideal: quality.h }, frameRate: { ideal: requestedFps, max: requestedFps } },
        audio,
      });
    } catch (e) {
      if (e.name === "NotAllowedError") {
        toast.error("Screen sharing was cancelled or blocked.");
        return;
      }
      // The requested frame rate is a hard constraint; if the capture pipeline
      // cannot sustain it, fall back to 30 FPS and inform the user.
      if (requestedFps !== 30) {
        toast.warn(`Could not capture at ${requestedFps} FPS (${e.name}). Falling back to 30 FPS.`);
        requestedFps = 30;
        try {
          stream = await navigator.mediaDevices.getDisplayMedia({
            video: { width: { ideal: quality.w }, height: { ideal: quality.h }, frameRate: { ideal: 30, max: 30 } },
            audio,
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
    try { await track.applyConstraints({ width: { ideal: quality.w }, height: { ideal: quality.h } }); } catch { /* keep default */ }
    const settings = track.getSettings();
    const actualFps = settings.frameRate || requestedFps;
    setActual({ w: settings.width, h: settings.height, fps: actualFps });
    streamRef.current = stream;
    track.addEventListener("ended", stop); // user clicked the browser's "Stop sharing"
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
  };

  useEffect(() => {
    const onStart = () => start();
    window.addEventListener("vertex-start-recording", onStart);
    return () => window.removeEventListener("vertex-start-recording", onStart);
  });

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
      // Flush any buffered media chunk asynchronously without stopping MediaRecorder
      if (rec.state === "recording" && typeof rec.requestData === "function") {
        await new Promise((resolve) => {
          const timer = setTimeout(resolve, 400);
          const onData = () => { clearTimeout(timer); rec.removeEventListener("dataavailable", onData); resolve(); };
          rec.addEventListener("dataavailable", onData, { once: true });
          try { rec.requestData(); } catch { clearTimeout(timer); resolve(); }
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
        duration: Math.max(1, elapsedRef.current),
        width: actual?.w || quality.w,
        height: actual?.h || quality.h,
        fps: actual?.fps || fps,
        format: "webm",
      });
      toast.success("Saved recording up to this point!");
      onSaved?.();
    } catch (e) {
      toast.error(e?.message || "Failed to save snapshot");
    } finally {
      setSavingSnapshot(false);
    }
  }, [quality, actual, fps, onSaved]);

  const takeScreenshot = async () => {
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
  };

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
  }, [phase, cameraEnabled, cameraConfig.visible, togglePause, saveTillThisPoint, toggleCameraVisible, stop]);

  // Connect to optional Electron Desktop Companion + keep PiP & Companion synced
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

  const discard = () => {
    if (result) URL.revokeObjectURL(result.url);
    setResult(null);
    setPhase("idle");
  };

  const save = async () => {
    const t = title.trim().replace(/\s+/g, " ");
    if (!t) return setTitleErr("Give your recording a title");
    if (t.length > 100) return setTitleErr("Title can be at most 100 characters");
    setProgress(0);
    try {
      await saveRecordingToCloud({
        blob: result.blob,
        title: t,
        quality: result.quality,
        duration: result.duration,
        width: result.width,
        height: result.height,
        fps: result.fps || 30,
        format: "webm",
        onProgress: setProgress,
      });
      toast.success("Saved to your library");
      discard();
      onSaved();
    } catch (e) {
      toast.error(e.message || errMsg(e));
    } finally {
      setProgress(null);
    }
  };

  const downloadLocal = () => {
    const a = document.createElement("a");
    a.href = result.url;
    a.download = `${title.trim().replace(/[^\w\- ]+/g, "") || "recording"}.webm`;
    a.click();
    recordDownload(user?.id);
  };

  const live = phase === "recording" || phase === "paused";

  if (phase === "editing" && result) {
    return (
      <div className="fixed inset-0 z-50 overflow-hidden bg-[#080808]">
        <VideoEditor
          recording={{ ...result, title }}
          onBack={() => setPhase("review")}
          onSavedToLibrary={onSaved}
          immersive={immersive}
          setImmersive={setImmersive}
        />
      </div>
    );
  }

  return (
    <section id="recorder-section" className="glass relative overflow-hidden p-6 sm:p-8">
      <>
        {(phase === "idle" || phase === "countdown") && (
          <motion.div key="setup" initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -12 }}>
            <h2 className="text-xl font-extrabold">New recording</h2>
            <p className="mt-1 text-sm text-slate-400">Pick a quality, then choose the screen, window or tab to capture.</p>

            <div role="radiogroup" aria-label="Recording quality" className="mt-6 grid grid-cols-2 gap-3 sm:grid-cols-4 lg:grid-cols-7">
              {QUALITIES.map((q) => {
                const on = q.id === qualityId;
                return (
                  <button key={q.id} role="radio" aria-checked={on} onClick={() => setQualityId(q.id)} disabled={phase === "countdown"}
                    className={`relative rounded-2xl border p-3 text-left transition ${on ? "border-transparent text-[#080808]" : "border-white/10 text-white hover:border-[#F5D66E]/40 hover:bg-white/5"}`}>
                    {on && <motion.span layoutId="q-active" className="absolute inset-0 rounded-2xl bg-[#F5D66E]" transition={{ type: "spring", stiffness: 350, damping: 30 }} />}
                    <span className="relative block text-lg font-extrabold">{q.label}</span>
                    <span className={`relative block text-xs ${on ? "text-[#080808]/80" : "text-slate-500"}`}>{q.tag}</span>
                  </button>
                );
              })}
            </div>

            <div role="radiogroup" aria-label="Recording frame rate" className="mt-6 grid grid-cols-4 gap-3">
              <div className="col-span-4 text-xs font-semibold text-slate-500 uppercase tracking-wider mb-1">Recording FPS</div>
              {FPS_OPTIONS.map((f) => {
                const on = f.id === fpsId;
                return (
                  <button key={f.id} role="radio" aria-checked={on} onClick={() => setFpsId(f.id)} disabled={phase === "countdown"}
                    className={`relative rounded-2xl border p-3 text-left transition ${on ? "border-transparent text-[#080808]" : "border-white/10 text-white hover:border-[#F5D66E]/40 hover:bg-white/5"}`}>
                    {on && <motion.span layoutId="fps-active" className="absolute inset-0 rounded-2xl bg-[#F5D66E]" transition={{ type: "spring", stiffness: 350, damping: 30 }} />}
                    <div className="relative flex items-center gap-2">
                      <span className="relative block text-lg font-extrabold">{f.label}</span>
                      {f.experimental && <span className={`text-[10px] border rounded-full px-1.5 py-0.5 ${on ? "border-[#080808]/30 text-[#080808]/80" : "border-white/20 text-slate-400"}`}>experimental</span>}
                      {on && <span className="ml-auto text-xs font-semibold text-[#080808]/80">selected</span>}
                    </div>
                    <span className={`relative block text-xs ${on ? "text-[#080808]/80" : "text-slate-500"}`}>{f.tag}</span>
                  </button>
                );
              })}
            </div>

            <motion.p key={`${qualityId}-${fpsId}`} initial={{ opacity: 0 }} animate={{ opacity: 1 }} className="mt-4 text-sm text-slate-400">
              {quality.w}×{quality.h} at {fps} fps, about {(quality.bitrate * (fps / 30) / 1_000_000).toFixed(quality.bitrate < 1_000_000 ? 2 : 1)} Mbps.
              {" "}Bitrate scales with frame rate to preserve per-frame quality; resolution is unchanged.
              {fpsOption?.experimental && " 120 FPS is experimental: actual rate depends on your display and may drop frames."}
            </motion.p>

            <NotificationHidingSetting onChange={setFilterNotifications} />
            <WebcamSettings
              enabled={cameraEnabled}
              onToggleEnabled={setCameraEnabled}
              stream={cameraStream}
              onStreamChange={(s) => {
                setCameraStream(s);
                pipelineRef.current?.setWebcamStream(s);
              }}
              config={cameraConfig}
              onConfigChange={(next) => {
                setCameraConfig(next);
                pipelineRef.current?.updateCameraConfig(next);
              }}
            />

            <div className="mt-6 flex flex-wrap items-center gap-3">
              <Button onClick={start} disabled={phase === "countdown"}><Monitor size={18} /> Choose screen and record</Button>
              <button type="button" onClick={() => setAudio(!audio)} aria-pressed={audio}
                className={`inline-flex items-center gap-2 rounded-xl border px-4 py-3 text-sm font-semibold transition ${audio ? "border-[#F5D66E]/60 bg-[#F5D66E]/10 text-[#F5D66E]" : "border-white/10 text-slate-400"}`}>
                {audio ? <Volume2 size={18} /> : <VolumeX size={18} />} {audio ? "Tab or system audio on" : "Audio off"}
              </button>
            </div>
          </motion.div>
        )}

        {live && (
          <>
            <FloatingToolbar
              phase={phase}
              elapsed={elapsed}
              fmtDuration={fmtDuration}
              savingSnapshot={savingSnapshot}
              cameraEnabled={cameraEnabled}
              cameraVisible={cameraConfig.visible}
              companionConnected={companionConnected}
              pipSupported={isDocumentPipSupported()}
              onOpenPip={openPip}
              onTogglePause={togglePause}
              onSaveTillNow={saveTillThisPoint}
              onScreenshot={takeScreenshot}
              onToggleCameraVisible={toggleCameraVisible}
              onEndRecording={stop}
            />
            <motion.div key="live" initial={{ opacity: 0, scale: 0.97 }} animate={{ opacity: 1, scale: 1 }} exit={{ opacity: 0 }} className="flex flex-col items-center py-6 text-center">
            <div className="relative grid h-16 w-16 place-items-center">
              {phase === "recording" && <span className="absolute h-8 w-8 animate-ring rounded-full bg-rose-500" />}
              <span className={`relative h-8 w-8 rounded-full ${phase === "recording" ? "bg-rose-500" : "bg-amber-400"}`} />
            </div>
            <div className="mt-2 font-mono text-5xl font-extrabold tabular-nums">{fmtDuration(elapsed)}</div>
            <p className="mt-2 text-sm text-slate-400">
              {phase === "paused" ? "Paused" : "Recording"} at {quality.label} · {actual?.fps ?? fps} fps
              {actual?.w ? ` (capturing ${actual.w}×${actual.h})` : ""}
            </p>
            {filterNotifications && (
              <span className="mt-2 inline-flex items-center gap-1.5 rounded-full bg-[#F5D66E]/15 px-3 py-1 text-xs font-medium text-[#F5D66E]">
                Notification filtering active
              </span>
            )}
            <div className="mt-6 flex flex-wrap justify-center gap-3">
              <Button variant="ghost" onClick={togglePause}>{phase === "paused" ? <><Play size={18} /> Resume</> : <><Pause size={18} /> Pause</>}</Button>
              {isDocumentPipSupported() && (
                <Button variant="ghost" onClick={openPip}>Float Above All Apps</Button>
              )}
              <Button variant="danger" onClick={stop}><Square size={16} /> Stop recording</Button>
            </div>
            {cameraEnabled && (
              <div className="mt-4 flex flex-wrap items-center justify-center gap-1.5 text-[11px]">
                <span className="text-slate-400 mr-1">Camera:</span>
                {[
                  { label: "Top Left", xRatio: 0.03, yRatio: 0.04 },
                  { label: "Top Right", xRatio: 0.8, yRatio: 0.04 },
                  { label: "Bottom Left", xRatio: 0.03, yRatio: 0.74 },
                  { label: "Bottom Right", xRatio: 0.8, yRatio: 0.74 },
                ].map((p) => (
                  <button
                    key={p.label}
                    type="button"
                    onClick={() => {
                      const next = { ...cameraConfig, xRatio: p.xRatio, yRatio: p.yRatio };
                      setCameraConfig(next);
                      pipelineRef.current?.updateCameraConfig(next);
                    }}
                    className="rounded-lg border border-white/10 bg-white/5 px-2 py-1 text-slate-300 hover:bg-white/10"
                  >
                    {p.label}
                  </button>
                ))}
              </div>
            )}
          </motion.div>
          </>
        )}

        {phase === "review" && result && (
          <motion.div key="review" initial={{ opacity: 0, y: 16 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }} className="grid gap-6 lg:grid-cols-[1.4fr_1fr]">
            <video src={result.url} controls className="aspect-video w-full rounded-2xl bg-black" />
            <div className="flex flex-col gap-4">
              <div>
                <h2 className="text-xl font-extrabold">Review your recording</h2>
                <p className="mt-1 text-sm text-slate-400">
                  {result.quality.toUpperCase()} · {result.fps} fps · {fmtDuration(result.duration)} · {fmtBytes(result.blob.size)}
                </p>
              </div>
              <div>
                <label htmlFor="title" className="mb-1.5 block text-sm font-semibold text-slate-300">Title</label>
                <input id="title" value={title} maxLength={110} onChange={(e) => { setTitle(e.target.value); setTitleErr(""); }}
                  className={`w-full rounded-xl border bg-white/5 px-4 py-3 text-sm outline-none focus:ring-2 ${titleErr ? "border-rose-400/70 focus:ring-rose-400/30" : "border-white/10 focus:border-[#F5D66E] focus:ring-[#F5D66E]/30"}`} />
                {titleErr && <p role="alert" className="pt-1.5 text-xs font-medium text-rose-300">{titleErr}</p>}
              </div>
              {progress !== null && (
                <div>
                  <div className="h-2 overflow-hidden rounded-full bg-white/10">
                    <motion.div className="h-full bg-[#F5D66E]" animate={{ width: `${progress}%` }} />
                  </div>
                  <p className="pt-1.5 text-xs text-slate-400">Saving to library… {progress}%</p>
                </div>
              )}
              <div className="mt-auto flex flex-wrap gap-3">
                <Button onClick={() => setPhase("editing")} disabled={progress !== null}><Scissors size={16} /> Edit Recording</Button>
                <Button variant="ghost" onClick={downloadLocal} disabled={progress !== null}><Download size={16} /> Download Original</Button>
                <Button variant="ghost" onClick={save} loading={progress !== null}><Save size={16} /> Save Original</Button>
                <Button variant="ghost" onClick={() => window.confirm("Discard this recording? It hasn't been saved.") && discard()} disabled={progress !== null}>
                  <Trash2 size={16} /> Discard
                </Button>
              </div>
            </div>
          </motion.div>
        )}
      </>

      <AnimatePresence>
        {phase === "countdown" && (
          <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} className="absolute inset-0 z-10 grid place-items-center bg-ink-950/85 backdrop-blur-sm">
            <div className="text-center">
              <AnimatePresence mode="wait">
                <motion.div key={count} initial={{ scale: 2.2, opacity: 0 }} animate={{ scale: 1, opacity: 1 }} exit={{ scale: 0.4, opacity: 0 }} transition={{ duration: 0.35 }}
                  className="text-9xl font-extrabold text-white">{count}</motion.div>
              </AnimatePresence>
              <p className="mt-2 text-slate-400">Recording starts in a moment</p>
              <button onClick={stop} className="mt-4 text-sm font-semibold text-rose-300 hover:text-rose-200">Cancel</button>
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </section>
  );
}
