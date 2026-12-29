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
        style={{
          transform: `translate3d(${posRef.current.x}px, ${posRef.current.y}px, 0)`,
          backgroundColor: "color-mix(in srgb, var(--card-background) 94%, transparent)",
          borderColor: "var(--border-color)",
          color: "var(--primary-text)",
        }}
        onPointerEnter={handlePointerEnter}
        onPointerLeave={handlePointerLeave}
        onFocus={handlePointerEnter}
        onBlur={handlePointerLeave}
        onClick={() => !expanded && setExpanded(true)}
        className="fixed left-0 top-0 z-50 flex items-center gap-2 rounded-full border px-3 py-2 shadow-[0_12px_36px_rgba(0,0,0,0.45)] ring-1 ring-white/5 backdrop-blur-xl transition-all duration-200 will-change-transform"
      >
        <button
          type="button"
          onPointerDown={startDrag}
          title="Drag toolbar"
          aria-label="Drag floating toolbar"
          className="cursor-grab touch-none rounded-full p-1 text-[#737373] transition hover:bg-[#242424] hover:text-white active:cursor-grabbing"
        >
          <GripVertical size={15} />
        </button>

        <div className="flex items-center gap-2 pr-1">
          <span
            className={`h-2.5 w-2.5 rounded-full ${
              phase === "paused"
                ? "bg-[#F5D66E] shadow-[0_0_8px_rgba(245,214,110,0.6)]"
                : "animate-pulse bg-rose-500 shadow-[0_0_10px_rgba(244,63,94,0.85)]"
            }`}
          />
          <span className="font-mono text-xs font-bold tracking-tight tabular-nums text-[#F5F5F5]">
            {fmtDuration(elapsed)}
          </span>
          {companionConnected && (
            <span className="rounded-full border border-emerald-500/25 bg-emerald-500/15 px-1.5 py-0.5 text-[10px] font-semibold text-emerald-300">
              Desktop
            </span>
          )}
        </div>

        {expanded && (
          <div className="flex items-center gap-1.5 border-l border-[#303030] pl-2.5">
            <button
              type="button"
              onClick={onTogglePause}
              title={phase === "paused" ? "Resume recording" : "Pause recording"}
              className="rounded-full border border-[#303030] bg-[#242424] p-1.5 text-[#E5E5E5] transition hover:border-[#404040] hover:bg-[#2e2e2e] hover:text-white active:scale-95"
            >
              {phase === "paused" ? <Play size={14} /> : <Pause size={14} />}
            </button>

            <button
              type="button"
              onClick={onSaveTillNow}
              disabled={savingSnapshot}
              title="Save Till This Point"
              className="inline-flex items-center gap-1.5 rounded-full border border-[#F5D66E]/35 bg-[#F5D66E]/15 px-2.5 py-1 text-xs font-semibold text-[#F5D66E] transition hover:border-[#F5D66E]/60 hover:bg-[#F5D66E]/25 active:scale-95 disabled:opacity-50"
            >
              {savingSnapshot ? <Loader2 size={13} className="animate-spin" /> : <Save size={13} />}
              <span className="hidden sm:inline">Save Till Now</span>
            </button>

            <button
              type="button"
              onClick={onScreenshot}
              title="Take Screenshot (PNG)"
              className="rounded-full border border-[#303030] bg-[#242424] p-1.5 text-[#E5E5E5] transition hover:border-[#404040] hover:bg-[#2e2e2e] hover:text-white active:scale-95"
            >
              <Camera size={14} />
            </button>

            {cameraEnabled && (
              <button
                type="button"
                onClick={onToggleCameraVisible}
                title={cameraVisible ? "Hide camera overlay" : "Show camera overlay"}
                className={`rounded-full border p-1.5 transition active:scale-95 ${
                  cameraVisible
                    ? "border-[#F5D66E]/40 bg-[#F5D66E]/20 text-[#F5D66E] hover:bg-[#F5D66E]/30"
                    : "border-[#303030] bg-[#242424] text-[#737373] hover:text-white"
                }`}
              >
                {cameraVisible ? <Video size={14} /> : <VideoOff size={14} />}
              </button>
            )}

            {pipSupported && (
              <button
                type="button"
                onClick={onOpenPip}
                title="Pop out Always-On-Top Floating Window (across all tabs & apps)"
                className="rounded-full border border-[#303030] bg-[#242424] p-1.5 text-[#F5D66E] transition hover:border-[#F5D66E]/40 hover:bg-[#2e2e2e] active:scale-95"
              >
                <ExternalLink size={14} />
              </button>
            )}

            <button
              type="button"
              onClick={() => setConfirmEnd(true)}
              title="End Recording"
              className="rounded-full bg-rose-500 p-1.5 text-white shadow-[0_0_12px_rgba(244,63,94,0.35)] transition hover:bg-rose-400 active:scale-95"
            >
              <Square size={14} />
            </button>
          </div>
        )}
      </div>

      {confirmEnd && (
        <div className="fixed inset-0 z-[60] grid place-items-center bg-black/75 p-4 backdrop-blur-sm">
          <div className="w-full max-w-sm rounded-2xl border border-[#303030] bg-[#181818] p-5 shadow-2xl">
            <h4 className="text-base font-bold text-white">End recording?</h4>
            <p className="mt-1.5 text-xs text-[#A3A3A3]">
              This will stop the current recording and take you to review and save your video.
            </p>
            <div className="mt-4 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setConfirmEnd(false)}
                className="rounded-xl border border-[#303030] bg-[#242424] px-3.5 py-2 text-xs font-semibold text-[#D4D4D4] transition hover:bg-[#2e2e2e] hover:text-white"
              >
                Continue Recording
              </button>
              <button
                type="button"
                onClick={() => {
                  setConfirmEnd(false);
                  onEndRecording();
                }}
                className="rounded-xl bg-rose-500 px-3.5 py-2 text-xs font-semibold text-white transition hover:bg-rose-400"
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
