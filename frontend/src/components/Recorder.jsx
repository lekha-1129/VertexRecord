import { useCallback, useEffect, useRef, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import toast from "react-hot-toast";
import { Circle, Download, Monitor, Pause, Play, Save, Square, Trash2, Volume2, VolumeX } from "lucide-react";
import { api, errMsg } from "../api";
import { supabase } from "../supabase";
import { QUALITIES, fmtBytes, fmtDuration } from "../constants";
import { Button } from "./ui";

const pickMime = () =>
  ["video/webm;codecs=vp9,opus", "video/webm;codecs=vp8,opus", "video/webm"].find((t) => MediaRecorder.isTypeSupported(t));

export default function Recorder({ onSaved }) {
  const [phase, setPhase] = useState("idle"); // idle | countdown | recording | paused | review
  const [qualityId, setQualityId] = useState("720p");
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

  const cleanup = useCallback(() => {
    clearInterval(timerRef.current);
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

  const begin = (stream, q, settings) => {
    const mimeType = pickMime();
    const rec = new MediaRecorder(stream, { mimeType, videoBitsPerSecond: q.bitrate, audioBitsPerSecond: 128_000 });
    chunksRef.current = [];
    elapsedRef.current = 0;
    setElapsed(0);
    rec.ondataavailable = (e) => e.data.size && chunksRef.current.push(e.data);
    rec.onstop = () => {
      const blob = new Blob(chunksRef.current, { type: mimeType || "video/webm" });
      const duration = Math.max(1, elapsedRef.current);
      cleanup();
      if (!blob.size) { toast.error("Nothing was captured. Please try again."); setPhase("idle"); return; }
      setResult({ blob, url: URL.createObjectURL(blob), duration, width: settings.width || 0, height: settings.height || 0, quality: q.id });
      setTitle(`Recording ${new Date().toISOString().slice(0, 16).replace("T", " ")}`);
      setPhase("review");
    };
    rec.onerror = () => { toast.error("Recording failed unexpectedly."); stop(); };
    recRef.current = rec;
    rec.start(1000);
    timerRef.current = setInterval(() => {
      if (rec.state === "recording") { elapsedRef.current += 1; setElapsed(elapsedRef.current); }
    }, 1000);
    setPhase("recording");
  };

  const start = async () => {
    if (!navigator.mediaDevices?.getDisplayMedia || typeof MediaRecorder === "undefined")
      return toast.error("This browser can't record the screen. Use the latest Chrome, Edge or Firefox on desktop.");
    let stream;
    try {
      stream = await navigator.mediaDevices.getDisplayMedia({
        video: { width: { ideal: quality.w }, height: { ideal: quality.h }, frameRate: { ideal: 30, max: 30 } },
        audio,
      });
    } catch (e) {
      toast.error(e.name === "NotAllowedError" ? "Screen sharing was cancelled or blocked." : `Could not start capture: ${e.message}`);
      return;
    }
    const track = stream.getVideoTracks()[0];
    try { await track.applyConstraints({ width: { ideal: quality.w }, height: { ideal: quality.h } }); } catch { /* keep default */ }
    const settings = track.getSettings();
    setActual({ w: settings.width, h: settings.height });
    streamRef.current = stream;
    track.addEventListener("ended", stop); // user clicked the browser's "Stop sharing"
    cancelRef.current = false;
    setPhase("countdown");
    for (let i = 3; i > 0; i--) {
      setCount(i);
      await new Promise((r) => setTimeout(r, 1000));
      if (cancelRef.current) return;
    }
    begin(stream, quality, settings);
  };

  const togglePause = () => {
    const rec = recRef.current;
    if (!rec) return;
    if (rec.state === "recording") { rec.pause(); setPhase("paused"); }
    else if (rec.state === "paused") { rec.resume(); setPhase("recording"); }
  };

  const discard = () => {
    if (result) URL.revokeObjectURL(result.url);
    setResult(null);
    setPhase("idle");
  };

  const save = async () => {
    const t = title.trim().replace(/\s+/g, " ");
    if (!t) return setTitleErr("Give your recording a title");
    if (t.length > 100) return setTitleErr("Title can be at most 100 characters");
    const fd = new FormData();
    fd.append("title", t);
    fd.append("quality", result.quality);
    fd.append("duration", Math.round(result.duration));
    fd.append("width", result.width);
    fd.append("height", result.height);
    fd.append("file", result.blob, "recording.webm");
    setProgress(0);
    try {
      if (supabase) {
        const { data: { user }, error: authErr } = await supabase.auth.getUser();
        if (authErr || !user) throw new Error("Please log in again");
        const fileName = `recording_${Date.now()}.webm`;
        const storagePath = `${user.id}/${fileName}`;
        const { error: uploadErr } = await supabase.storage
          .from("recordings")
          .upload(storagePath, result.blob, { contentType: result.blob.type || "video/webm" });
        if (uploadErr) throw uploadErr;
        setProgress(80);
        const { error: dbErr } = await supabase.from("recordings").insert({
          user_id: user.id,
          title: t,
          quality: result.quality,
          width: result.width,
          height: result.height,
          fps: 30,
          format: "webm",
          duration_seconds: Math.round(result.duration),
          size_bytes: result.blob.size,
          mime_type: result.blob.type || "video/webm",
          file_name: fileName,
          storage_path: storagePath,
          is_backed_up: true,
        });
        if (dbErr) throw dbErr;
        setProgress(100);
      } else {
        await api.post("/recordings", fd, { timeout: 0, onUploadProgress: (e) => setProgress(Math.round((e.loaded * 100) / (e.total || result.blob.size))) });
      }
      toast.success("Saved to your library");
      discard();
      onSaved();
    } catch (e) {
      toast.error(errMsg(e));
    } finally {
      setProgress(null);
    }
  };

  const downloadLocal = () => {
    const a = document.createElement("a");
    a.href = result.url;
    a.download = `${title.trim().replace(/[^\w\- ]+/g, "") || "recording"}.webm`;
    a.click();
  };

  const live = phase === "recording" || phase === "paused";

  return (
    <section className="glass relative overflow-hidden p-6 sm:p-8">
      <AnimatePresence mode="wait">
        {(phase === "idle" || phase === "countdown") && (
          <motion.div key="setup" initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -12 }}>
            <h2 className="text-xl font-extrabold">New recording</h2>
            <p className="mt-1 text-sm text-slate-400">Pick a quality, then choose the screen, window or tab to capture.</p>

            <div role="radiogroup" aria-label="Recording quality" className="mt-6 grid grid-cols-2 gap-3 sm:grid-cols-4 lg:grid-cols-7">
              {QUALITIES.map((q) => {
                const on = q.id === qualityId;
                return (
                  <button key={q.id} role="radio" aria-checked={on} onClick={() => setQualityId(q.id)} disabled={phase === "countdown"}
                    className={`relative rounded-2xl border p-3 text-left transition ${on ? "border-transparent" : "border-white/10 hover:border-white/25 hover:bg-white/5"}`}>
                    {on && <motion.span layoutId="q-active" className="absolute inset-0 rounded-2xl bg-gradient-to-br from-indigo-500 to-violet-600" transition={{ type: "spring", stiffness: 350, damping: 30 }} />}
                    <span className="relative block text-lg font-extrabold">{q.label}</span>
                    <span className={`relative block text-xs ${on ? "text-white/80" : "text-slate-500"}`}>{q.tag}</span>
                  </button>
                );
              })}
            </div>

            <motion.p key={qualityId} initial={{ opacity: 0 }} animate={{ opacity: 1 }} className="mt-4 text-sm text-slate-400">
              {quality.w}×{quality.h} at 30 fps, about {(quality.bitrate / 1_000_000).toFixed(quality.bitrate < 1_000_000 ? 2 : 1)} Mbps.
              {" "}Capture can't exceed your screen's resolution, so 4K needs a 4K display.
            </motion.p>

            <div className="mt-6 flex flex-wrap items-center gap-3">
              <Button onClick={start} disabled={phase === "countdown"}><Monitor size={18} /> Choose screen and record</Button>
              <button type="button" onClick={() => setAudio(!audio)} aria-pressed={audio}
                className={`inline-flex items-center gap-2 rounded-xl border px-4 py-3 text-sm font-semibold transition ${audio ? "border-indigo-400/50 bg-indigo-500/10 text-indigo-200" : "border-white/10 text-slate-400"}`}>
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
              {phase === "paused" ? "Paused" : "Recording"} at {quality.label}
              {actual?.w ? ` (capturing ${actual.w}×${actual.h})` : ""}
            </p>
            <div className="mt-6 flex gap-3">
              <Button variant="ghost" onClick={togglePause}>{phase === "paused" ? <><Play size={18} /> Resume</> : <><Pause size={18} /> Pause</>}</Button>
              <Button variant="danger" onClick={stop}><Square size={16} /> Stop recording</Button>
            </div>
          </motion.div>
        )}

        {phase === "review" && result && (
          <motion.div key="review" initial={{ opacity: 0, y: 16 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }} className="grid gap-6 lg:grid-cols-[1.4fr_1fr]">
            <video src={result.url} controls className="aspect-video w-full rounded-2xl bg-black" />
            <div className="flex flex-col gap-4">
              <div>
                <h2 className="text-xl font-extrabold">Review your recording</h2>
                <p className="mt-1 text-sm text-slate-400">
                  {result.quality.toUpperCase()} · {fmtDuration(result.duration)} · {fmtBytes(result.blob.size)}
                </p>
              </div>
              <div>
                <label htmlFor="title" className="mb-1.5 block text-sm font-semibold text-slate-300">Title</label>
                <input id="title" value={title} maxLength={110} onChange={(e) => { setTitle(e.target.value); setTitleErr(""); }}
                  className={`w-full rounded-xl border bg-white/5 px-4 py-3 text-sm outline-none focus:ring-2 ${titleErr ? "border-rose-400/70 focus:ring-rose-400/30" : "border-white/10 focus:border-indigo-400 focus:ring-indigo-400/30"}`} />
                {titleErr && <p role="alert" className="pt-1.5 text-xs font-medium text-rose-300">{titleErr}</p>}
              </div>
              {progress !== null && (
                <div>
                  <div className="h-2 overflow-hidden rounded-full bg-white/10">
                    <motion.div className="h-full bg-gradient-to-r from-indigo-400 to-violet-400" animate={{ width: `${progress}%` }} />
                  </div>
                  <p className="pt-1.5 text-xs text-slate-400">Saving to library… {progress}%</p>
                </div>
              )}
              <div className="mt-auto flex flex-wrap gap-3">
                <Button onClick={save} loading={progress !== null}><Save size={16} /> Save to library</Button>
                <Button variant="ghost" onClick={downloadLocal} disabled={progress !== null}><Download size={16} /> Download</Button>
                <Button variant="ghost" onClick={() => window.confirm("Discard this recording? It hasn't been saved.") && discard()} disabled={progress !== null}>
                  <Trash2 size={16} /> Discard
                </Button>
              </div>
            </div>
          </motion.div>
        )}
      </AnimatePresence>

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
