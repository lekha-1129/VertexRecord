import { useEffect, useRef, useState } from "react";
import { Pause, Play } from "lucide-react";
import {
  TRANSITION_DIRECTIONS,
  TRANSITION_DURATIONS,
  TRANSITION_PRESETS,
  drawTransitionComposite,
  getTransitionPreset,
} from "../../editor/transitionCatalog";

function makeDemoFrame(label, bg1, bg2, accent) {
  const c = document.createElement("canvas");
  c.width = 160;
  c.height = 90;
  const ctx = c.getContext("2d");
  const grad = ctx.createLinearGradient(0, 0, 160, 90);
  grad.addColorStop(0, bg1);
  grad.addColorStop(1, bg2);
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 160, 90);
  ctx.strokeStyle = accent;
  ctx.lineWidth = 2;
  ctx.strokeRect(8, 8, 144, 74);
  ctx.fillStyle = accent;
  ctx.font = "bold 18px Inter, system-ui, sans-serif";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText(label, 80, 45);
  return c;
}

function LiveTransitionStrip({ type, direction, duration }) {
  const canvasRef = useRef(null);
  const [livePlaying, setLivePlaying] = useState(true);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    const frameA = makeDemoFrame("CLIP A", "#1f2937", "#111827", "#93c5fd");
    const frameB = makeDemoFrame("CLIP B", "#29200d", "#171206", "#FACC15");

    if (!livePlaying) {
      drawTransitionComposite({
        ctx,
        fromSource: frameA,
        fromW: frameA.width,
        fromH: frameA.height,
        toSource: frameB,
        toW: frameB.width,
        toH: frameB.height,
        outWidth: canvas.width,
        outHeight: canvas.height,
        type,
        direction,
        progress: 0.5,
      });
      return undefined;
    }

    let rafId = 0;
    const start = performance.now();
    const durMs = Math.max(250, (Number(duration) || 0.5) * 1000);
    const holdMs = 420;
    const cycleMs = holdMs + durMs + holdMs;

    const tick = (now) => {
      const elapsed = (now - start) % cycleMs;
      let progress = 0;
      if (elapsed <= holdMs) {
        progress = 0;
      } else if (elapsed >= holdMs + durMs) {
        progress = 1;
      } else {
        progress = (elapsed - holdMs) / durMs;
      }
      drawTransitionComposite({
        ctx,
        fromSource: frameA,
        fromW: frameA.width,
        fromH: frameA.height,
        toSource: frameB,
        toW: frameB.width,
        toH: frameB.height,
        outWidth: canvas.width,
        outHeight: canvas.height,
        type,
        direction,
        progress,
      });
      rafId = requestAnimationFrame(tick);
    };

    rafId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafId);
  }, [type, direction, duration, livePlaying]);

  const preset = getTransitionPreset(type);

  return (
    <div className="flex items-center gap-3 rounded-xl border border-[#262626] bg-[#141414] p-2.5">
      <div className="relative shrink-0">
        <canvas
          ref={canvasRef}
          width={144}
          height={81}
          className="h-[58px] w-[104px] rounded-lg border border-[#262626] bg-black"
        />
        <span className="pointer-events-none absolute left-1.5 top-1 flex items-center gap-1 rounded bg-black/75 px-1 py-[1px] text-[8px] font-bold uppercase tracking-wider text-[#FACC15]">
          <span className={`h-1.5 w-1.5 rounded-full bg-[#FACC15] ${livePlaying ? "animate-pulse" : "opacity-40"}`} />
          {livePlaying ? "Live" : "Paused"}
        </span>
      </div>
      <div className="min-w-0 flex-1">
        <div className="flex items-center gap-2">
          <span className="truncate text-xs font-bold text-white">{preset.name}</span>
          <span className="shrink-0 rounded bg-[#FACC15]/15 px-1.5 py-0.5 font-mono text-[10px] font-bold text-[#FACC15]">
            {duration}s
          </span>
        </div>
        <p className="mt-0.5 text-[10px] text-[#9ca3af]">
          Clip A → <span className="text-[#FACC15]">{preset.name}</span> → Clip B
        </p>
        <p className="mt-0.5 truncate text-[11px] text-[#737373]">{preset.description}</p>
      </div>
      <button
        type="button"
        onClick={() => setLivePlaying((p) => !p)}
        aria-label={livePlaying ? "Pause live transition preview" : "Play live transition preview"}
        title={livePlaying ? "Pause live preview" : "Play live preview"}
        className="grid h-8 w-8 shrink-0 place-items-center rounded-lg border border-[#262626] bg-[#1C1C1C] text-[#d1d5db] transition hover:border-[#FACC15]/60 hover:text-[#FACC15]"
      >
        {livePlaying ? <Pause size={13} /> : <Play size={13} className="translate-x-0.5" />}
      </button>
    </div>
  );
}

function TransitionDiagram({ id, active }) {
  const animClass = active ? "tr-anim-on" : "group-hover:tr-anim-on";
  const accent = "#FACC15";
  const frameAStroke = "#4b5563";
  const frameBStroke = active ? "#FACC15" : "#d4d4d8";
  const frameAFill = "#172030";
  const frameBFill = active ? "#29210b" : "#221e14";

  switch (id) {
    case "none":
      return (
        <svg viewBox="0 0 120 120" className="h-full w-full p-2">
          <rect x="8" y="18" width="49" height="84" rx="7" fill={frameAFill} stroke={frameAStroke} strokeWidth="2" />
          <rect x="63" y="18" width="49" height="84" rx="7" fill={frameBFill} stroke={frameBStroke} strokeWidth="2" />
          <line x1="60" y1="12" x2="60" y2="108" stroke={accent} strokeWidth="3" strokeLinecap="round" />
          <line x1="48" y1="74" x2="72" y2="46" stroke={accent} strokeWidth="2.5" strokeLinecap="round" />
          <text x="20" y="34" fill="#93c5fd" fontSize="10" fontWeight="700">A</text>
          <text x="95" y="34" fill={accent} fontSize="10" fontWeight="700">B</text>
        </svg>
      );
    case "dissolve":
      return (
        <svg viewBox="0 0 120 120" className={`h-full w-full p-2 ${animClass}`}>
          <g className="tr-dissolve-a">
            <rect x="10" y="20" width="66" height="66" rx="8" fill={frameAFill} stroke="#60a5fa" strokeOpacity="0.6" strokeWidth="2" />
            <text x="22" y="37" fill="#93c5fd" fontSize="10" fontWeight="700">A</text>
          </g>
          <g className="tr-dissolve-b">
            <rect x="44" y="34" width="66" height="66" rx="8" fill={frameBFill} fillOpacity="0.88" stroke={frameBStroke} strokeWidth="2.2" />
            <text x="92" y="88" fill={accent} fontSize="10" fontWeight="700">B</text>
          </g>
          <rect x="44" y="34" width="32" height="52" rx="4" fill={accent} fillOpacity="0.16" stroke={accent} strokeDasharray="3 3" strokeWidth="1.2" />
        </svg>
      );
    case "slide":
      return (
        <svg viewBox="0 0 120 120" className={`h-full w-full p-2 ${animClass}`}>
          <rect x="10" y="20" width="76" height="80" rx="8" fill={frameAFill} stroke={frameAStroke} strokeWidth="2" />
          <text x="22" y="37" fill="#93c5fd" fontSize="10" fontWeight="700">A</text>
          <g className="tr-slide-b">
            <rect x="38" y="20" width="72" height="80" rx="8" fill={frameBFill} stroke={frameBStroke} strokeWidth="2.2" />
            <text x="94" y="37" fill={accent} fontSize="10" fontWeight="700">B</text>
            <path d="M84 62 H54 M63 53 L54 62 L63 71" fill="none" stroke={accent} strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" />
          </g>
        </svg>
      );
    case "circle-wipe":
      return (
        <svg viewBox="0 0 120 120" className={`h-full w-full p-2 ${animClass}`}>
          <rect x="10" y="18" width="100" height="84" rx="9" fill={frameAFill} stroke={frameAStroke} strokeWidth="2" />
          <text x="20" y="34" fill="#93c5fd" fontSize="10" fontWeight="700">A</text>
          <g className="tr-circle">
            <circle cx="60" cy="60" r="27" fill={frameBFill} stroke={accent} strokeWidth="2.6" />
            <circle cx="60" cy="60" r="33" fill="none" stroke={accent} strokeOpacity="0.35" strokeDasharray="4 4" strokeWidth="1.6" />
            <text x="56" y="64" fill={accent} fontSize="12" fontWeight="800">B</text>
          </g>
        </svg>
      );
    case "colour-wipe":
      return (
        <svg viewBox="0 0 120 120" className={`h-full w-full p-2 ${animClass}`}>
          <rect x="10" y="18" width="100" height="84" rx="9" fill={frameAFill} stroke={frameAStroke} strokeWidth="2" />
          <rect x="58" y="18" width="52" height="84" rx="8" fill={frameBFill} stroke={frameBStroke} strokeWidth="2" />
          <text x="20" y="34" fill="#93c5fd" fontSize="10" fontWeight="700">A</text>
          <text x="94" y="34" fill={accent} fontSize="10" fontWeight="700">B</text>
          <g className="tr-wipe-bar">
            <rect x="52" y="13" width="14" height="94" rx="4" fill={accent} />
            <path d="M44 60 H30 M36 54 L30 60 L36 66" fill="none" stroke="#fff" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" />
          </g>
        </svg>
      );
    case "line-wipe":
      return (
        <svg viewBox="0 0 120 120" className={`h-full w-full p-2 ${animClass}`}>
          <rect x="10" y="18" width="100" height="84" rx="9" fill={frameAFill} stroke={frameAStroke} strokeWidth="2" />
          <rect x="60" y="18" width="50" height="84" rx="8" fill={frameBFill} stroke={frameBStroke} strokeWidth="2" />
          <text x="20" y="34" fill="#93c5fd" fontSize="10" fontWeight="700">A</text>
          <text x="94" y="34" fill={accent} fontSize="10" fontWeight="700">B</text>
          <g className="tr-wipe-bar">
            <line x1="60" y1="12" x2="60" y2="108" stroke={accent} strokeWidth="3.5" strokeLinecap="round" />
            <path d="M84 60 H66 M73 53 L66 60 L73 67" fill="none" stroke={accent} strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" />
          </g>
        </svg>
      );
    case "match-move":
      return (
        <svg viewBox="0 0 120 120" className={`h-full w-full p-2 ${animClass}`}>
          <rect x="10" y="20" width="56" height="56" rx="8" fill={frameAFill} stroke="#60a5fa" strokeOpacity="0.6" strokeWidth="2" />
          <rect x="26" y="36" width="20" height="20" rx="4" fill="#3b82f6" fillOpacity="0.35" stroke="#93c5fd" strokeWidth="1.5" />
          <path d="M46 46 Q62 32 76 58" fill="none" stroke={accent} strokeDasharray="4 3" strokeWidth="2" />
          <g className="tr-match">
            <rect x="52" y="42" width="58" height="58" rx="8" fill={frameBFill} stroke={frameBStroke} strokeWidth="2.2" />
            <rect x="68" y="58" width="22" height="22" rx="4" fill={accent} fillOpacity="0.25" stroke={accent} strokeWidth="1.8" />
          </g>
          <path d="M64 14 L67 22 L75 25 L67 28 L64 36 L61 28 L53 25 L61 22 Z" fill={accent} className="tr-sparkle" />
        </svg>
      );
    case "flow":
      return (
        <svg viewBox="0 0 120 120" className={`h-full w-full p-2 ${animClass}`}>
          <rect x="10" y="20" width="46" height="80" rx="7" fill={frameAFill} stroke={frameAStroke} strokeWidth="1.8" />
          <rect x="64" y="20" width="46" height="80" rx="7" fill={frameBFill} stroke={frameBStroke} strokeWidth="2" />
          <g className="tr-flow-lines" stroke={accent} strokeWidth="3" strokeLinecap="round">
            <line x1="22" y1="42" x2="72" y2="42" />
            <line x1="30" y1="60" x2="96" y2="60" />
            <line x1="20" y1="78" x2="78" y2="78" />
          </g>
          <path d="M88 51 L98 60 L88 69" fill="none" stroke={accent} strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      );
    case "stack":
      return (
        <svg viewBox="0 0 120 120" className={`h-full w-full p-2 ${animClass}`}>
          <rect x="20" y="14" width="80" height="44" rx="7" fill={frameAFill} stroke={frameAStroke} strokeWidth="1.8" />
          <rect x="15" y="34" width="90" height="46" rx="7" fill="#1f242e" stroke="#737373" strokeWidth="1.8" />
          <g className="tr-stack">
            <rect x="10" y="54" width="100" height="50" rx="8" fill={frameBFill} stroke={frameBStroke} strokeWidth="2.4" />
            <path d="M60 71 V89 M53 77 L60 70 L67 77" fill="none" stroke={accent} strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" />
            <text x="22" y="75" fill={accent} fontSize="10" fontWeight="700">B</text>
          </g>
        </svg>
      );
    case "chop":
      return (
        <svg viewBox="0 0 120 120" className={`h-full w-full p-2 ${animClass}`}>
          <polygon points="10,20 74,20 44,100 10,100" fill={frameAFill} stroke={frameAStroke} strokeWidth="2" />
          <g className="tr-chop">
            <polygon points="78,20 110,20 110,100 48,100" fill={frameBFill} stroke={frameBStroke} strokeWidth="2.2" />
            <text x="90" y="40" fill={accent} fontSize="10" fontWeight="700">B</text>
          </g>
          <line x1="76" y1="14" x2="46" y2="106" stroke={accent} strokeWidth="2.6" strokeLinecap="round" />
          <path d="M38 15 C58 8, 76 12, 90 22" fill="none" stroke={accent} strokeWidth="2.3" strokeLinecap="round" />
          <path d="M84 22 L92 23 L90 15" fill="none" stroke={accent} strokeWidth="2.3" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      );
    case "dip-to-black":
      return (
        <svg viewBox="0 0 120 120" className={`h-full w-full p-2 ${animClass}`}>
          <rect x="8" y="24" width="38" height="72" rx="6" fill={frameAFill} stroke={frameAStroke} strokeWidth="1.8" />
          <rect x="74" y="24" width="38" height="72" rx="6" fill={frameBFill} stroke={frameBStroke} strokeWidth="2" />
          <text x="18" y="42" fill="#93c5fd" fontSize="10" fontWeight="700">A</text>
          <text x="93" y="42" fill={accent} fontSize="10" fontWeight="700">B</text>
          <g className="tr-dip">
            <rect x="38" y="16" width="44" height="88" rx="8" fill="#050505" stroke={accent} strokeWidth="2.4" />
            <circle cx="60" cy="60" r="9" fill="#141414" stroke={accent} strokeWidth="1.8" />
          </g>
        </svg>
      );
    case "zoom-push":
    default:
      return (
        <svg viewBox="0 0 120 120" className={`h-full w-full p-2 ${animClass}`}>
          <rect x="10" y="18" width="100" height="84" rx="9" fill={frameAFill} stroke={frameAStroke} strokeWidth="2" />
          <g className="tr-zoom">
            <rect x="30" y="32" width="60" height="56" rx="7" fill={frameBFill} stroke={frameBStroke} strokeWidth="2.4" />
            <text x="55" y="64" fill={accent} fontSize="12" fontWeight="800">B</text>
          </g>
          <path d="M18 26 L30 36 M102 26 L90 36 M18 94 L30 84 M102 94 L90 84" stroke={accent} strokeWidth="2.4" strokeLinecap="round" />
        </svg>
      );
  }
}

export default function TransitionPickerGrid({
  value = "none",
  duration = 0.5,
  direction = "left",
  applyTo = "entry",
  showApplyTo = false,
  onChangeType,
  onChangeDuration,
  onChangeDirection,
  onChangeApplyTo,
}) {
  const [hoveredId, setHoveredId] = useState(null);
  const previewType = hoveredId || value || "none";
  const activePreset = getTransitionPreset(value);
  const cycleSeconds = Math.max(0.85, Math.min(1.55, 0.72 + (Number(duration) || 0.5) * 0.7)).toFixed(2);

  return (
    <div className="space-y-3" style={{ "--tr-cycle": `${cycleSeconds}s` }}>
      <style>{`
        @keyframes trSlide { 0%,100% { transform: translateX(0); } 50% { transform: translateX(-16px); } }
        @keyframes trDissolveA { 0%,100% { opacity: 1; } 50% { opacity: 0.35; } }
        @keyframes trDissolveB { 0%,100% { opacity: 0.5; } 50% { opacity: 1; } }
        @keyframes trCircle { 0%,100% { transform: scale(0.72); } 50% { transform: scale(1.22); } }
        @keyframes trWipeBar { 0%,100% { transform: translateX(12px); } 50% { transform: translateX(-14px); } }
        @keyframes trMatch { 0%,100% { transform: translate(0, 0) scale(1); } 50% { transform: translate(-10px, -6px) scale(1.06); } }
        @keyframes trSparkle { 0%,100% { opacity: 0.55; transform: scale(0.85); } 50% { opacity: 1; transform: scale(1.18); } }
        @keyframes trFlow { 0%,100% { transform: translateX(-6px); opacity: 0.65; } 50% { transform: translateX(8px); opacity: 1; } }
        @keyframes trStack { 0%,100% { transform: translateY(0); } 50% { transform: translateY(-14px); } }
        @keyframes trChop { 0%,100% { transform: translate(0, 0); } 50% { transform: translate(7px, -6px); } }
        @keyframes trDip { 0%,100% { opacity: 0.62; transform: scale(0.96); } 50% { opacity: 1; transform: scale(1.02); } }
        @keyframes trZoom { 0%,100% { transform: scale(0.84); } 50% { transform: scale(1.14); } }

        .tr-anim-on .tr-slide-b, .group:hover .tr-slide-b { animation: trSlide var(--tr-cycle, 1.1s) ease-in-out infinite; }
        .tr-anim-on .tr-dissolve-a, .group:hover .tr-dissolve-a { animation: trDissolveA var(--tr-cycle, 1.2s) ease-in-out infinite; }
        .tr-anim-on .tr-dissolve-b, .group:hover .tr-dissolve-b { animation: trDissolveB var(--tr-cycle, 1.2s) ease-in-out infinite; }
        .tr-anim-on .tr-circle, .group:hover .tr-circle { transform-origin: 60px 60px; animation: trCircle var(--tr-cycle, 1.2s) ease-in-out infinite; }
        .tr-anim-on .tr-wipe-bar, .group:hover .tr-wipe-bar { animation: trWipeBar var(--tr-cycle, 1.1s) ease-in-out infinite; }
        .tr-anim-on .tr-match, .group:hover .tr-match { transform-origin: 81px 71px; animation: trMatch var(--tr-cycle, 1.2s) ease-in-out infinite; }
        .tr-anim-on .tr-sparkle, .group:hover .tr-sparkle { transform-origin: 64px 25px; animation: trSparkle var(--tr-cycle, 1.2s) ease-in-out infinite; }
        .tr-anim-on .tr-flow-lines, .group:hover .tr-flow-lines { animation: trFlow var(--tr-cycle, 1.1s) ease-in-out infinite; }
        .tr-anim-on .tr-stack, .group:hover .tr-stack { animation: trStack var(--tr-cycle, 1.1s) ease-in-out infinite; }
        .tr-anim-on .tr-chop, .group:hover .tr-chop { animation: trChop var(--tr-cycle, 1.1s) ease-in-out infinite; }
        .tr-anim-on .tr-dip, .group:hover .tr-dip { transform-origin: 60px 60px; animation: trDip var(--tr-cycle, 1.2s) ease-in-out infinite; }
        .tr-anim-on .tr-zoom, .group:hover .tr-zoom { transform-origin: 60px 60px; animation: trZoom var(--tr-cycle, 1.1s) ease-in-out infinite; }
      `}</style>

      {/* Live Canvas Preview Strip with Play/Pause toggle */}
      <LiveTransitionStrip type={previewType} direction={direction} duration={duration} />

      {/* 3-Column Square Transition Preview Grid */}
      <div className="grid grid-cols-3 gap-2.5">
        {TRANSITION_PRESETS.map((preset) => {
          const isSelected = value === preset.id;
          return (
            <button
              key={preset.id}
              type="button"
              onMouseEnter={() => setHoveredId(preset.id)}
              onMouseLeave={() => setHoveredId((cur) => (cur === preset.id ? null : cur))}
              onClick={() => onChangeType?.(preset.id)}
              aria-pressed={isSelected}
              className="group flex flex-col items-center gap-1.5 text-center focus:outline-none"
            >
              <div
                className={`relative aspect-square w-full overflow-hidden rounded-xl border transition-all duration-150 ${
                  isSelected
                    ? "border-[#FACC15] bg-[#1C1C1C] ring-1 ring-[#FACC15]/50 shadow-[0_0_16px_rgba(250,204,21,0.16)]"
                    : "border-[#262626] bg-[#1C1C1C] hover:border-[#FACC15]/55 hover:bg-[#222222]"
                }`}
              >
                <TransitionDiagram id={preset.id} active={isSelected} />
                {isSelected && (
                  <span className="absolute right-1.5 top-1.5 h-2 w-2 rounded-full bg-[#FACC15] shadow-[0_0_6px_rgba(250,204,21,0.9)]" />
                )}
              </div>
              <span
                className={`text-[11px] font-semibold leading-tight ${
                  isSelected ? "text-[#FACC15]" : "text-[#d1d5db] group-hover:text-white"
                }`}
              >
                {preset.name}
              </span>
            </button>
          );
        })}
      </div>

      {/* Controls: Duration, Direction, Apply To */}
      <div className="space-y-2.5 rounded-xl border border-[#262626] bg-[#181818] p-3 text-xs">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="text-[11px] font-bold uppercase tracking-wider text-[#9ca3af]">Duration</span>
          <div className="flex items-center gap-1.5">
            {TRANSITION_DURATIONS.map((d) => {
              const active = Math.abs(Number(duration) - d) < 0.01;
              return (
                <button
                  key={d}
                  type="button"
                  onClick={() => onChangeDuration?.(d)}
                  aria-pressed={active}
                  className={`rounded-lg border px-2 py-1 font-mono text-[11px] font-bold transition ${
                    active
                      ? "border-[#FACC15] bg-[#FACC15] text-[#080808]"
                      : "border-[#262626] bg-[#141414] text-[#d1d5db] hover:border-[#FACC15]/40 hover:text-white"
                  }`}
                >
                  {d}s
                </button>
              );
            })}
          </div>
        </div>

        {activePreset.supportsDirection && (
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-[11px] font-bold uppercase tracking-wider text-[#9ca3af]">Direction</span>
            <div className="flex items-center gap-1.5">
              {TRANSITION_DIRECTIONS.map((dir) => {
                const active = direction === dir.id;
                return (
                  <button
                    key={dir.id}
                    type="button"
                    onClick={() => onChangeDirection?.(dir.id)}
                    aria-pressed={active}
                    className={`rounded-lg border px-2 py-1 text-[11px] font-semibold transition ${
                      active
                        ? "border-[#FACC15] bg-[#FACC15] text-[#080808]"
                        : "border-[#262626] bg-[#141414] text-[#d1d5db] hover:border-[#FACC15]/40 hover:text-white"
                    }`}
                  >
                    {dir.label}
                  </button>
                );
              })}
            </div>
          </div>
        )}

        {showApplyTo && (
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-[11px] font-bold uppercase tracking-wider text-[#9ca3af]">Apply To</span>
            <div className="flex items-center gap-1.5">
              {[
                { id: "entry", label: "Entry Cut" },
                { id: "exit", label: "Exit Cut" },
                { id: "both", label: "Both Cuts" },
              ].map((opt) => {
                const active = applyTo === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => onChangeApplyTo?.(opt.id)}
                    aria-pressed={active}
                    className={`rounded-lg border px-2 py-1 text-[11px] font-semibold transition ${
                      active
                        ? "border-[#FACC15] bg-[#FACC15] text-[#080808]"
                        : "border-[#262626] bg-[#141414] text-[#d1d5db] hover:border-[#FACC15]/40 hover:text-white"
                    }`}
                  >
                    {opt.label}
                  </button>
                );
              })}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
