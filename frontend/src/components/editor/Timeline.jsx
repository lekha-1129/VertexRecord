import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Scissors, Trash2, ZoomIn, ZoomOut, Maximize2 } from "lucide-react";
import { MIN_SEGMENT_DURATION, formatTimestamp, getEditedDuration, getSegmentLayouts } from "../../editor/edl";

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
  zoom,
  onZoomChange,
}) {
  const scrollRef = useRef(null);
  const trackRef = useRef(null);
  const [dragState, setDragState] = useState(null); // { type: 'playhead' | 'trim-start' | 'trim-end', ... }

  const isSingle = segments.length === 1;
  const singleSeg = isSingle ? segments[0] : null;
  const layouts = useMemo(() => getSegmentLayouts(segments), [segments]);
  const editedDuration = useMemo(() => getEditedDuration(segments), [segments]);

  // In single-segment mode, timeline shows full originalDuration so trim handles stay anchored in place.
  // In multi-segment mode, timeline shows concatenated editedDuration so deleted gaps disappear.
  const displayDuration = isSingle ? Math.max(0.2, originalDuration) : Math.max(0.2, editedDuration);

  const playheadDisplayTime = isSingle
    ? (singleSeg?.sourceStart || 0) + editedTime
    : editedTime;

  // Compute ruler ticks cleanly based on duration and zoom
  const ticks = useMemo(() => {
    const approxTickCount = Math.max(4, Math.min(40, Math.round(8 * zoom)));
    const rawStep = displayDuration / approxTickCount;
    const niceSteps = [0.2, 0.5, 1, 2, 5, 10, 15, 30, 60, 120, 300];
    const step = niceSteps.find((s) => s >= rawStep) || Math.ceil(rawStep / 60) * 60;
    const list = [];
    for (let t = 0; t <= displayDuration + 0.0001; t += step) {
      list.push(Number(t.toFixed(2)));
    }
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
        const clampedSource = Math.max(
          singleSeg.sourceStart,
          Math.min(singleSeg.sourceEnd, displayT)
        );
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
        const nextStart = Number(
          Math.max(0, Math.min(singleSeg.sourceEnd - MIN_SEGMENT_DURATION, t)).toFixed(3)
        );
        const next = [{ ...singleSeg, sourceStart: nextStart }];
        onChangeSegments(next);
        onSeekEditedTime(0);
      } else if (dragState.type === "trim-end" && singleSeg) {
        const nextEnd = Number(
          Math.min(
            originalDuration,
            Math.max(singleSeg.sourceStart + MIN_SEGMENT_DURATION, t)
          ).toFixed(3)
        );
        const next = [{ ...singleSeg, sourceEnd: nextEnd }];
        onChangeSegments(next);
      }
    };

    const onUp = () => {
      if (dragState.type === "trim-start" || dragState.type === "trim-end") {
        onCommitSegments?.();
      }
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
  }, [
    dragState,
    clientXToDisplayTime,
    handleDisplaySeek,
    singleSeg,
    originalDuration,
    onChangeSegments,
    onCommitSegments,
    onSeekEditedTime,
  ]);

  const startPct = isSingle && singleSeg ? timeToPct(singleSeg.sourceStart) : 0;
  const endPct = isSingle && singleSeg ? timeToPct(singleSeg.sourceEnd) : 100;
  const playheadPct = timeToPct(playheadDisplayTime);

  return (
    <div className="flex flex-col gap-2 border-t border-white/10 bg-ink-950/95 px-3 py-3 sm:px-4">
      {/* Timeline header controls */}
      <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={onSplitAtPlayhead}
            className="inline-flex items-center gap-1.5 rounded-lg border border-white/10 bg-white/5 px-2.5 py-1.5 font-semibold text-slate-200 transition hover:border-indigo-400/50 hover:bg-indigo-500/15"
            title="Split at playhead (S)"
          >
            <Scissors size={13} /> Split
          </button>
          <button
            type="button"
            onClick={onDeleteSelected}
            disabled={segments.length <= 1 || !selectedSegmentId}
            className="inline-flex items-center gap-1.5 rounded-lg border border-white/10 bg-white/5 px-2.5 py-1.5 font-semibold text-slate-200 transition hover:border-rose-400/50 hover:bg-rose-500/15 disabled:cursor-not-allowed disabled:opacity-40"
            title={segments.length <= 1 ? "Split into 2+ segments before deleting" : "Delete selected segment"}
          >
            <Trash2 size={13} /> Delete segment
          </button>
          <span className="hidden text-slate-400 sm:inline">
            {isSingle
              ? `Trim: ${formatTimestamp(singleSeg.sourceStart)} → ${formatTimestamp(singleSeg.sourceEnd)} (${formatTimestamp(editedDuration)})`
              : `${segments.length} segments · Total ${formatTimestamp(editedDuration)}`}
          </span>
        </div>

        {/* Zoom Controls */}
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => onZoomChange(Math.max(1, Number((zoom - 0.5).toFixed(1))))}
            aria-label="Zoom out timeline"
            className="rounded-lg border border-white/10 bg-white/5 p-1.5 text-slate-300 hover:bg-white/10"
          >
            <ZoomOut size={13} />
          </button>
          <input
            type="range"
            min="1"
            max="5"
            step="0.25"
            value={zoom}
            aria-label="Timeline zoom"
            onChange={(e) => onZoomChange(Number(e.target.value))}
            className="h-1.5 w-20 accent-indigo-500 sm:w-24"
          />
          <button
            type="button"
            onClick={() => onZoomChange(Math.min(5, Number((zoom + 0.5).toFixed(1))))}
            aria-label="Zoom in timeline"
            className="rounded-lg border border-white/10 bg-white/5 p-1.5 text-slate-300 hover:bg-white/10"
          >
            <ZoomIn size={13} />
          </button>
          <button
            type="button"
            onClick={() => onZoomChange(1)}
            aria-label="Fit timeline"
            className="inline-flex items-center gap-1 rounded-lg border border-white/10 bg-white/5 px-2 py-1 text-[11px] font-semibold text-slate-300 hover:bg-white/10"
          >
            <Maximize2 size={11} /> Fit
          </button>
        </div>
      </div>

      {/* Scrollable timeline track */}
      <div
        ref={scrollRef}
        className="relative overflow-x-auto rounded-xl border border-white/10 bg-ink-900/90 pb-2 pt-1 select-none"
      >
        <div
          ref={trackRef}
          style={{ width: `${zoom * 100}%`, minWidth: "100%" }}
          className="relative px-3"
        >
          {/* Ruler */}
          <div
            onPointerDown={(e) => {
              e.preventDefault();
              handleDisplaySeek(clientXToDisplayTime(e.clientX));
              setDragState({ type: "playhead" });
            }}
            className="relative mb-1.5 h-6 cursor-pointer border-b border-white/10 text-[10px] font-mono text-slate-400"
          >
            {ticks.map((t) => {
              const left = timeToPct(t);
              return (
                <div
                  key={t}
                  style={{ left: `${left}%` }}
                  className="absolute top-0 flex -translate-x-1/2 flex-col items-center"
                >
                  <span className="h-2 w-px bg-white/25" />
                  <span className="mt-0.5 whitespace-nowrap">{formatTimestamp(t, displayDuration < 15)}</span>
                </div>
              );
            })}
          </div>

          {/* Track Body */}
          <div
            onPointerDown={(e) => {
              if (e.target.dataset.handle) return;
              handleDisplaySeek(clientXToDisplayTime(e.clientX));
              setDragState({ type: "playhead" });
            }}
            className="relative h-16 overflow-hidden rounded-xl border border-white/10 bg-black/40"
          >
            {/* Thumbnail strip */}
            {thumbnails?.length > 0 && (
              <div className="pointer-events-none absolute inset-0 flex opacity-45">
                {thumbnails.map((th, idx) => (
                  <img
                    key={idx}
                    src={th.dataUrl}
                    alt=""
                    draggable={false}
                    className="h-full flex-1 object-cover"
                  />
                ))}
              </div>
            )}

            {isSingle ? (
              <>
                {/* Dimmed trimmed-off regions */}
                {startPct > 0 && (
                  <div
                    style={{ width: `${startPct}%` }}
                    className="pointer-events-none absolute inset-y-0 left-0 bg-ink-950/80"
                  />
                )}
                {endPct < 100 && (
                  <div
                    style={{ left: `${endPct}%`, width: `${100 - endPct}%` }}
                    className="pointer-events-none absolute inset-y-0 right-0 bg-ink-950/80"
                  />
                )}

                {/* Active selection highlight */}
                <div
                  style={{ left: `${startPct}%`, width: `${Math.max(0.5, endPct - startPct)}%` }}
                  onClick={() => onSelectSegment(singleSeg.id)}
                  className="absolute inset-y-0 border-y-2 border-indigo-400 bg-indigo-500/15"
                >
                  <span className="pointer-events-none absolute left-3 top-1.5 rounded bg-ink-950/75 px-1.5 py-0.5 text-[10px] font-semibold text-indigo-200">
                    Selected · {formatTimestamp(editedDuration)}
                  </span>
                </div>

                {/* Draggable Start Trim Handle */}
                <button
                  type="button"
                  data-handle="trim-start"
                  aria-label="Trim start handle"
                  onPointerDown={(e) => {
                    e.stopPropagation();
                    setDragState({ type: "trim-start" });
                  }}
                  style={{ left: `${startPct}%` }}
                  className="group absolute inset-y-0 z-20 flex w-3.5 -translate-x-1/2 cursor-ew-resize items-center justify-center rounded-l-md bg-indigo-500 shadow-lg hover:bg-indigo-400"
                >
                  <span className="h-6 w-0.5 rounded-full bg-white" />
                </button>

                {/* Draggable End Trim Handle */}
                <button
                  type="button"
                  data-handle="trim-end"
                  aria-label="Trim end handle"
                  onPointerDown={(e) => {
                    e.stopPropagation();
                    setDragState({ type: "trim-end" });
                  }}
                  style={{ left: `${endPct}%` }}
                  className="group absolute inset-y-0 z-20 flex w-3.5 -translate-x-1/2 cursor-ew-resize items-center justify-center rounded-r-md bg-indigo-500 shadow-lg hover:bg-indigo-400"
                >
                  <span className="h-6 w-0.5 rounded-full bg-white" />
                </button>
              </>
            ) : (
              /* Multi-segment view */
              <div className="relative flex h-full w-full">
                {layouts.map((seg, i) => {
                  const widthPct = (seg.duration / editedDuration) * 100;
                  const active = seg.id === selectedSegmentId;
                  return (
                    <button
                      key={seg.id}
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        onSelectSegment(seg.id);
                      }}
                      style={{ width: `${widthPct}%` }}
                      className={`relative flex h-full flex-col justify-between border-r border-ink-950 px-2 py-1.5 text-left transition ${
                        active
                          ? "bg-indigo-500/30 ring-2 ring-inset ring-indigo-400"
                          : "bg-white/[0.06] hover:bg-white/[0.12]"
                      }`}
                    >
                      <span className="truncate text-[10px] font-bold text-white">
                        Clip {i + 1}
                      </span>
                      <span className="truncate font-mono text-[10px] text-slate-300">
                        {formatTimestamp(seg.sourceStart)}–{formatTimestamp(seg.sourceEnd)}
                      </span>
                    </button>
                  );
                })}
              </div>
            )}

            {/* Draggable Playhead */}
            <div
              data-handle="playhead"
              onPointerDown={(e) => {
                e.stopPropagation();
                setDragState({ type: "playhead" });
              }}
              style={{ left: `${playheadPct}%` }}
              className="absolute inset-y-0 z-30 -translate-x-1/2 cursor-ew-resize px-1.5"
            >
              <div className="mx-auto h-full w-0.5 bg-rose-400 shadow-[0_0_8px_rgba(251,113,133,0.9)]" />
              <div className="absolute -top-0.5 left-1/2 h-3 w-3 -translate-x-1/2 rotate-45 rounded-xs bg-rose-400" />
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
