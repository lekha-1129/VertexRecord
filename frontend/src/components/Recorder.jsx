import { useEffect, useRef, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { Download, Monitor, Pause, Play, Save, Scissors, Square, Trash2, Volume2, VolumeX, Crown } from "lucide-react";
import NotificationHidingSetting from "./NotificationHidingSetting";
import WebcamSettings from "./WebcamSettings";
import { QUALITIES, FPS_OPTIONS, fmtBytes, fmtDuration } from "../constants";
import { useRecorder } from "../RecorderContext";
import { useSubscription } from "../SubscriptionContext";
import VideoEditor from "./editor/VideoEditor";
import { Button } from "./ui";

export default function Recorder({ onSaved }) {
  const { isPremium, openUpgradeModal } = useSubscription();
  const countdownRef = useRef(null);
  const [showDiscardModal, setShowDiscardModal] = useState(false);
  const {
    phase,
    setPhase,
    immersive,
    setImmersive,
    setFilterNotifications,
    cameraEnabled,
    setCameraEnabled,
    cameraStream,
    setCameraStream,
    cameraConfig,
    setCameraConfig,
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
    openPip,
    pipSupported,
    discard,
    save,
    downloadLocal,
  } = useRecorder();

  useEffect(() => {
    if (phase === "countdown") {
      countdownRef.current?.scrollIntoView({ behavior: "smooth", block: "end" });
    }
  }, [phase]);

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
                const locked = f.id === "120" && !isPremium;
                return (
                  <button key={f.id} role="radio" aria-checked={on} onClick={() => (locked ? openUpgradeModal("120 FPS Ultra Recording") : setFpsId(f.id))} disabled={phase === "countdown"}
                    className={`relative rounded-2xl border p-3 text-left transition ${on ? "border-transparent text-[#080808]" : "border-white/10 text-white hover:border-[#F5D66E]/40 hover:bg-white/5"}`}>
                    {on && <motion.span layoutId="fps-active" className="absolute inset-0 rounded-2xl bg-[#F5D66E]" transition={{ type: "spring", stiffness: 350, damping: 30 }} />}
                    <div className="relative flex items-center gap-2">
                      <span className="relative block text-lg font-extrabold">{f.label}</span>
                      {locked ? (
                        <span className="inline-flex items-center gap-1 text-[10px] font-bold rounded-full px-1.5 py-0.5 bg-[#F5D66E]/20 text-[#F5D66E] border border-[#F5D66E]/40">
                          <Crown size={10} /> PRO
                        </span>
                      ) : f.experimental ? (
                        <span className={`text-[10px] border rounded-full px-1.5 py-0.5 ${on ? "border-[#080808]/30 text-[#080808]/80" : "border-white/20 text-slate-400"}`}>experimental</span>
                      ) : null}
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
            <div className="mt-6 flex flex-wrap justify-center gap-3">
              <Button variant="ghost" onClick={togglePause}>{phase === "paused" ? <><Play size={18} /> Resume</> : <><Pause size={18} /> Pause</>}</Button>
              {pipSupported && (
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
                <Button variant="ghost" onClick={() => setShowDiscardModal(true)} disabled={progress !== null}>
                  <Trash2 size={16} /> Discard
                </Button>
              </div>
            </div>
          </motion.div>
        )}
      </>

      <AnimatePresence>
        {phase === "countdown" && (
          <motion.div
            ref={countdownRef}
            initial={{ opacity: 0, y: 24 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: 12 }}
            transition={{ duration: 0.35, ease: "easeOut" }}
            className="absolute inset-0 z-10 grid place-items-center bg-ink-950/85 backdrop-blur-sm"
          >
            <div className="text-center">
              <AnimatePresence mode="wait">
                <motion.div
                  key={count}
                  initial={{ scale: 1.5, opacity: 0, y: -12 }}
                  animate={{ scale: 1, opacity: 1, y: 0 }}
                  exit={{ scale: 0.75, opacity: 0, y: 12 }}
                  transition={{ duration: 0.28, ease: "easeOut" }}
                  className="text-9xl font-extrabold text-white"
                >
                  {count}
                </motion.div>
              </AnimatePresence>
              <p className="mt-2 text-slate-400">Recording starts in a moment</p>
              <button onClick={stop} className="mt-4 text-sm font-semibold text-rose-300 hover:text-rose-200">Cancel</button>
            </div>
          </motion.div>
        )}
      </AnimatePresence>
      <AnimatePresence>
        {showDiscardModal && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            onClick={() => setShowDiscardModal(false)}
            className="fixed inset-0 z-50 grid place-items-center bg-black/70 p-4 backdrop-blur-xs"
          >
            <motion.div
              initial={{ scale: 0.95, opacity: 0 }}
              animate={{ scale: 1, opacity: 1 }}
              exit={{ scale: 0.95, opacity: 0 }}
              onClick={(e) => e.stopPropagation()}
              className="w-full max-w-sm rounded-2xl border border-[#262626] bg-[#141414] p-5 shadow-2xl"
            >
              <h3 className="text-base font-bold text-white">Discard recording?</h3>
              <p className="mt-1.5 text-sm text-slate-400">
                This recording hasn&apos;t been saved yet. Discarding it will permanently remove it.
              </p>
              <div className="mt-5 flex justify-end gap-2">
                <Button variant="ghost" onClick={() => setShowDiscardModal(false)}>
                  Keep it
                </Button>
                <Button
                  variant="danger"
                  onClick={() => {
                    setShowDiscardModal(false);
                    discard();
                  }}
                >
                  Discard
                </Button>
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>
    </section>
  );
}
