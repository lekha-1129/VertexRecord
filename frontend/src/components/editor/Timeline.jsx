import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  Film,
  Maximize2,
  Plus,
  RotateCcw,
  Scissors,
  Sparkles,
  Trash2,
  Type,
  Volume2,
  VolumeX,
  ZoomIn,
  ZoomOut,
} from "lucide-react";
import {
  MIN_SEGMENT_DURATION,
  formatTimestamp,
  getEditedDuration,
  getSegmentLayouts,
  getSegmentMaxDuration,
  moveSegmentToIndex,
  normalizeSegmentSpeed,
  swapSegmentsById,
} from "../../editor/edl";
import { MIN_EFFECT_DURATION, getEffectPreset } from "../../editor/effectCatalog";
import { getTransitionPreset, resolveSeamTransition } from "../../editor/transitionCatalog";

const TRACK_ROW_CLASS = "relative h-7 overflow-hidden border-t border-[#292929] bg-[#111]";

export default function Timeline({
  originalDuration,
  segments,
  selectedSegmentId,
  onSelectSegment,
  editedTime,
  onSeekEditedTime,
  onChangeSegments,
  onCommitSegments,
  onReorderSegments,
  onSplitAtPlayhead,
  onOpenInsertClip,
  onOpenTransitionModal,
  onDeleteSelected,
  onResetAll,
  canReset = false,
  thumbnails,
  audio = { muted: false },
  textOverlays = [],
  selectedTextId = null,
  onSelectText,
  onChangeTextOverlays,
  onCommitTextOverlays,
  onSelectTextTool,
  blurRegions = [],
  selectedBlurId = null,
  onSelectBlur,
  onChangeBlurRegions,
  onCommitBlurRegions,
  onSelectBlurTool,
  effectSegments = [],
  selectedEffectId = null,
  onSelectEffect,
  onChangeEffectSegments,
  onCommitEffectSegments,
  onSelectEffectsTool,
  hasAudio = true,
  audioPeaks = [],
  onSelectAudioTool,
  zoom,
  onZoomChange,
}) {
  const scrollRef = useRef(null);
  const trackRef = useRef(null);
  const [dragState, setDragState] = useState(null);

  const isSingle = segments.length === 1;
  const singleSeg = isSingle ? segments[0] : null;
  const singleSpeed = isSingle ? normalizeSegmentSpeed(singleSeg?.speed) : 1;
  const layouts = useMemo(() => getSegmentLayouts(segments), [segments]);
  const editedDuration = useMemo(() => getEditedDuration(segments), [segments]);
  const displayDuration = isSingle ? Math.max(0.2, originalDuration) : Math.max(0.2, editedDuration);
  const playheadDisplayTime = isSingle ? (singleSeg?.sourceStart || 0) + editedTime * singleSpeed : editedTime;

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
        onSeekEditedTime((clampedSource - singleSeg.sourceStart) / singleSpeed);
      } else {
        onSeekEditedTime(Math.max(0, Math.min(editedDuration, displayT)));
      }
    },
    [isSingle, singleSeg, singleSpeed, editedDuration, onSeekEditedTime]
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
        const newEditedDur = Math.max(0, (nextEnd - singleSeg.sourceStart) / singleSpeed);
        onSeekEditedTime(Math.max(0, newEditedDur - 0.02));
      } else if (dragState.type === "trim-clip-start") {
        const delta = (e.clientX - dragState.initialClientX) / dragState.pxPerSec;
        const nextStart = Number(
          Math.max(0, Math.min(dragState.initialSourceEnd - MIN_SEGMENT_DURATION, dragState.initialSourceStart + delta)).toFixed(3)
        );
        onChangeSegments(segments.map((s) => (s.id === dragState.segmentId ? { ...s, sourceStart: nextStart } : s)));
        onSeekEditedTime(dragState.initialEditedStart);
      } else if (dragState.type === "trim-clip-end") {
        const delta = (e.clientX - dragState.initialClientX) / dragState.pxPerSec;
        const targetSeg = segments.find((s) => s.id === dragState.segmentId);
        const segMaxDur = getSegmentMaxDuration(targetSeg, originalDuration);
        const nextEnd = Number(
          Math.min(segMaxDur, Math.max(dragState.initialSourceStart + MIN_SEGMENT_DURATION, dragState.initialSourceEnd + delta)).toFixed(3)
        );
        const nextSegs = segments.map((s) => (s.id === dragState.segmentId ? { ...s, sourceEnd: nextEnd } : s));
        onChangeSegments(nextSegs);
        const nextLayout = getSegmentLayouts(nextSegs).find((s) => s.id === dragState.segmentId);
        if (nextLayout) onSeekEditedTime(Math.max(nextLayout.editedStart, nextLayout.editedEnd - 0.02));
      } else if (dragState.type === "reorder-clip-pending" || dragState.type === "reorder-clip") {
        const dist = Math.hypot(e.clientX - dragState.initialClientX, e.clientY - dragState.initialClientY);
        if (dragState.type === "reorder-clip-pending" && dist < 6) return;

        const rect = trackRef.current?.getBoundingClientRect();
        const trackW = Math.max(1, rect?.width || 1);
        const pointerPx = (timeToPct(t) / 100) * trackW;

        const boundaries = [0, ...layouts.map((l) => l.editedEnd)];
        let nearestIdx = 0;
        let bestDistPx = Infinity;
        for (let b = 0; b < boundaries.length; b++) {
          const bPx = (boundaries[b] / Math.max(0.001, editedDuration)) * trackW;
          const dPx = Math.abs(pointerPx - bPx);
          if (dPx < bestDistPx) {
            bestDistPx = dPx;
            nearestIdx = b;
          }
        }

        const overIdx = layouts.findIndex(
          (l, idx) =>
            (t >= l.editedStart && t <= l.editedEnd) ||
            (idx === layouts.length - 1 && t >= l.editedStart)
        );
        const overSegPx =
          overIdx >= 0 ? (layouts[overIdx].duration / Math.max(0.001, editedDuration)) * trackW : 0;
        const edgeThresholdPx = overIdx >= 0 ? Math.min(18, Math.max(8, overSegPx * 0.26)) : 18;

        let dropMode = null;
        let targetBoundaryIndex = null;
        let targetSegmentId = null;
        let targetSwapIndex = null;

        if (bestDistPx <= edgeThresholdPx) {
          const isSelfBoundary =
            nearestIdx === dragState.fromIndex || nearestIdx === dragState.fromIndex + 1;
          if (!isSelfBoundary) {
            dropMode = "insert";
            targetBoundaryIndex = nearestIdx;
          }
        } else if (overIdx >= 0 && overIdx !== dragState.fromIndex) {
          dropMode = "swap";
          targetSegmentId = layouts[overIdx].id;
          targetSwapIndex = overIdx;
        }

        setDragState((prev) =>
          prev
            ? {
                ...prev,
                type: "reorder-clip",
                currentPct: timeToPct(t),
                dropMode,
                targetBoundaryIndex,
                targetSegmentId,
                targetSwapIndex,
              }
            : prev
        );
      } else if (dragState.type === "effect-move") {
        const delta = (e.clientX - dragState.initialClientX) / dragState.pxPerEditedSec;
        const dur = dragState.initialEnd - dragState.initialStart;
        let nextStart = Math.max(0, Math.min(editedDuration - dur, dragState.initialStart + delta));
        let snapped = null;
        if (!e.altKey) {
          for (const target of dragState.snapTargets) {
            if (Math.abs(nextStart - target) <= dragState.snapThreshold) {
              nextStart = target;
              snapped = target;
              break;
            }
            if (Math.abs(nextStart + dur - target) <= dragState.snapThreshold) {
              nextStart = Math.max(0, target - dur);
              snapped = target;
              break;
            }
          }
        }
        nextStart = Number(Math.max(0, Math.min(editedDuration - dur, nextStart)).toFixed(2));
        const nextEnd = Number((nextStart + dur).toFixed(2));
        setDragState((prev) => (prev ? { ...prev, snapTime: snapped } : prev));
        onChangeEffectSegments?.(
          effectSegments.map((fx) => (fx.id === dragState.effectId ? { ...fx, startTime: nextStart, endTime: nextEnd } : fx))
        );
      } else if (dragState.type === "effect-resize-start") {
        const delta = (e.clientX - dragState.initialClientX) / dragState.pxPerEditedSec;
        const maxStart = dragState.initialEnd - MIN_EFFECT_DURATION;
        let nextStart = Math.max(0, Math.min(maxStart, dragState.initialStart + delta));
        let snapped = null;
        if (!e.altKey) {
          for (const target of dragState.snapTargets) {
            if (target <= maxStart && Math.abs(nextStart - target) <= dragState.snapThreshold) {
              nextStart = target;
              snapped = target;
              break;
            }
          }
        }
        nextStart = Number(Math.max(0, Math.min(maxStart, nextStart)).toFixed(2));
        setDragState((prev) => (prev ? { ...prev, snapTime: snapped } : prev));
        onChangeEffectSegments?.(
          effectSegments.map((fx) => (fx.id === dragState.effectId ? { ...fx, startTime: nextStart } : fx))
        );
        onSeekEditedTime(nextStart);
      } else if (dragState.type === "effect-resize-end") {
        const delta = (e.clientX - dragState.initialClientX) / dragState.pxPerEditedSec;
        const minEnd = dragState.initialStart + MIN_EFFECT_DURATION;
        let nextEnd = Math.min(editedDuration, Math.max(minEnd, dragState.initialEnd + delta));
        let snapped = null;
        if (!e.altKey) {
          for (const target of dragState.snapTargets) {
            if (target >= minEnd && Math.abs(nextEnd - target) <= dragState.snapThreshold) {
              nextEnd = target;
              snapped = target;
              break;
            }
          }
        }
        nextEnd = Number(Math.min(editedDuration, Math.max(minEnd, nextEnd)).toFixed(2));
        setDragState((prev) => (prev ? { ...prev, snapTime: snapped } : prev));
        onChangeEffectSegments?.(
          effectSegments.map((fx) => (fx.id === dragState.effectId ? { ...fx, endTime: nextEnd } : fx))
        );
        onSeekEditedTime(Math.max(dragState.initialStart, nextEnd - 0.02));
      } else if (dragState.type === "blur-move") {
        const delta = (e.clientX - dragState.initialClientX) / dragState.pxPerEditedSec;
        const dur = dragState.initialEnd - dragState.initialStart;
        let nextStart = Math.max(0, Math.min(editedDuration - dur, dragState.initialStart + delta));
        let snapped = null;
        if (!e.altKey) {
          for (const target of dragState.snapTargets) {
            if (Math.abs(nextStart - target) <= dragState.snapThreshold) {
              nextStart = target;
              snapped = target;
              break;
            }
            if (Math.abs(nextStart + dur - target) <= dragState.snapThreshold) {
              nextStart = Math.max(0, target - dur);
              snapped = target;
              break;
            }
          }
        }
        nextStart = Number(Math.max(0, Math.min(editedDuration - dur, nextStart)).toFixed(2));
        const nextEnd = Number((nextStart + dur).toFixed(2));
        setDragState((prev) => (prev ? { ...prev, snapTime: snapped } : prev));
        onChangeBlurRegions?.(
          blurRegions.map((b) => (b.id === dragState.blurId ? { ...b, startTime: nextStart, endTime: nextEnd } : b))
        );
      } else if (dragState.type === "blur-resize-start") {
        const delta = (e.clientX - dragState.initialClientX) / dragState.pxPerEditedSec;
        const maxStart = dragState.initialEnd - 0.5;
        let nextStart = Math.max(0, Math.min(maxStart, dragState.initialStart + delta));
        let snapped = null;
        if (!e.altKey) {
          for (const target of dragState.snapTargets) {
            if (target <= maxStart && Math.abs(nextStart - target) <= dragState.snapThreshold) {
              nextStart = target;
              snapped = target;
              break;
            }
          }
        }
        nextStart = Number(Math.max(0, Math.min(maxStart, nextStart)).toFixed(2));
        setDragState((prev) => (prev ? { ...prev, snapTime: snapped } : prev));
        onChangeBlurRegions?.(
          blurRegions.map((b) => (b.id === dragState.blurId ? { ...b, startTime: nextStart } : b))
        );
        onSeekEditedTime(nextStart);
      } else if (dragState.type === "blur-resize-end") {
        const delta = (e.clientX - dragState.initialClientX) / dragState.pxPerEditedSec;
        const minEnd = dragState.initialStart + 0.5;
        let nextEnd = Math.min(editedDuration, Math.max(minEnd, dragState.initialEnd + delta));
        let snapped = null;
        if (!e.altKey) {
          for (const target of dragState.snapTargets) {
            if (target >= minEnd && Math.abs(nextEnd - target) <= dragState.snapThreshold) {
              nextEnd = target;
              snapped = target;
              break;
            }
          }
        }
        nextEnd = Number(Math.min(editedDuration, Math.max(minEnd, nextEnd)).toFixed(2));
        setDragState((prev) => (prev ? { ...prev, snapTime: snapped } : prev));
        onChangeBlurRegions?.(
          blurRegions.map((b) => (b.id === dragState.blurId ? { ...b, endTime: nextEnd } : b))
        );
        onSeekEditedTime(Math.max(dragState.initialStart, nextEnd - 0.02));
      } else if (dragState.type === "text-move") {
        const delta = (e.clientX - dragState.initialClientX) / dragState.pxPerEditedSec;
        const dur = dragState.initialEnd - dragState.initialStart;
        let nextStart = Math.max(0, Math.min(editedDuration - dur, dragState.initialStart + delta));
        let snapped = null;
        if (!e.altKey) {
          for (const target of dragState.snapTargets) {
            if (Math.abs(nextStart - target) <= dragState.snapThreshold) {
              nextStart = target;
              snapped = target;
              break;
            }
            if (Math.abs(nextStart + dur - target) <= dragState.snapThreshold) {
              nextStart = Math.max(0, target - dur);
              snapped = target;
              break;
            }
          }
        }
        nextStart = Number(Math.max(0, Math.min(editedDuration - dur, nextStart)).toFixed(2));
        const nextEnd = Number((nextStart + dur).toFixed(2));
        setDragState((prev) => (prev ? { ...prev, snapTime: snapped } : prev));
        onChangeTextOverlays?.(
          textOverlays.map((t) => (t.id === dragState.textId ? { ...t, startTime: nextStart, endTime: nextEnd } : t))
        );
      } else if (dragState.type === "text-resize-start") {
        const delta = (e.clientX - dragState.initialClientX) / dragState.pxPerEditedSec;
        const maxStart = dragState.initialEnd - 0.5;
        let nextStart = Math.max(0, Math.min(maxStart, dragState.initialStart + delta));
        let snapped = null;
        if (!e.altKey) {
          for (const target of dragState.snapTargets) {
            if (target <= maxStart && Math.abs(nextStart - target) <= dragState.snapThreshold) {
              nextStart = target;
              snapped = target;
              break;
            }
          }
        }
        nextStart = Number(Math.max(0, Math.min(maxStart, nextStart)).toFixed(2));
        setDragState((prev) => (prev ? { ...prev, snapTime: snapped } : prev));
        onChangeTextOverlays?.(
          textOverlays.map((t) => (t.id === dragState.textId ? { ...t, startTime: nextStart } : t))
        );
        onSeekEditedTime(nextStart);
      } else if (dragState.type === "text-resize-end") {
        const delta = (e.clientX - dragState.initialClientX) / dragState.pxPerEditedSec;
        const minEnd = dragState.initialStart + 0.5;
        let nextEnd = Math.min(editedDuration, Math.max(minEnd, dragState.initialEnd + delta));
        let snapped = null;
        if (!e.altKey) {
          for (const target of dragState.snapTargets) {
            if (target >= minEnd && Math.abs(nextEnd - target) <= dragState.snapThreshold) {
              nextEnd = target;
              snapped = target;
              break;
            }
          }
        }
        nextEnd = Number(Math.min(editedDuration, Math.max(minEnd, nextEnd)).toFixed(2));
        setDragState((prev) => (prev ? { ...prev, snapTime: snapped } : prev));
        onChangeTextOverlays?.(
          textOverlays.map((t) => (t.id === dragState.textId ? { ...t, endTime: nextEnd } : t))
        );
        onSeekEditedTime(Math.max(dragState.initialStart, nextEnd - 0.02));
      } else if (dragState.type === "blur-move") {
        const delta = (e.clientX - dragState.initialClientX) / dragState.pxPerEditedSec;
        const dur = dragState.initialEnd - dragState.initialStart;
        let nextStart = Math.max(0, Math.min(editedDuration - dur, dragState.initialStart + delta));
        let snapped = null;
        if (!e.altKey) {
          for (const target of dragState.snapTargets) {
            if (Math.abs(nextStart - target) <= dragState.snapThreshold) {
              nextStart = target;
              snapped = target;
              break;
            }
            if (Math.abs(nextStart + dur - target) <= dragState.snapThreshold) {
              nextStart = Math.max(0, target - dur);
              snapped = target;
              break;
            }
          }
        }
        nextStart = Number(Math.max(0, Math.min(editedDuration - dur, nextStart)).toFixed(2));
        const nextEnd = Number((nextStart + dur).toFixed(2));
        setDragState((prev) => (prev ? { ...prev, snapTime: snapped } : prev));
        onChangeBlurRegions?.(
          blurRegions.map((b) => (b.id === dragState.blurId ? { ...b, startTime: nextStart, endTime: nextEnd } : b))
        );
      } else if (dragState.type === "blur-resize-start") {
        const delta = (e.clientX - dragState.initialClientX) / dragState.pxPerEditedSec;
        const maxStart = dragState.initialEnd - 0.5;
        let nextStart = Math.max(0, Math.min(maxStart, dragState.initialStart + delta));
        let snapped = null;
        if (!e.altKey) {
          for (const target of dragState.snapTargets) {
            if (target <= maxStart && Math.abs(nextStart - target) <= dragState.snapThreshold) {
              nextStart = target;
              snapped = target;
              break;
            }
          }
        }
        nextStart = Number(Math.max(0, Math.min(maxStart, nextStart)).toFixed(2));
        setDragState((prev) => (prev ? { ...prev, snapTime: snapped } : prev));
        onChangeBlurRegions?.(
          blurRegions.map((b) => (b.id === dragState.blurId ? { ...b, startTime: nextStart } : b))
        );
        onSeekEditedTime(nextStart);
      } else if (dragState.type === "blur-resize-end") {
        const delta = (e.clientX - dragState.initialClientX) / dragState.pxPerEditedSec;
        const minEnd = dragState.initialStart + 0.5;
        let nextEnd = Math.min(editedDuration, Math.max(minEnd, dragState.initialEnd + delta));
        let snapped = null;
        if (!e.altKey) {
          for (const target of dragState.snapTargets) {
            if (target >= minEnd && Math.abs(nextEnd - target) <= dragState.snapThreshold) {
              nextEnd = target;
              snapped = target;
              break;
            }
          }
        }
        nextEnd = Number(Math.min(editedDuration, Math.max(minEnd, nextEnd)).toFixed(2));
        setDragState((prev) => (prev ? { ...prev, snapTime: snapped } : prev));
        onChangeBlurRegions?.(
          blurRegions.map((b) => (b.id === dragState.blurId ? { ...b, endTime: nextEnd } : b))
        );
        onSeekEditedTime(Math.max(dragState.initialStart, nextEnd - 0.02));
      }
    };
    const onUp = () => {
      if (
        dragState.type === "trim-start" ||
        dragState.type === "trim-end" ||
        dragState.type === "trim-clip-start" ||
        dragState.type === "trim-clip-end"
      ) {
        onCommitSegments?.();
      } else if (dragState.type === "reorder-clip-pending") {
        onSelectSegment(dragState.segmentId);
      } else if (dragState.type === "reorder-clip") {
        if (dragState.dropMode === "insert" && dragState.targetBoundaryIndex !== null) {
          const res = moveSegmentToIndex(segments, dragState.segmentId, dragState.targetBoundaryIndex);
          if (res.moved) {
            onReorderSegments?.(res.segments, dragState.segmentId, "insert");
          }
        } else if (dragState.dropMode === "swap" && dragState.targetSegmentId) {
          const res = swapSegmentsById(segments, dragState.segmentId, dragState.targetSegmentId);
          if (res.swapped) {
            onReorderSegments?.(res.segments, dragState.segmentId, "swap");
          }
        }
      } else if (
        dragState.type === "effect-move" ||
        dragState.type === "effect-resize-start" ||
        dragState.type === "effect-resize-end"
      ) {
        onCommitEffectSegments?.();
      } else if (
        dragState.type === "text-move" ||
        dragState.type === "text-resize-start" ||
        dragState.type === "text-resize-end"
      ) {
        onCommitTextOverlays?.();
      } else if (
        dragState.type === "blur-move" ||
        dragState.type === "blur-resize-start" ||
        dragState.type === "blur-resize-end"
      ) {
        onCommitBlurRegions?.();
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
  }, [dragState, clientXToDisplayTime, timeToPct, handleDisplaySeek, segments, layouts, singleSeg, singleSpeed, originalDuration, editedDuration, textOverlays, blurRegions, effectSegments, onChangeSegments, onCommitSegments, onReorderSegments, onSelectSegment, onChangeTextOverlays, onCommitTextOverlays, onChangeBlurRegions, onCommitBlurRegions, onChangeEffectSegments, onCommitEffectSegments, onSeekEditedTime]);

  const startPct = isSingle && singleSeg ? timeToPct(singleSeg.sourceStart) : 0;
  const endPct = isSingle && singleSeg ? timeToPct(singleSeg.sourceEnd) : 100;
  const playheadPct = timeToPct(playheadDisplayTime);
  const overlayDisplayTime = (time) => (isSingle ? (singleSeg?.sourceStart || 0) + time * singleSpeed : time);
  const startLaneDrag = (event) => {
    if (event.target.dataset.handle) return;
    handleDisplaySeek(clientXToDisplayTime(event.clientX));
    setDragState({ type: "playhead" });
  };
  const startClipReorder = (event, seg, index) => {
    if (isSingle || event.button !== 0) return;
    if (event.target.closest?.("[data-handle]")) return;
    event.stopPropagation();
    setDragState({
      type: "reorder-clip-pending",
      segmentId: seg.id,
      fromIndex: index,
      clipLabel: seg.sourceLabel ? `Clip ${index + 1} · ${seg.sourceLabel}` : `Clip ${index + 1}`,
      initialClientX: event.clientX,
      initialClientY: event.clientY,
      currentPct: timeToPct(seg.editedStart + seg.duration / 2),
      dropMode: null,
      targetBoundaryIndex: null,
      targetSegmentId: null,
      targetSwapIndex: null,
    });
  };
  const startClipTrim = (event, seg, edge) => {
    event.stopPropagation();
    onSelectSegment(seg.id);
    const rect = trackRef.current?.getBoundingClientRect();
    const pxPerSec = Math.max(1, (rect?.width || 1) / displayDuration);
    setDragState({
      type: edge === "start" ? "trim-clip-start" : "trim-clip-end",
      segmentId: seg.id,
      initialClientX: event.clientX,
      pxPerSec,
      initialSourceStart: seg.sourceStart,
      initialSourceEnd: seg.sourceEnd,
      initialEditedStart: seg.editedStart,
    });
  };
  const startEffectDrag = (event, fx, mode) => {
    event.stopPropagation();
    onSelectEffect?.(fx.id);
    onSelectEffectsTool?.();
    const rect = trackRef.current?.getBoundingClientRect();
    const pxPerEditedSec = Math.max(1, ((rect?.width || 1) / displayDuration) * (isSingle ? singleSpeed : 1));
    const snapTargets = [0, editedDuration, editedTime];
    for (const other of effectSegments) {
      if (other.id !== fx.id) {
        snapTargets.push(other.startTime, other.endTime);
      }
    }
    setDragState({
      type: mode,
      effectId: fx.id,
      initialClientX: event.clientX,
      pxPerEditedSec,
      initialStart: fx.startTime,
      initialEnd: fx.endTime,
      snapTargets,
      snapThreshold: Math.min(0.25, 8 / pxPerEditedSec),
      snapTime: null,
    });
  };
  const startBlurDrag = (event, region, mode) => {
    event.stopPropagation();
    onSelectBlur?.(region.id);
    onSelectBlurTool?.();
    const rect = trackRef.current?.getBoundingClientRect();
    const pxPerEditedSec = Math.max(1, ((rect?.width || 1) / displayDuration) * (isSingle ? singleSpeed : 1));
    const snapTargets = [0, editedDuration, editedTime];
    for (const l of layouts) {
      snapTargets.push(l.editedStart, l.editedEnd);
    }
    for (const other of blurRegions) {
      if (other.id !== region.id) {
        snapTargets.push(other.startTime, other.endTime);
      }
    }
    setDragState({
      type: mode,
      blurId: region.id,
      initialClientX: event.clientX,
      pxPerEditedSec,
      initialStart: region.startTime,
      initialEnd: region.endTime,
      snapTargets,
      snapThreshold: Math.min(0.25, 8 / pxPerEditedSec),
      snapTime: null,
    });
  };
  const startTextDrag = (event, text, mode) => {
    event.stopPropagation();
    onSelectText?.(text.id);
    onSelectTextTool?.();
    const rect = trackRef.current?.getBoundingClientRect();
    const pxPerEditedSec = Math.max(1, ((rect?.width || 1) / displayDuration) * (isSingle ? singleSpeed : 1));
    const snapTargets = [0, editedDuration, editedTime];
    for (const l of layouts) {
      snapTargets.push(l.editedStart, l.editedEnd);
    }
    for (const other of textOverlays) {
      if (other.id !== text.id) {
        snapTargets.push(other.startTime, other.endTime);
      }
    }
    setDragState({
      type: mode,
      textId: text.id,
      initialClientX: event.clientX,
      pxPerEditedSec,
      initialStart: text.startTime,
      initialEnd: text.endTime,
      snapTargets,
      snapThreshold: Math.min(0.25, 8 / pxPerEditedSec),
      snapTime: null,
    });
  };

  return (
    <div className="flex flex-col gap-1.5 border-t border-[#343434] bg-[#151515] px-3 py-1.5 select-none">
      <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
        <div className="flex items-center gap-1.5">
          <button type="button" onClick={onSplitAtPlayhead}
            className="inline-flex items-center gap-1.5 rounded-lg border border-[#343434] bg-[#202020] px-2.5 py-1 font-semibold text-[#A1A1AA] transition hover:border-[#F5D66E]/50 hover:text-[#F5D66E]"
            title="Split at playhead (S)">
            <Scissors size={12} /> Split
          </button>
          <button type="button" onClick={onDeleteSelected} disabled={segments.length <= 1 || !selectedSegmentId}
            className="inline-flex items-center gap-1.5 rounded-lg border border-[#343434] bg-[#202020] px-2.5 py-1 font-semibold text-[#A1A1AA] transition hover:border-red-400/40 hover:text-red-300 disabled:cursor-not-allowed disabled:opacity-30"
            title={segments.length <= 1 ? "Split into 2+ segments before deleting" : "Delete selected segment"}>
            <Trash2 size={12} /> Delete
          </button>
          <span className="hidden text-[11px] text-[#777] md:inline">
            {isSingle
              ? `In ${formatTimestamp(singleSeg.sourceStart)} → Out ${formatTimestamp(singleSeg.sourceEnd)} · Drag yellow handles to trim`
              : `${segments.length} clips · ${formatTimestamp(editedDuration)}`}
          </span>
        </div>
        <div className="flex items-center gap-1.5">
          <button type="button" onClick={() => onZoomChange(Math.max(1, Number((zoom - 0.5).toFixed(1))))} aria-label="Zoom out timeline"
            className="rounded-lg border border-[#343434] bg-[#202020] p-1 text-[#A1A1AA] hover:bg-[#292929] hover:text-white">
            <ZoomOut size={12} />
          </button>
          <input type="range" min="1" max="5" step="0.25" value={zoom} aria-label="Timeline zoom"
            onChange={(e) => onZoomChange(Number(e.target.value))} className="h-1 w-20 accent-[#F5D66E] sm:w-24" />
          <button type="button" onClick={() => onZoomChange(Math.min(5, Number((zoom + 0.5).toFixed(1))))} aria-label="Zoom in timeline"
            className="rounded-lg border border-[#343434] bg-[#202020] p-1 text-[#A1A1AA] hover:bg-[#292929] hover:text-white">
            <ZoomIn size={12} />
          </button>
          <button type="button" onClick={() => onZoomChange(1)} aria-label="Fit timeline"
            className="inline-flex items-center gap-1 rounded-lg border border-[#343434] bg-[#202020] px-2 py-1 text-[11px] font-semibold text-[#A1A1AA] hover:bg-[#292929] hover:text-white">
            <Maximize2 size={11} /> Fit
          </button>
          {onResetAll && (
            <button type="button" onClick={onResetAll} disabled={!canReset} aria-label="Reset all edits"
              className="inline-flex items-center gap-1 rounded-lg border border-[#343434] bg-[#202020] px-2 py-1 text-[11px] font-semibold text-[#A1A1AA] hover:bg-[#292929] hover:text-white disabled:cursor-not-allowed disabled:opacity-30">
              <RotateCcw size={11} /> Reset
            </button>
          )}
        </div>
      </div>

      <div className="flex overflow-hidden rounded-xl border border-[#343434] bg-[#111]">
        {/* Fixed track labels */}
        <div className="z-20 w-[76px] shrink-0 border-r border-[#343434] bg-[#171717] text-[10px] font-semibold text-[#888] sm:w-24">
          <div className="h-6 border-b border-[#343434]" />
          <div className="flex h-11 items-center gap-1.5 px-2 text-[#A1A1AA]"><Film size={12} className="text-emerald-400" /> Video</div>
          <div className="flex h-7 items-center gap-1.5 border-t border-[#292929] px-2">
            {(audio?.muted || !hasAudio) && !audio?.extraTrack ? (
              <VolumeX size={12} className="text-[#666]" />
            ) : (
              <Volume2 size={12} className={audio?.extraTrack ? "text-[#F5D66E]" : "text-sky-400"} />
            )}{" "}
            Audio
          </div>
          <div className="flex h-7 items-center gap-1.5 border-t border-[#292929] px-2"><Type size={12} className="text-[#F5D66E]" /> Text</div>
          <div className="flex h-7 items-center gap-1.5 border-t border-[#292929] px-2"><Sparkles size={12} className="text-lime-400" /> Effects</div>
        </div>

        <div ref={scrollRef} className="min-w-0 flex-1 overflow-x-auto">
          <div ref={trackRef} style={{ width: `${zoom * 100}%`, minWidth: "100%" }} className="relative">
            {/* Time ruler */}
            <div onPointerDown={(e) => { e.preventDefault(); handleDisplaySeek(clientXToDisplayTime(e.clientX)); setDragState({ type: "playhead" }); }}
              className="relative h-6 cursor-pointer border-b border-[#343434] bg-[#171717] text-[10px] font-mono text-[#777]">
              {ticks.map((t, idx) => {
                const left = timeToPct(t);
                const isFirst = idx === 0 || left === 0;
                return (
                  <div key={t} style={{ left: `${left}%` }}
                    className={`absolute top-0 flex flex-col ${isFirst ? "translate-x-0 items-start pl-1" : "-translate-x-1/2 items-center"}`}>
                    <span className="h-1.5 w-px bg-[#454545]" />
                    <span className="mt-0.5 whitespace-nowrap leading-none">{formatTimestamp(t, displayDuration < 15)}</span>
                  </div>
                );
              })}
            </div>

            {/* Video track */}
            <div onPointerDown={startLaneDrag} className="relative h-11 overflow-hidden bg-[#0d130f]">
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
                      Video · {formatTimestamp(editedDuration)}{singleSpeed !== 1 ? ` · ${singleSpeed}x` : ""}
                    </span>
                  </div>
                  <button type="button" data-handle="trim-start" aria-label="Trim start handle"
                    title="Drag inward to set new start point"
                    onPointerDown={(e) => { e.stopPropagation(); setDragState({ type: "trim-start" }); }} style={{ left: `${startPct}%` }}
                    className="group absolute inset-y-0 z-20 flex w-4 -translate-x-1/2 touch-none cursor-ew-resize items-center justify-center rounded-l bg-[#F5D66E] shadow-lg transition hover:bg-[#ffe493]">
                    <span className="pointer-events-none flex flex-col gap-0.5">
                      <span className="h-5 w-0.5 rounded-full bg-[#080808]" />
                    </span>
                    {dragState?.type === "trim-start" && (
                      <span className="pointer-events-none absolute left-5 top-1 whitespace-nowrap rounded bg-[#F5D66E] px-1.5 py-0.5 font-mono text-[10px] font-bold text-[#080808] shadow">
                        Start {formatTimestamp(singleSeg.sourceStart)}
                      </span>
                    )}
                  </button>
                  <button type="button" data-handle="trim-end" aria-label="Trim end handle"
                    title="Drag inward to set new stop point"
                    onPointerDown={(e) => { e.stopPropagation(); setDragState({ type: "trim-end" }); }} style={{ left: `${endPct}%` }}
                    className="group absolute inset-y-0 z-20 flex w-4 -translate-x-1/2 touch-none cursor-ew-resize items-center justify-center rounded-r bg-[#F5D66E] shadow-lg transition hover:bg-[#ffe493]">
                    <span className="pointer-events-none flex flex-col gap-0.5">
                      <span className="h-5 w-0.5 rounded-full bg-[#080808]" />
                    </span>
                    {dragState?.type === "trim-end" && (
                      <span className="pointer-events-none absolute right-5 top-1 whitespace-nowrap rounded bg-[#F5D66E] px-1.5 py-0.5 font-mono text-[10px] font-bold text-[#080808] shadow">
                        End {formatTimestamp(singleSeg.sourceEnd)}
                      </span>
                    )}
                  </button>
                </>
              ) : (
                <div className="group/clips relative flex h-full w-full gap-px py-1">
                  {layouts.map((seg, i) => {
                    const active = seg.id === selectedSegmentId;
                    const segMuted = Boolean(seg.muted) || (seg.volume ?? 1) === 0;
                    const isReordering = dragState?.type === "reorder-clip";
                    const isDraggedClip = isReordering && dragState.segmentId === seg.id;
                    const dropTarget =
                      isReordering && dragState.dropMode === "insert" ? dragState.targetBoundaryIndex : null;
                    const isSwapTarget =
                      isReordering && dragState.dropMode === "swap" && dragState.targetSegmentId === seg.id;
                    const expandLeft = dropTarget === i;
                    const expandRight = dropTarget === i + 1;
                    return (
                      <div
                        key={seg.id}
                        style={{
                          width: `${(seg.duration / editedDuration) * 100}%`,
                          marginLeft: expandLeft ? "7px" : undefined,
                          marginRight: expandRight ? "7px" : undefined,
                        }}
                        className={`relative h-full min-w-[22px] transition-[margin,opacity] duration-150 ${
                          isDraggedClip ? "opacity-40" : ""
                        }`}
                      >
                        <button
                          type="button"
                          onPointerDown={(e) => startClipReorder(e, seg, i)}
                          onClick={(e) => {
                            e.stopPropagation();
                            onSelectSegment(seg.id);
                          }}
                          title="Click to select · Drag onto a clip to swap or onto a seam to insert"
                          className={`relative flex h-full w-full touch-none flex-col justify-between rounded border px-2 py-1 text-left transition ${
                            isDraggedClip ? "cursor-grabbing" : "cursor-grab active:cursor-grabbing"
                          } ${
                            isSwapTarget
                              ? "border-dashed border-sky-400 bg-sky-500/25 ring-2 ring-sky-400/60"
                              : active
                              ? "border-[#F5D66E] bg-emerald-500/25 ring-1 ring-[#F5D66E]/40"
                              : "border-emerald-700/50 bg-emerald-900/30 hover:bg-emerald-800/35"
                          }`}
                        >
                          {isSwapTarget && (
                            <span className="pointer-events-none absolute right-1.5 top-1 z-10 rounded bg-sky-400 px-1.5 py-[1px] text-[9px] font-extrabold text-[#080808] shadow">
                              Swap
                            </span>
                          )}
                          <div className="flex items-center justify-between gap-1">
                            <span className="truncate text-[10px] font-bold text-[#F5F5F5]">
                              Clip {i + 1}{seg.sourceLabel ? ` · ${seg.sourceLabel}` : ""}
                            </span>
                            <div className="flex shrink-0 items-center gap-1">
                              {seg.speed !== 1 && (
                                <span className="rounded bg-[#F5D66E]/20 px-1 font-mono text-[9px] font-bold text-[#F5D66E]">
                                  {seg.speed}x
                                </span>
                              )}
                              {segMuted && <VolumeX size={10} className="shrink-0 text-amber-300" />}
                            </div>
                          </div>
                          <span className="truncate font-mono text-[10px] text-emerald-200/70">
                            {formatTimestamp(seg.sourceStart)}–{formatTimestamp(seg.sourceEnd)}
                          </span>
                        </button>
                        {active && (
                          <>
                            <button
                              type="button"
                              data-handle="trim-clip-start"
                              aria-label={`Trim Clip ${i + 1} start handle`}
                              title="Drag inward to trim clip start"
                              onPointerDown={(e) => startClipTrim(e, seg, "start")}
                              className="absolute bottom-0 left-0 top-3.5 z-20 flex w-3 touch-none cursor-ew-resize items-center justify-center rounded-bl rounded-tl-sm bg-[#F5D66E] shadow hover:bg-[#ffe493]"
                            >
                              <span className="pointer-events-none h-3.5 w-0.5 rounded-full bg-[#080808]" />
                              {dragState?.type === "trim-clip-start" && dragState?.segmentId === seg.id && (
                                <span className="pointer-events-none absolute bottom-1 left-4 whitespace-nowrap rounded bg-[#F5D66E] px-1.5 py-0.5 font-mono text-[10px] font-bold text-[#080808] shadow">
                                  {formatTimestamp(seg.sourceStart)}
                                </span>
                              )}
                            </button>
                            <button
                              type="button"
                              data-handle="trim-clip-end"
                              aria-label={`Trim Clip ${i + 1} end handle`}
                              title="Drag inward to trim clip end"
                              onPointerDown={(e) => startClipTrim(e, seg, "end")}
                              className="absolute bottom-0 right-0 top-3.5 z-20 flex w-3 touch-none cursor-ew-resize items-center justify-center rounded-br rounded-tr-sm bg-[#F5D66E] shadow hover:bg-[#ffe493]"
                            >
                              <span className="pointer-events-none h-3.5 w-0.5 rounded-full bg-[#080808]" />
                              {dragState?.type === "trim-clip-end" && dragState?.segmentId === seg.id && (
                                <span className="pointer-events-none absolute bottom-1 right-4 whitespace-nowrap rounded bg-[#F5D66E] px-1.5 py-0.5 font-mono text-[10px] font-bold text-[#080808] shadow">
                                  {formatTimestamp(seg.sourceEnd)}
                                </span>
                              )}
                            </button>
                          </>
                        )}
                      </div>
                    );
                  })}

                  {/* Circular + insert-clip & transition seam badges between adjacent clips */}
                  {layouts.slice(0, -1).map((seg, i) => {
                    const boundaryPct = (seg.editedEnd / editedDuration) * 100;
                    const seam = resolveSeamTransition(seg, layouts[i + 1]);
                    const hasTr = seam.type !== "none";
                    const preset = getTransitionPreset(seam.type);
                    return (
                      <div
                        key={`seam-${seg.id}`}
                        style={{ left: `${boundaryPct}%` }}
                        className="pointer-events-none absolute inset-y-0 z-[25] -translate-x-1/2"
                      >
                        {onOpenInsertClip && (
                          <button
                            type="button"
                            data-handle="insert-clip"
                            aria-label={`Insert clip between Clip ${i + 1} and Clip ${i + 2}`}
                            title={`Insert clip between Clip ${i + 1} and Clip ${i + 2}`}
                            onPointerDown={(e) => e.stopPropagation()}
                            onClick={(e) => {
                              e.stopPropagation();
                              onOpenInsertClip(i + 1);
                            }}
                            className={`pointer-events-auto absolute left-1/2 top-0 grid h-4 w-4 -translate-x-1/2 place-items-center rounded-full border border-[#FACC15]/75 bg-[#141414]/95 text-[#FACC15] shadow-md transition-all duration-150 hover:scale-110 hover:border-[#FACC15] hover:bg-[#FACC15] hover:text-[#080808] ${
                              dragState
                                ? "pointer-events-none opacity-25"
                                : "opacity-85 group-hover/clips:opacity-100"
                            }`}
                          >
                            <Plus size={10} strokeWidth={2.75} className="pointer-events-none" />
                          </button>
                        )}
                        {onOpenTransitionModal && (
                          <button
                            type="button"
                            data-handle="transition-badge"
                            aria-label={
                              hasTr
                                ? `Edit ${preset.name} transition (${seam.duration}s) between Clip ${i + 1} and Clip ${i + 2}`
                                : `Add transition between Clip ${i + 1} and Clip ${i + 2}`
                            }
                            title={
                              hasTr
                                ? `${preset.name} (${seam.duration}s) — click to edit`
                                : `Add transition between Clip ${i + 1} & Clip ${i + 2}`
                            }
                            onPointerDown={(e) => e.stopPropagation()}
                            onClick={(e) => {
                              e.stopPropagation();
                              onOpenTransitionModal(i, seam);
                            }}
                            className={`pointer-events-auto absolute bottom-0 left-1/2 flex -translate-x-1/2 items-center gap-0.5 whitespace-nowrap rounded-full border px-1.5 py-[1px] text-[9px] font-bold shadow transition-all duration-150 ${
                              dragState
                                ? "pointer-events-none opacity-20"
                                : hasTr
                                ? "border-[#FACC15] bg-[#FACC15] text-[#080808] hover:bg-[#fde047]"
                                : "border-[#3a3a3a] bg-[#141414]/95 text-[#a1a1aa] opacity-0 group-hover/clips:opacity-95 hover:border-[#FACC15] hover:text-[#FACC15]"
                            }`}
                          >
                            <Sparkles size={8} className="pointer-events-none shrink-0" />
                            {hasTr && (
                              <span className="pointer-events-none">
                                {preset.shortLabel} {seam.duration}s
                              </span>
                            )}
                          </button>
                        )}
                      </div>
                    );
                  })}

                  {/* Active drop slot indicator & ghost pill while dragging a clip */}
                  {dragState?.type === "reorder-clip" && (
                    <>
                      {dragState.dropMode === "insert" &&
                        dragState.targetBoundaryIndex !== null &&
                        dragState.targetBoundaryIndex !== undefined && (() => {
                          const bTime =
                            dragState.targetBoundaryIndex === 0
                              ? 0
                              : layouts[dragState.targetBoundaryIndex - 1]?.editedEnd ?? editedDuration;
                          const bPct = timeToPct(bTime);
                          return (
                            <div
                              style={{ left: `${bPct}%` }}
                              className="pointer-events-none absolute inset-y-0 z-30 -translate-x-1/2"
                            >
                              <div className="mx-auto h-full w-1 rounded-full bg-[#FACC15] shadow-[0_0_12px_rgba(250,204,21,0.95)]" />
                              <div className="absolute -top-1 left-1/2 h-2.5 w-2.5 -translate-x-1/2 rotate-45 rounded-[2px] bg-[#FACC15]" />
                              <span className="absolute bottom-0.5 left-1/2 -translate-x-1/2 whitespace-nowrap rounded bg-[#FACC15] px-1.5 py-[1px] text-[9px] font-extrabold text-[#080808] shadow">
                                Insert here
                              </span>
                            </div>
                          );
                        })()}
                      <div
                        style={{ left: `${dragState.currentPct}%` }}
                        className={`pointer-events-none absolute top-1/2 z-40 -translate-x-1/2 -translate-y-1/2 whitespace-nowrap rounded-lg border bg-[#141414]/95 px-2.5 py-1 text-[10px] font-bold shadow-xl shadow-black/70 ${
                          dragState.dropMode === "swap"
                            ? "border-sky-400 text-sky-300"
                            : "border-[#FACC15] text-[#FACC15]"
                        }`}
                      >
                        {dragState.dropMode === "swap" && dragState.targetSwapIndex !== null
                          ? `Swap with Clip ${dragState.targetSwapIndex + 1}`
                          : dragState.dropMode === "insert"
                          ? `Insert ${dragState.clipLabel} here`
                          : dragState.clipLabel}
                      </div>
                    </>
                  )}
                </div>
              )}
            </div>

            {/* Original recording + added device audio lane */}
            <div onPointerDown={startLaneDrag} className={`${TRACK_ROW_CLASS} bg-[#0d111a]`}>
              {(() => {
                const extra = audio?.extraTrack;
                const extraStartEdited = Number(extra?.startAt) || 0;
                const extraDur = Number(extra?.duration) || 0;
                const extraEndEdited = extra
                  ? extra.loop
                    ? editedDuration
                    : extraDur > 0
                    ? Math.min(editedDuration, extraStartEdited + extraDur)
                    : editedDuration
                  : 0;
                const extraLeft = extra ? timeToPct(overlayDisplayTime(extraStartEdited)) : 0;
                const extraRight = extra ? timeToPct(overlayDisplayTime(extraEndEdited)) : 0;
                const hasExtra = Boolean(extra && extraRight > extraLeft);
                const splitRows = hasAudio && hasExtra;
                const sourcePeaks = Array.isArray(audioPeaks) ? audioPeaks : [];
                const extraPeaks = Array.isArray(extra?.peaks) ? extra.peaks : [];

                return (
                  <>
                    {(hasAudio || !hasExtra) && (
                      isSingle ? (
                        <div
                          style={{ left: `${startPct}%`, width: `${Math.max(0.5, endPct - startPct)}%` }}
                          className={`absolute overflow-hidden rounded border ${
                            splitRows ? "top-0.5 h-3" : "inset-y-1"
                          } ${audio?.muted || singleSeg?.muted || !hasAudio ? "border-[#343434] bg-[#292929]" : "border-sky-500/50 bg-sky-500/20"}`}
                        >
                          {hasAudio && !audio?.muted && !singleSeg?.muted && sourcePeaks.length > 0 && (
                            <div className="pointer-events-none absolute inset-0 flex items-center gap-px px-1 opacity-40">
                              {sourcePeaks.map((pk, idx) => (
                                <span
                                  key={idx}
                                  style={{ height: `${Math.max(18, Math.round(pk * 100))}%` }}
                                  className="flex-1 rounded-full bg-sky-300"
                                />
                              ))}
                            </div>
                          )}
                          <span className="relative z-10 flex h-full items-center truncate px-2 text-[9px] font-semibold text-sky-200">
                            {!hasAudio ? "No audio track" : audio?.muted || singleSeg?.muted ? "Original audio · muted" : "Original audio"}
                          </span>
                        </div>
                      ) : (
                        <div className={`flex gap-px ${splitRows ? "h-3.5 pt-0.5" : "h-full py-1"}`}>
                          {layouts.map((seg, i) => {
                            const segHasAudio = hasAudio || Boolean(seg.sourceId && seg.sourceId !== "primary");
                            const segMuted = Boolean(audio?.muted) || Boolean(seg.muted) || (seg.volume ?? 1) === 0 || !segHasAudio;
                            return (
                              <div
                                key={seg.id}
                                style={{ width: `${(seg.duration / editedDuration) * 100}%` }}
                                className={`flex items-center truncate rounded border px-1.5 text-[9px] font-medium ${
                                  segMuted ? "border-[#343434] bg-[#292929] text-[#777]" : "border-sky-700/50 bg-sky-900/40 text-sky-200/80"
                                }`}
                              >
                                {!segHasAudio ? "No audio" : segMuted ? `Clip ${i + 1} · muted` : seg.sourceLabel ? `Audio · ${seg.sourceLabel}` : `Audio ${i + 1}`}
                              </div>
                            );
                          })}
                        </div>
                      )
                    )}

                    {hasExtra && (
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          onSeekEditedTime(extraStartEdited);
                          onSelectAudioTool?.();
                        }}
                        style={{ left: `${extraLeft}%`, width: `${Math.max(1.5, extraRight - extraLeft)}%` }}
                        title={`Added audio: ${extra.name} (starts at ${formatTimestamp(extraStartEdited)})`}
                        className={`absolute flex items-center overflow-hidden rounded border border-[#F5D66E]/70 bg-[#F5D66E]/20 px-1.5 text-left text-[9px] font-semibold text-[#F5D66E] hover:bg-[#F5D66E]/30 ${
                          splitRows ? "bottom-0.5 h-3" : "inset-y-1"
                        }`}
                      >
                        {extraPeaks.length > 0 && (
                          <span className="pointer-events-none absolute inset-0 flex items-center gap-px px-1 opacity-30">
                            {extraPeaks.map((pk, idx) => (
                              <span
                                key={idx}
                                style={{ height: `${Math.max(18, Math.round(pk * 100))}%` }}
                                className="flex-1 rounded-full bg-[#F5D66E]"
                              />
                            ))}
                          </span>
                        )}
                        <span className="relative z-10 truncate">♪ {extra.name}</span>
                      </button>
                    )}
                  </>
                );
              })()}
            </div>

            {/* Text overlays */}
            <div onPointerDown={startLaneDrag} className={TRACK_ROW_CLASS}>
              {textOverlays.length === 0 && <span className="pointer-events-none absolute left-2 top-1/2 -translate-y-1/2 text-[10px] text-[#555]">No text overlays</span>}
              {textOverlays.map((text, index) => {
                const left = timeToPct(overlayDisplayTime(text.startTime));
                const right = timeToPct(overlayDisplayTime(text.endTime));
                const active = selectedTextId === text.id;
                const draggingThis =
                  dragState?.textId === text.id &&
                  (dragState.type === "text-move" ||
                    dragState.type === "text-resize-start" ||
                    dragState.type === "text-resize-end");
                return (
                  <div
                    key={text.id}
                    data-handle="text-block"
                    onPointerDown={(e) => startTextDrag(e, text, "text-move")}
                    style={{ left: `${left}%`, width: `${Math.max(1.5, right - left)}%` }}
                    title={`${text.text} (${formatTimestamp(text.startTime)}–${formatTimestamp(text.endTime)}) · Drag to move, edges to resize`}
                    className={`group absolute inset-y-0.5 z-10 flex touch-none cursor-grab items-center rounded border px-2 text-[10px] font-semibold active:cursor-grabbing ${
                      active
                        ? "border-[#FACC15] bg-[#FACC15]/25 text-[#FACC15] ring-1 ring-[#FACC15]/40"
                        : "border-[#F5D66E]/60 bg-[#F5D66E]/15 text-[#F5D66E] hover:bg-[#F5D66E]/25"
                    }`}
                  >
                    <button
                      type="button"
                      data-handle="text-resize-start"
                      aria-label={`Resize Text ${index + 1} start`}
                      onPointerDown={(e) => startTextDrag(e, text, "text-resize-start")}
                      className={`absolute inset-y-0 left-0 z-20 flex w-2 touch-none cursor-ew-resize items-center justify-center rounded-l ${
                        active ? "bg-[#FACC15]" : "bg-[#FACC15]/80 opacity-0 group-hover:opacity-100"
                      }`}
                    >
                      <span className="pointer-events-none h-3 w-0.5 rounded-full bg-[#141414]" />
                    </button>
                    <span className="pointer-events-none truncate px-0.5">
                      {draggingThis
                        ? `${formatTimestamp(text.startTime)} – ${formatTimestamp(text.endTime)}`
                        : `#${index + 1} ${text.text}`}
                    </span>
                    <button
                      type="button"
                      data-handle="text-resize-end"
                      aria-label={`Resize Text ${index + 1} end`}
                      onPointerDown={(e) => startTextDrag(e, text, "text-resize-end")}
                      className={`absolute inset-y-0 right-0 z-20 flex w-2 touch-none cursor-ew-resize items-center justify-center rounded-r ${
                        active ? "bg-[#FACC15]" : "bg-[#FACC15]/80 opacity-0 group-hover:opacity-100"
                      }`}
                    >
                      <span className="pointer-events-none h-3 w-0.5 rounded-full bg-[#141414]" />
                    </button>
                  </div>
                );
              })}
              {dragState?.snapTime !== null &&
                dragState?.snapTime !== undefined &&
                (dragState.type === "text-move" ||
                  dragState.type === "text-resize-start" ||
                  dragState.type === "text-resize-end") && (
                  <div
                    style={{ left: `${timeToPct(overlayDisplayTime(dragState.snapTime))}%` }}
                    className="pointer-events-none absolute inset-y-0 z-30 w-0.5 bg-[#FACC15]"
                  />
                )}
            </div>

            {/* Privacy & custom effects */}
            <div onPointerDown={startLaneDrag} className={TRACK_ROW_CLASS}>
              {blurRegions.length === 0 && effectSegments.length === 0 && (
                <span className="pointer-events-none absolute left-2 top-1/2 -translate-y-1/2 text-[10px] text-[#555]">
                  No filters or privacy effects
                </span>
              )}
              {blurRegions.map((region, index) => {
                const left = timeToPct(overlayDisplayTime(region.startTime));
                const right = timeToPct(overlayDisplayTime(region.endTime));
                const active = selectedBlurId === region.id;
                const draggingThis =
                  dragState?.blurId === region.id &&
                  (dragState.type === "blur-move" ||
                    dragState.type === "blur-resize-start" ||
                    dragState.type === "blur-resize-end");
                return (
                  <div
                    key={region.id}
                    data-handle="blur-block"
                    onPointerDown={(e) => startBlurDrag(e, region, "blur-move")}
                    style={{ left: `${left}%`, width: `${Math.max(1.5, right - left)}%` }}
                    title={`${region.mode === "pixelate" ? "Pixelate" : "Blur"} #${index + 1} (${formatTimestamp(region.startTime)}–${formatTimestamp(region.endTime)}) · Drag to move, edges to resize`}
                    className={`group absolute inset-y-0.5 z-10 flex touch-none cursor-grab items-center rounded border px-2 text-[10px] font-semibold active:cursor-grabbing ${
                      active
                        ? "border-[#FACC15] bg-lime-500/25 text-lime-200 ring-1 ring-[#FACC15]/40"
                        : "border-lime-500/50 bg-lime-500/15 text-lime-300 hover:bg-lime-500/25"
                    }`}
                  >
                    <button
                      type="button"
                      data-handle="blur-resize-start"
                      aria-label={`Resize Blur ${index + 1} start`}
                      onPointerDown={(e) => startBlurDrag(e, region, "blur-resize-start")}
                      className={`absolute inset-y-0 left-0 z-20 flex w-2 touch-none cursor-ew-resize items-center justify-center rounded-l ${
                        active ? "bg-[#FACC15]" : "bg-lime-400/80 opacity-0 group-hover:opacity-100"
                      }`}
                    >
                      <span className="pointer-events-none h-3 w-0.5 rounded-full bg-[#141414]" />
                    </button>
                    <span className="pointer-events-none truncate px-0.5">
                      {draggingThis
                        ? `${formatTimestamp(region.startTime)} – ${formatTimestamp(region.endTime)}`
                        : `${region.mode === "pixelate" ? "Pixelate" : "Blur"} #${index + 1}`}
                    </span>
                    <button
                      type="button"
                      data-handle="blur-resize-end"
                      aria-label={`Resize Blur ${index + 1} end`}
                      onPointerDown={(e) => startBlurDrag(e, region, "blur-resize-end")}
                      className={`absolute inset-y-0 right-0 z-20 flex w-2 touch-none cursor-ew-resize items-center justify-center rounded-r ${
                        active ? "bg-[#FACC15]" : "bg-lime-400/80 opacity-0 group-hover:opacity-100"
                      }`}
                    >
                      <span className="pointer-events-none h-3 w-0.5 rounded-full bg-[#141414]" />
                    </button>
                  </div>
                );
              })}
              {effectSegments.map((fx, index) => {
                const left = timeToPct(overlayDisplayTime(fx.startTime));
                const right = timeToPct(overlayDisplayTime(fx.endTime));
                const active = selectedEffectId === fx.id;
                const draggingThis =
                  dragState?.effectId === fx.id &&
                  (dragState.type === "effect-move" ||
                    dragState.type === "effect-resize-start" ||
                    dragState.type === "effect-resize-end");
                const preset = getEffectPreset(fx.presetId);
                return (
                  <div
                    key={fx.id}
                    data-handle="effect-block"
                    onPointerDown={(e) => startEffectDrag(e, fx, "effect-move")}
                    style={{ left: `${left}%`, width: `${Math.max(1.5, right - left)}%` }}
                    title={`${preset.name} (${formatTimestamp(fx.startTime)}–${formatTimestamp(fx.endTime)}) · Drag to move, edges to resize`}
                    className={`group absolute inset-y-0.5 z-10 flex touch-none cursor-grab items-center rounded border px-2 text-[10px] font-semibold active:cursor-grabbing ${
                      active
                        ? "border-[#F5D66E] bg-[#F5D66E]/25 text-[#F5D66E] ring-1 ring-[#F5D66E]/40"
                        : "border-purple-400/60 bg-purple-500/20 text-purple-200 hover:bg-purple-500/30"
                    }`}
                  >
                    <button
                      type="button"
                      data-handle="effect-resize-start"
                      aria-label={`Resize Effect ${index + 1} start`}
                      onPointerDown={(e) => startEffectDrag(e, fx, "effect-resize-start")}
                      className={`absolute inset-y-0 left-0 z-20 flex w-2 touch-none cursor-ew-resize items-center justify-center rounded-l ${
                        active ? "bg-[#F5D66E]" : "bg-purple-300/70 opacity-0 group-hover:opacity-100"
                      }`}
                    >
                      <span className="pointer-events-none h-3 w-0.5 rounded-full bg-[#080808]" />
                    </button>
                    <span className="pointer-events-none truncate px-0.5">
                      {draggingThis
                        ? `${formatTimestamp(fx.startTime)} – ${formatTimestamp(fx.endTime)}`
                        : `${preset.shortName} #${index + 1}`}
                    </span>
                    <button
                      type="button"
                      data-handle="effect-resize-end"
                      aria-label={`Resize Effect ${index + 1} end`}
                      onPointerDown={(e) => startEffectDrag(e, fx, "effect-resize-end")}
                      className={`absolute inset-y-0 right-0 z-20 flex w-2 touch-none cursor-ew-resize items-center justify-center rounded-r ${
                        active ? "bg-[#F5D66E]" : "bg-purple-300/70 opacity-0 group-hover:opacity-100"
                      }`}
                    >
                      <span className="pointer-events-none h-3 w-0.5 rounded-full bg-[#080808]" />
                    </button>
                  </div>
                );
              })}
              {dragState?.snapTime !== null && dragState?.snapTime !== undefined && (
                <div
                  style={{ left: `${timeToPct(overlayDisplayTime(dragState.snapTime))}%` }}
                  className="pointer-events-none absolute inset-y-0 z-20 w-px bg-[#F5D66E]"
                />
              )}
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
