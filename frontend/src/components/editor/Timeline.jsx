import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  Film,
  Maximize2,
  Scissors,
  Sparkles,
  Trash2,
  Type,
  Volume2,
  VolumeX,
  ZoomIn,
  ZoomOut,
} from "lucide-react";
import { MIN_SEGMENT_DURATION, formatTimestamp, getEditedDuration, getSegmentLayouts } from "../../editor/edl";

const TRACK_ROW_CLASS = "relative h-10 overflow-hidden border-t border-[#292929] bg-[#111]";

export default function Timeline({
  originalDuration,
  segments,
  selectedSegmentId,
  onSelectSegment,
  editedTime,
  onSeekEditedTime,
  onChangeSegments,
  onCommitSegments,
  onSplitAtPlayhead,
  onDeleteSelected,
  thumbnails,
  audio = { muted: false },
  textOverlays = [],
  blurRegions = [],
  hasAudio = true,
  zoom,
  onZoomChange,
}) {
  const scrollRef = useRef(null);
  const trackRef = useRef(null);
  const [dragState, setDragState] = useState(null);

  const isSingle = segments.length === 1;
  const singleSeg = isSingle ? segments[0] : null;
  const layouts = useMemo(() => getSegmentLayouts(segments), [segments]);
  const editedDuration = useMemo(() => getEditedDuration(segments), [segments]);
  const displayDuration = isSingle ? Math.max(0.2, originalDuration) : Math.max(0.2, editedDuration);
  const playheadDisplayTime = isSingle ? (singleSeg?.sourceStart || 0) + editedTime : editedTime;

  const ticks = useMemo(() => {
    const approxTickCount = Math.max(4, Math.min(40, Math.round(8 * zoom)));
    const rawStep = displayDuration / approxTickCount;
    const niceSteps = [0.2, 0.5, 1, 2, 5, 10, 15, 30, 60, 120, 300];
    const step = niceSteps.find((s) => s >= rawStep) || Math.ceil(rawStep / 60) * 60;
    const list = [];
    for (let t = 0; t <= displayDuration + 0.0001; t += step) list.push(Number(t.toFixed(2)));
    return list;
  }, [displayDuration, zoom]);

  const timeToPct = useCallback(
    (t) => Math.max(0, Math.min(100, (t / displayDuration) * 100)),
    [displayDuration]
  );

  const clientXToDisplayTime = useCallback(
    (clientX) => {
      const el = trackRef.current;
      if (!el) return 0;
      const rect = el.getBoundingClientRect();
      const ratio = Math.max(0, Math.min(1, (clientX - rect.left) / Math.max(1, rect.width)));
      return ratio * displayDuration;
    },
    [displayDuration]
  );

  const handleDisplaySeek = useCallback(
    (displayT) => {
      if (isSingle && singleSeg) {
        const clampedSource = Math.max(singleSeg.sourceStart, Math.min(singleSeg.sourceEnd, displayT));
        onSeekEditedTime(clampedSource - singleSeg.sourceStart);
      } else {
        onSeekEditedTime(Math.max(0, Math.min(editedDuration, displayT)));
      }
    },
    [isSingle, singleSeg, editedDuration, onSeekEditedTime]
  );

  useEffect(() => {
    if (!dragState) return;
    const onMove = (e) => {
      const t = clientXToDisplayTime(e.clientX);
      if (dragState.type === "playhead") {
        handleDisplaySeek(t);
      } else if (dragState.type === "trim-start" && singleSeg) {
        const nextStart = Number(Math.max(0, Math.min(singleSeg.sourceEnd - MIN_SEGMENT_DURATION, t)).toFixed(3));
        onChangeSegments([{ ...singleSeg, sourceStart: nextStart }]);
        onSeekEditedTime(0);
      } else if (dragState.type === "trim-end" && singleSeg) {
        const nextEnd = Number(Math.min(originalDuration, Math.max(singleSeg.sourceStart + MIN_SEGMENT_DURATION, t)).toFixed(3));
        onChangeSegments([{ ...singleSeg, sourceEnd: nextEnd }]);
      }
    };
    const onUp = () => {
      if (dragState.type === "trim-start" || dragState.type === "trim-end") onCommitSegments?.();
      setDragState(null);
    };
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
    window.addEventListener("pointercancel", onUp);
    return () => {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
      window.removeEventListener("pointercancel", onUp);
    };
  }, [dragState, clientXToDisplayTime, handleDisplaySeek, singleSeg, originalDuration, onChangeSegments, onCommitSegments, onSeekEditedTime]);

  const startPct = isSingle && singleSeg ? timeToPct(singleSeg.sourceStart) : 0;
  const endPct = isSingle && singleSeg ? timeToPct(singleSeg.sourceEnd) : 100;
  const playheadPct = timeToPct(playheadDisplayTime);
  const overlayDisplayTime = (time) => (isSingle ? (singleSeg?.sourceStart || 0) + time : time);
  const startLaneDrag = (event) => {
    if (event.target.dataset.handle) return;
    handleDisplaySeek(clientXToDisplayTime(event.clientX));
    setDragState({ type: "playhead" });
  };

  return (
    <div className="flex flex-col gap-2 bg-[#151515] px-3 py-3 select-none">
      <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
        <div className="flex items-center gap-2">
          <button type="button" onClick={onSplitAtPlayhead}
            className="inline-flex items-center gap-1.5 rounded-lg border border-[#343434] bg-[#202020] px-2.5 py-1.5 font-semibold text-[#A1A1AA] transition hover:border-[#F5D66E]/50 hover:text-[#F5D66E]"
            title="Split at playhead (S)">
            <Scissors size={13} /> Split
          </button>
          <button type="button" onClick={onDeleteSelected} disabled={segments.length <= 1 || !selectedSegmentId}
            className="inline-flex items-center gap-1.5 rounded-lg border border-[#343434] bg-[#202020] px-2.5 py-1.5 font-semibold text-[#A1A1AA] transition hover:border-red-400/40 hover:text-red-300 disabled:cursor-not-allowed disabled:opacity-30"
            title={segments.length <= 1 ? "Split into 2+ segments before deleting" : "Delete selected segment"}>
            <Trash2 size={13} /> Delete
          </button>
          <span className="hidden text-[11px] text-[#777] md:inline">
            {isSingle
              ? `${formatTimestamp(singleSeg.sourceStart)} → ${formatTimestamp(singleSeg.sourceEnd)}`
              : `${segments.length} clips · ${formatTimestamp(editedDuration)}`}
          </span>
        </div>
        <div className="flex items-center gap-1.5">
          <button type="button" onClick={() => onZoomChange(Math.max(1, Number((zoom - 0.5).toFixed(1))))} aria-label="Zoom out timeline"
            className="rounded-lg border border-[#343434] bg-[#202020] p-1.5 text-[#A1A1AA] hover:bg-[#292929] hover:text-white">
            <ZoomOut size={13} />
          </button>
          <input type="range" min="1" max="5" step="0.25" value={zoom} aria-label="Timeline zoom"
            onChange={(e) => onZoomChange(Number(e.target.value))} className="h-1 w-20 accent-[#F5D66E] sm:w-24" />
          <button type="button" onClick={() => onZoomChange(Math.min(5, Number((zoom + 0.5).toFixed(1))))} aria-label="Zoom in timeline"
            className="rounded-lg border border-[#343434] bg-[#202020] p-1.5 text-[#A1A1AA] hover:bg-[#292929] hover:text-white">
            <ZoomIn size={13} />
          </button>
          <button type="button" onClick={() => onZoomChange(1)} aria-label="Fit timeline"
            className="inline-flex items-center gap-1 rounded-lg border border-[#343434] bg-[#202020] px-2 py-1 text-[11px] font-semibold text-[#A1A1AA] hover:bg-[#292929] hover:text-white">
            <Maximize2 size={11} /> Fit
          </button>
        </div>
      </div>

      <div className="flex overflow-hidden rounded-xl border border-[#343434] bg-[#111]">
        {/* Fixed track labels */}
        <div className="z-20 w-[76px] shrink-0 border-r border-[#343434] bg-[#171717] text-[10px] font-semibold text-[#888] sm:w-24">
          <div className="h-7 border-b border-[#343434]" />
          <div className="flex h-16 items-center gap-1.5 px-2 text-[#A1A1AA]"><Film size={13} className="text-emerald-400" /> Video</div>
          <div className="flex h-10 items-center gap-1.5 border-t border-[#292929] px-2">
            {audio?.muted || !hasAudio ? <VolumeX size={13} className="text-[#666]" /> : <Volume2 size={13} className="text-sky-400" />} Audio
          </div>
          <div className="flex h-10 items-center gap-1.5 border-t border-[#292929] px-2"><Type size={13} className="text-[#F5D66E]" /> Text</div>
          <div className="flex h-10 items-center gap-1.5 border-t border-[#292929] px-2"><Sparkles size={13} className="text-lime-400" /> Effects</div>
        </div>

        <div ref={scrollRef} className="min-w-0 flex-1 overflow-x-auto">
          <div ref={trackRef} style={{ width: `${zoom * 100}%`, minWidth: "100%" }} className="relative">
            {/* Time ruler */}
            <div onPointerDown={(e) => { e.preventDefault(); handleDisplaySeek(clientXToDisplayTime(e.clientX)); setDragState({ type: "playhead" }); }}
              className="relative h-7 cursor-pointer border-b border-[#343434] bg-[#171717] text-[10px] font-mono text-[#777]">
              {ticks.map((t, idx) => {
                const left = timeToPct(t);
                const isFirst = idx === 0 || left === 0;
                return (
                  <div key={t} style={{ left: `${left}%` }}
                    className={`absolute top-0 flex flex-col ${isFirst ? "translate-x-0 items-start pl-1" : "-translate-x-1/2 items-center"}`}>
                    <span className="h-2 w-px bg-[#454545]" />
                    <span className="mt-0.5 whitespace-nowrap">{formatTimestamp(t, displayDuration < 15)}</span>
                  </div>
                );
              })}
            </div>

            {/* Video track */}
            <div onPointerDown={startLaneDrag} className="relative h-16 overflow-hidden bg-[#0d130f]">
              {thumbnails?.length > 0 && (
                <div className="pointer-events-none absolute inset-0 flex opacity-35">
                  {thumbnails.map((th, idx) => <img key={idx} src={th.dataUrl} alt="" draggable={false} className="h-full flex-1 object-cover" />)}
                </div>
              )}
              {isSingle ? (
                <>
                  {startPct > 0 && <div style={{ width: `${startPct}%` }} className="pointer-events-none absolute inset-y-0 left-0 bg-[#080808]/85" />}
                  {endPct < 100 && <div style={{ left: `${endPct}%`, width: `${100 - endPct}%` }} className="pointer-events-none absolute inset-y-0 right-0 bg-[#080808]/85" />}
                  <div style={{ left: `${startPct}%`, width: `${Math.max(0.5, endPct - startPct)}%` }} onClick={() => onSelectSegment(singleSeg.id)}
                    className="absolute inset-y-1 rounded border border-emerald-400/70 bg-emerald-500/20">
                    <span className="pointer-events-none absolute left-2 top-1 rounded bg-black/60 px-1.5 py-0.5 text-[10px] font-semibold text-emerald-200">
                      Video · {formatTimestamp(editedDuration)}
                    </span>
                  </div>
                  <button type="button" data-handle="trim-start" aria-label="Trim start handle"
                    onPointerDown={(e) => { e.stopPropagation(); setDragState({ type: "trim-start" }); }} style={{ left: `${startPct}%` }}
                    className="absolute inset-y-0 z-20 flex w-3.5 -translate-x-1/2 cursor-ew-resize items-center justify-center rounded-l bg-[#F5D66E] shadow-lg hover:bg-[#ffe493]">
                    <span className="h-6 w-0.5 rounded-full bg-[#080808]" />
                  </button>
                  <button type="button" data-handle="trim-end" aria-label="Trim end handle"
                    onPointerDown={(e) => { e.stopPropagation(); setDragState({ type: "trim-end" }); }} style={{ left: `${endPct}%` }}
                    className="absolute inset-y-0 z-20 flex w-3.5 -translate-x-1/2 cursor-ew-resize items-center justify-center rounded-r bg-[#F5D66E] shadow-lg hover:bg-[#ffe493]">
                    <span className="h-6 w-0.5 rounded-full bg-[#080808]" />
                  </button>
                </>
              ) : (
                <div className="relative flex h-full w-full gap-px py-1">
                  {layouts.map((seg, i) => {
                    const active = seg.id === selectedSegmentId;
                    return (
                      <button key={seg.id} type="button" onClick={(e) => { e.stopPropagation(); onSelectSegment(seg.id); }}
                        style={{ width: `${(seg.duration / editedDuration) * 100}%` }}
                        className={`relative flex h-full flex-col justify-between rounded border px-2 py-1.5 text-left transition ${
                          active ? "border-[#F5D66E] bg-emerald-500/25 ring-1 ring-[#F5D66E]/40" : "border-emerald-700/50 bg-emerald-900/30 hover:bg-emerald-800/35"
                        }`}>
                        <span className="truncate text-[10px] font-bold text-[#F5F5F5]">Clip {i + 1}</span>
                        <span className="truncate font-mono text-[10px] text-emerald-200/70">{formatTimestamp(seg.sourceStart)}–{formatTimestamp(seg.sourceEnd)}</span>
                      </button>
                    );
                  })}
                </div>
              )}
            </div>

            {/* Original recording audio lane (global EDL audio controls remain in inspector) */}
            <div onPointerDown={startLaneDrag} className={`${TRACK_ROW_CLASS} bg-[#0d111a]`}>
              {isSingle ? (
                <div style={{ left: `${startPct}%`, width: `${Math.max(0.5, endPct - startPct)}%` }}
                  className={`absolute inset-y-1 rounded border ${audio?.muted || !hasAudio ? "border-[#343434] bg-[#292929]" : "border-sky-500/50 bg-sky-500/20"}`}>
                  <span className="absolute left-2 top-1/2 -translate-y-1/2 truncate text-[10px] font-semibold text-sky-200">
                    {!hasAudio ? "No audio track" : audio?.muted ? "Original audio · muted" : "Original audio"}
                  </span>
                </div>
              ) : (
                <div className="flex h-full gap-px py-1">
                  {layouts.map((seg) => (
                    <div key={seg.id} style={{ width: `${(seg.duration / editedDuration) * 100}%` }}
                      className={`rounded border ${audio?.muted || !hasAudio ? "border-[#343434] bg-[#292929]" : "border-sky-700/50 bg-sky-900/40"}`} />
                  ))}
                </div>
              )}
            </div>

            {/* Text overlays */}
            <div onPointerDown={startLaneDrag} className={TRACK_ROW_CLASS}>
              {textOverlays.length === 0 && <span className="pointer-events-none absolute left-2 top-1/2 -translate-y-1/2 text-[10px] text-[#555]">No text overlays</span>}
              {textOverlays.map((text, index) => {
                const left = timeToPct(overlayDisplayTime(text.startTime));
                const right = timeToPct(overlayDisplayTime(text.endTime));
                return (
                  <button key={text.id} type="button" onClick={(e) => { e.stopPropagation(); onSeekEditedTime(text.startTime); }}
                    style={{ left: `${left}%`, width: `${Math.max(1, right - left)}%` }}
                    className="absolute inset-y-1 truncate rounded border border-[#F5D66E]/60 bg-[#F5D66E]/15 px-2 text-left text-[10px] font-semibold leading-8 text-[#F5D66E] hover:bg-[#F5D66E]/25"
                    title={`${text.text} (${formatTimestamp(text.startTime)}–${formatTimestamp(text.endTime)})`}>
                    #{index + 1} {text.text}
                  </button>
                );
              })}
            </div>

            {/* Privacy effects */}
            <div onPointerDown={startLaneDrag} className={TRACK_ROW_CLASS}>
              {blurRegions.length === 0 && <span className="pointer-events-none absolute left-2 top-1/2 -translate-y-1/2 text-[10px] text-[#555]">No privacy effects</span>}
              {blurRegions.map((region, index) => {
                const left = timeToPct(overlayDisplayTime(region.startTime));
                const right = timeToPct(overlayDisplayTime(region.endTime));
                return (
                  <button key={region.id} type="button" onClick={(e) => { e.stopPropagation(); onSeekEditedTime(region.startTime); }}
                    style={{ left: `${left}%`, width: `${Math.max(1, right - left)}%` }}
                    className="absolute inset-y-1 truncate rounded border border-lime-500/50 bg-lime-500/15 px-2 text-left text-[10px] font-semibold leading-8 text-lime-300 hover:bg-lime-500/25"
                    title={`${region.mode} (${formatTimestamp(region.startTime)}–${formatTimestamp(region.endTime)})`}>
                    {region.mode === "pixelate" ? "Pixelate" : "Blur"} #{index + 1}
                  </button>
                );
              })}
            </div>

            {/* Shared playhead across every lane */}
            <div data-handle="playhead" onPointerDown={(e) => { e.stopPropagation(); setDragState({ type: "playhead" }); }}
              style={{ left: `${playheadPct}%` }} className="absolute inset-y-0 z-30 -translate-x-1/2 cursor-ew-resize px-1.5">
              <div className="mx-auto h-full w-0.5 bg-[#F5D66E] shadow-[0_0_8px_rgba(245,214,110,0.75)]" />
              <div className="absolute left-1/2 top-0 h-3 w-3 -translate-x-1/2 rotate-45 rounded-sm bg-[#F5D66E]" />
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
