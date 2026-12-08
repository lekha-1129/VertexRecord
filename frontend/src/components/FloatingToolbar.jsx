import { memo, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import {
  Camera,
  ExternalLink,
  GripVertical,
  Loader2,
  Pause,
  Play,
  Save,
  Square,
  Video,
  VideoOff,
} from "lucide-react";

const POS_KEY = "vc_toolbar_pos";

const FloatingToolbar = memo(function FloatingToolbar({
  phase,
  elapsed,
  fmtDuration,
  savingSnapshot,
  cameraEnabled,
  cameraVisible,
  companionConnected,
  pipSupported,
  onOpenPip,
  onTogglePause,
  onSaveTillNow,
  onScreenshot,
  onToggleCameraVisible,
  onEndRecording,
}) {
  const [expanded, setExpanded] = useState(false);
  const [confirmEnd, setConfirmEnd] = useState(false);
  const posRef = useRef((() => {
    try {
      const saved = JSON.parse(localStorage.getItem(POS_KEY) || "null");
      if (saved && typeof saved.x === "number" && typeof saved.y === "number") return saved;
    } catch {}
    return { x: Math.max(16, window.innerWidth / 2 - 190), y: 20 };
  })());

  const barRef = useRef(null);
  const collapseTimer = useRef(null);

  useEffect(() => {
    const onResize = () => {
      const x = Math.max(8, Math.min(window.innerWidth - 180, posRef.current.x));
      const y = Math.max(8, Math.min(window.innerHeight - 64, posRef.current.y));
      posRef.current = { x, y };
      if (barRef.current) {
        barRef.current.style.transform = `translate3d(${x}px, ${y}px, 0)`;
      }
    };
    window.addEventListener("resize", onResize);
    return () => window.removeEventListener("resize", onResize);
  }, []);

  const handlePointerEnter = () => {
    if (collapseTimer.current) clearTimeout(collapseTimer.current);
    setExpanded(true);
  };

  const handlePointerLeave = () => {
    collapseTimer.current = setTimeout(() => setExpanded(false), 260);
  };

  // GPU-accelerated transform drag (zero React re-renders per mousemove frame)
  const startDrag = (e) => {
    e.stopPropagation();
    const startX = e.clientX - posRef.current.x;
    const startY = e.clientY - posRef.current.y;

    const onMove = (ev) => {
      const nx = Math.max(8, Math.min(window.innerWidth - 180, ev.clientX - startX));
      const ny = Math.max(8, Math.min(window.innerHeight - 64, ev.clientY - startY));
      posRef.current = { x: nx, y: ny };
      if (barRef.current) {
        barRef.current.style.transform = `translate3d(${nx}px, ${ny}px, 0)`;
      }
    };
    const onUp = () => {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
      localStorage.setItem(POS_KEY, JSON.stringify(posRef.current));
    };
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
  };

  return createPortal(
    <>
      <div
        ref={barRef}
        style={{ transform: `translate3d(${posRef.current.x}px, ${posRef.current.y}px, 0)` }}
        onPointerEnter={handlePointerEnter}
        onPointerLeave={handlePointerLeave}
        onFocus={handlePointerEnter}
        onBlur={handlePointerLeave}
        onClick={() => !expanded && setExpanded(true)}
        className="fixed left-0 top-0 z-50 flex items-center gap-2 rounded-full border border-white/15 bg-slate-950/85 px-3 py-2 text-white shadow-xl backdrop-blur-md transition-[width,padding,background-color] duration-150 will-change-transform"
      >
        <button
          type="button"
          onPointerDown={startDrag}
          title="Drag toolbar"
          aria-label="Drag floating toolbar"
          className="cursor-grab touch-none rounded-full p-1 text-slate-400 hover:text-white active:cursor-grabbing"
        >
          <GripVertical size={15} />
        </button>

        <div className="flex items-center gap-2 pr-1">
          <span
            className={`h-2.5 w-2.5 rounded-full ${
              phase === "paused"
                ? "bg-amber-400"
                : "animate-pulse bg-rose-500 shadow-[0_0_8px_rgba(244,63,94,0.8)]"
            }`}
          />
          <span className="font-mono text-xs font-bold tabular-nums">{fmtDuration(elapsed)}</span>
          {companionConnected && (
            <span className="rounded-full bg-emerald-500/20 px-1.5 py-0.5 text-[10px] font-medium text-emerald-300">
              Desktop
            </span>
          )}
        </div>

        {expanded && (
          <div className="flex items-center gap-1.5 border-l border-white/10 pl-2">
            <button
              type="button"
              onClick={onTogglePause}
              title={phase === "paused" ? "Resume recording" : "Pause recording"}
              className="rounded-full bg-white/10 p-1.5 text-slate-200 transition hover:bg-white/20"
            >
              {phase === "paused" ? <Play size={15} /> : <Pause size={15} />}
            </button>

            <button
              type="button"
              onClick={onSaveTillNow}
              disabled={savingSnapshot}
              title="Save Till This Point"
              className="inline-flex items-center gap-1 rounded-full bg-indigo-500/25 px-2.5 py-1 text-xs font-semibold text-indigo-200 transition hover:bg-indigo-500/40 disabled:opacity-50"
            >
              {savingSnapshot ? <Loader2 size={14} className="animate-spin" /> : <Save size={14} />}
              <span className="hidden sm:inline">Save Till Now</span>
            </button>

            <button
              type="button"
              onClick={onScreenshot}
              title="Take Screenshot (PNG)"
              className="rounded-full bg-white/10 p-1.5 text-slate-200 transition hover:bg-white/20"
            >
              <Camera size={15} />
            </button>

            {cameraEnabled && (
              <button
                type="button"
                onClick={onToggleCameraVisible}
                title={cameraVisible ? "Hide camera overlay" : "Show camera overlay"}
                className={`rounded-full p-1.5 transition ${
                  cameraVisible ? "bg-indigo-500/30 text-indigo-200" : "bg-white/10 text-slate-400"
                }`}
              >
                {cameraVisible ? <Video size={15} /> : <VideoOff size={15} />}
              </button>
            )}

            {pipSupported && (
              <button
                type="button"
                onClick={onOpenPip}
                title="Pop out Always-On-Top Floating Window (across all tabs & apps)"
                className="rounded-full bg-white/10 p-1.5 text-indigo-300 transition hover:bg-white/20"
              >
                <ExternalLink size={14} />
              </button>
            )}

            <button
              type="button"
              onClick={() => setConfirmEnd(true)}
              title="End Recording"
              className="rounded-full bg-rose-500/80 p-1.5 text-white transition hover:bg-rose-500"
            >
              <Square size={14} />
            </button>
          </div>
        )}
      </div>

      {confirmEnd && (
        <div className="fixed inset-0 z-[60] grid place-items-center bg-black/70 p-4 backdrop-blur-sm">
          <div className="w-full max-w-sm rounded-2xl border border-white/10 bg-slate-900 p-5 shadow-2xl">
            <h4 className="text-base font-bold text-white">End recording?</h4>
            <p className="mt-1.5 text-xs text-slate-400">
              This will stop the current recording and take you to review and save your video.
            </p>
            <div className="mt-4 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setConfirmEnd(false)}
                className="rounded-xl border border-white/10 px-3.5 py-2 text-xs font-semibold text-slate-300 hover:bg-white/5"
              >
                Continue Recording
              </button>
              <button
                type="button"
                onClick={() => {
                  setConfirmEnd(false);
                  onEndRecording();
                }}
                className="rounded-xl bg-rose-500 px-3.5 py-2 text-xs font-semibold text-white hover:bg-rose-400"
              >
                End Recording
              </button>
            </div>
          </div>
        </div>
      )}
    </>,
    document.body
  );
});

export default FloatingToolbar;
