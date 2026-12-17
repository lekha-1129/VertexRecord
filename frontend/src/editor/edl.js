import {
  DEFAULT_TRANSITION_DIRECTION,
  DEFAULT_TRANSITION_DURATION,
  getTransitionPreset,
  normalizeTransitionDirection,
  normalizeTransitionDuration,
} from "./transitionCatalog.js";

export const MIN_SEGMENT_DURATION = 0.2;
export const SPEED_PRESETS = [0.5, 1, 1.5, 2];

export function normalizeSegmentSpeed(speed) {
  const s = Number(speed);
  if (!Number.isFinite(s) || s <= 0) return 1;
  return Math.max(0.25, Math.min(4, Number(s.toFixed(2))));
}

let idCounter = 1;
export const nextId = (prefix = "item") => `${prefix}-${Date.now().toString(36)}-${idCounter++}`;

export function createInitialEdl(mediaInfo = {}) {
  const duration = Math.max(MIN_SEGMENT_DURATION, Number(mediaInfo.duration) || 1);
  const width = Math.max(0, Number(mediaInfo.width) || 0);
  const height = Math.max(0, Number(mediaInfo.height) || 0);

  return {
    version: 1,
    segments: [
      {
        id: "seg-initial",
        sourceStart: 0,
        sourceEnd: Number(duration.toFixed(3)),
        speed: 1,
      },
    ],
    crop: {
      enabled: false,
      aspect: "free", // free | 16:9 | 4:3 | 1:1 | custom
      x: 0,
      y: 0,
      width: 1,
      height: 1,
      outputWidth: width || 1280,
      outputHeight: height || 720,
      lockAspect: true,
    },
    audio: {
      volume: 1, // 0 .. 2
      muted: false,
      fadeIn: 0, // seconds
      fadeOut: 0, // seconds
      extraTrack: null, // { name, url, file, volume, startAt, loop }
    },
    textOverlays: [],
    blurRegions: [],
    effectSegments: [],
    cursorHighlight: {
      enabled: false,
      radius: 24,
      color: "#6366f1",
      clickRings: true,
    },
  };
}

export function getEditedDuration(segments) {
  if (!segments?.length) return 0;
  return segments.reduce((sum, seg) => {
    const speed = normalizeSegmentSpeed(seg.speed);
    return sum + Math.max(0, seg.sourceEnd - seg.sourceStart) / speed;
  }, 0);
}

export function getSegmentLayouts(segments) {
  let cursor = 0;
  return (segments || []).map((seg, index) => {
    const speed = normalizeSegmentSpeed(seg.speed);
    const sourceDuration = Math.max(0, seg.sourceEnd - seg.sourceStart);
    const duration = sourceDuration / speed;
    const editedStart = cursor;
    const editedEnd = cursor + duration;
    cursor = editedEnd;
    return {
      ...seg,
      speed,
      index,
      sourceDuration,
      duration,
      editedStart,
      editedEnd,
    };
  });
}

export function editedTimeToSource(segments, editedTime) {
  const layouts = getSegmentLayouts(segments);
  if (!layouts.length) {
    return { segmentIndex: -1, segment: null, sourceTime: 0, localTime: 0, clampedEditedTime: 0 };
  }
  const total = layouts[layouts.length - 1].editedEnd;
  const clamped = Math.max(0, Math.min(Number(editedTime) || 0, total));

  for (let i = 0; i < layouts.length; i++) {
    const seg = layouts[i];
    const isLast = i === layouts.length - 1;
    if (clamped < seg.editedEnd || isLast) {
      const localTime = Math.max(0, Math.min(clamped - seg.editedStart, seg.duration));
      const sourceTime = Math.min(seg.sourceEnd, seg.sourceStart + localTime * seg.speed);
      return {
        segmentIndex: i,
        segment: seg,
        sourceTime,
        localTime,
        clampedEditedTime: clamped,
      };
    }
  }
  const last = layouts[layouts.length - 1];
  return {
    segmentIndex: layouts.length - 1,
    segment: last,
    sourceTime: last.sourceEnd,
    localTime: last.duration,
    clampedEditedTime: total,
  };
}

export function sourceTimeToEdited(segments, segmentIndex, sourceTime) {
  const layouts = getSegmentLayouts(segments);
  const seg = layouts[segmentIndex];
  if (!seg) return 0;
  const clampedSource = Math.max(seg.sourceStart, Math.min(sourceTime, seg.sourceEnd));
  return seg.editedStart + (clampedSource - seg.sourceStart) / seg.speed;
}

export function splitSegmentAt(segments, editedTime) {
  const { segmentIndex, segment, sourceTime } = editedTimeToSource(segments, editedTime);
  if (!segment || segmentIndex < 0) return { segments, error: "No segment to split" };

  const leftDur = sourceTime - segment.sourceStart;
  const rightDur = segment.sourceEnd - sourceTime;
  if (leftDur < MIN_SEGMENT_DURATION || rightDur < MIN_SEGMENT_DURATION) {
    return {
      segments,
      error: `Move the playhead at least ${MIN_SEGMENT_DURATION}s away from segment edges to split.`,
    };
  }

  const splitPoint = Number(sourceTime.toFixed(3));
  const rawSeg = segments[segmentIndex];
  const left = {
    ...rawSeg,
    id: rawSeg.id,
    sourceStart: rawSeg.sourceStart,
    sourceEnd: splitPoint,
  };
  const right = {
    ...rawSeg,
    id: nextId("seg"),
    sourceStart: splitPoint,
    sourceEnd: rawSeg.sourceEnd,
  };

  const next = [...segments];
  next.splice(segmentIndex, 1, left, right);
  return { segments: next, createdId: right.id, error: null };
}

export function getSegmentMaxDuration(seg, fallbackDuration) {
  const own = Number(seg?.sourceDuration);
  if (Number.isFinite(own) && own >= MIN_SEGMENT_DURATION) return own;
  return Math.max(MIN_SEGMENT_DURATION, Number(fallbackDuration) || 1);
}

export function insertSegmentAt(segments, insertIndex, newSegment) {
  const list = Array.isArray(segments) ? segments : [];
  if (!newSegment) return { segments: list, error: "Invalid clip to insert." };
  const rawDur = Number(newSegment.sourceDuration ?? newSegment.sourceEnd ?? 0);
  if (!Number.isFinite(rawDur) || rawDur < MIN_SEGMENT_DURATION) {
    return {
      segments: list,
      error: `Inserted clip must be at least ${MIN_SEGMENT_DURATION}s long.`,
    };
  }
  const sourceStart = Math.max(0, Number(newSegment.sourceStart) || 0);
  const sourceEnd = Number(Math.max(sourceStart + MIN_SEGMENT_DURATION, Number(newSegment.sourceEnd) || rawDur).toFixed(3));
  const clampedIdx = Math.max(0, Math.min(list.length, Number(insertIndex) || 0));
  const entryTransition = getTransitionPreset(newSegment.entryTransition).id;
  const exitTransition = getTransitionPreset(newSegment.exitTransition).id;
  const transitionDirection = normalizeTransitionDirection(
    newSegment.transitionDirection || DEFAULT_TRANSITION_DIRECTION
  );
  const transitionDuration = normalizeTransitionDuration(
    newSegment.transitionDuration ?? DEFAULT_TRANSITION_DURATION
  );

  const seg = {
    id: newSegment.id || nextId("seg"),
    sourceId: newSegment.sourceId || "primary",
    sourceLabel: newSegment.sourceLabel || "",
    sourceDuration: Number(rawDur.toFixed(3)),
    sourceStart: Number(sourceStart.toFixed(3)),
    sourceEnd,
    speed: normalizeSegmentSpeed(newSegment.speed ?? 1),
    muted: Boolean(newSegment.muted),
    volume: newSegment.volume !== undefined ? Number(newSegment.volume) : 1,
    entryTransition,
    exitTransition,
    transitionDirection,
    transitionDuration,
  };
  const next = [...list];
  next.splice(clampedIdx, 0, seg);
  return { segments: next, createdId: seg.id, insertedIndex: clampedIdx, error: null };
}

export function setSeamTransition(
  segments,
  seamIndex,
  { type = "none", duration = DEFAULT_TRANSITION_DURATION, direction = DEFAULT_TRANSITION_DIRECTION } = {}
) {
  const list = Array.isArray(segments) ? segments : [];
  if (seamIndex < 0 || seamIndex >= list.length - 1) return list;
  const cleanType = getTransitionPreset(type).id;
  const cleanDuration = normalizeTransitionDuration(duration);
  const cleanDirection = normalizeTransitionDirection(direction);

  return list.map((seg, idx) => {
    if (idx === seamIndex) {
      // Keep exitTransition aligned if cleared to "none", otherwise let incoming clip own the seam
      return {
        ...seg,
        exitTransition: cleanType === "none" ? "none" : seg.exitTransition || "none",
      };
    }
    if (idx === seamIndex + 1) {
      return {
        ...seg,
        entryTransition: cleanType,
        transitionDuration: cleanDuration,
        transitionDirection: cleanDirection,
      };
    }
    return seg;
  });
}

export function deleteSegmentById(segments, segmentId) {
  if (!segments || segments.length <= 1) {
    return { segments, error: "At least one video segment must remain." };
  }
  const idx = segments.findIndex((s) => s.id === segmentId);
  if (idx === -1) return { segments, error: "Segment not found." };
  const next = segments.filter((s) => s.id !== segmentId);
  return { segments: next, removedIndex: idx, error: null };
}

export function duplicateSegmentById(segments, segmentId) {
  if (!segments?.length) return { segments: segments || [], error: "No segments available." };
  const idx = segments.findIndex((s) => s.id === segmentId);
  if (idx === -1) return { segments, error: "Segment not found." };
  const copy = { ...segments[idx], id: nextId("seg") };
  const next = [...segments];
  next.splice(idx + 1, 0, copy);
  return { segments: next, createdId: copy.id, error: null };
}

export function moveSegmentById(segments, segmentId, direction) {
  if (!segments || segments.length <= 1) return { segments, error: null };
  const idx = segments.findIndex((s) => s.id === segmentId);
  const target = idx + (direction < 0 ? -1 : 1);
  if (idx === -1 || target < 0 || target >= segments.length) {
    return { segments, error: null };
  }
  const next = [...segments];
  [next[idx], next[target]] = [next[target], next[idx]];
  return { segments: next, error: null };
}

/**
 * Move `segmentId` to boundary slot `targetBoundaryIndex` (0..segments.length).
 * Dropping at `fromIndex` or `fromIndex + 1` is a no-op self-drop.
 */
export function moveSegmentToIndex(segments, segmentId, targetBoundaryIndex) {
  const list = Array.isArray(segments) ? segments : [];
  if (list.length <= 1) return { segments: list, moved: false, error: null };
  const fromIndex = list.findIndex((s) => s.id === segmentId);
  if (fromIndex === -1) return { segments: list, moved: false, error: "Segment not found." };

  const clampedBoundary = Math.max(0, Math.min(list.length, Number(targetBoundaryIndex) || 0));
  if (clampedBoundary === fromIndex || clampedBoundary === fromIndex + 1) {
    return { segments: list, moved: false, fromIndex, toIndex: fromIndex, error: null };
  }

  const next = [...list];
  const [item] = next.splice(fromIndex, 1);
  const insertAt = clampedBoundary > fromIndex ? clampedBoundary - 1 : clampedBoundary;
  next.splice(insertAt, 0, item);
  return { segments: next, moved: true, fromIndex, toIndex: insertAt, error: null };
}

/**
 * Swap two segments in-place by their IDs. Self-drop is a no-op.
 */
export function swapSegmentsById(segments, sourceId, targetId) {
  const list = Array.isArray(segments) ? segments : [];
  if (list.length <= 1 || !sourceId || !targetId || sourceId === targetId) {
    return { segments: list, swapped: false, error: null };
  }
  const fromIndex = list.findIndex((s) => s.id === sourceId);
  const toIndex = list.findIndex((s) => s.id === targetId);
  if (fromIndex === -1 || toIndex === -1 || fromIndex === toIndex) {
    return { segments: list, swapped: false, error: null };
  }
  const next = [...list];
  [next[fromIndex], next[toIndex]] = [next[toIndex], next[fromIndex]];
  return { segments: next, swapped: true, fromIndex, toIndex, error: null };
}

export function updateSegmentAudio(segments, segmentId, patch = {}) {
  if (!segments?.length) return segments || [];
  return segments.map((seg) => {
    if (seg.id !== segmentId) return seg;
    const nextMuted = patch.muted !== undefined ? Boolean(patch.muted) : Boolean(seg.muted);
    const nextVol =
      patch.volume !== undefined
        ? Number(Math.max(0, Math.min(2, Number(patch.volume) || 0)).toFixed(2))
        : seg.volume ?? 1;
    return { ...seg, muted: nextMuted, volume: nextVol };
  });
}

export function updateSegmentSpeed(segments, segmentId, speed) {
  if (!segments?.length) return segments || [];
  const nextSpeed = normalizeSegmentSpeed(speed);
  return segments.map((seg) => (seg.id === segmentId ? { ...seg, speed: nextSpeed } : seg));
}

export function trimSegment(segments, segmentId, newStart, newEnd, originalDuration) {
  const maxDur = Math.max(MIN_SEGMENT_DURATION, Number(originalDuration) || 1);
  const s = Number(newStart);
  const e = Number(newEnd);
  if (!Number.isFinite(s) || !Number.isFinite(e)) {
    return { segments, error: "Invalid timestamp." };
  }
  if (s < 0 || e > maxDur + 0.001) {
    return { segments, error: `Timestamps must be between 0 and ${formatTimestamp(maxDur)}.` };
  }
  if (e - s < MIN_SEGMENT_DURATION) {
    return { segments, error: `Selected duration must be at least ${MIN_SEGMENT_DURATION}s.` };
  }

  const clampedStart = Number(Math.max(0, s).toFixed(3));
  const clampedEnd = Number(Math.min(maxDur, e).toFixed(3));
  const next = segments.map((seg) =>
    seg.id === segmentId ? { ...seg, sourceStart: clampedStart, sourceEnd: clampedEnd } : seg
  );
  return { segments: next, error: null };
}

export function formatTimestamp(seconds, includeTenths = true) {
  const safe = Math.max(0, Number(seconds) || 0);
  const hrs = Math.floor(safe / 3600);
  const mins = Math.floor((safe % 3600) / 60);
  const secs = Math.floor(safe % 60);
  const tenths = Math.floor((safe - Math.floor(safe)) * 10 + 1e-6);
  const pad = (n) => String(n).padStart(2, "0");
  const base = hrs > 0 ? `${hrs}:${pad(mins)}:${pad(secs)}` : `${pad(mins)}:${pad(secs)}`;
  return includeTenths ? `${base}.${tenths}` : base;
}

export function parseTimestamp(input) {
  if (typeof input === "number") return Number.isFinite(input) ? Math.max(0, input) : null;
  const raw = String(input || "").trim();
  if (!raw) return null;

  // Accept plain seconds like "12.5"
  if (/^\d+(\.\d+)?$/.test(raw)) {
    const val = Number(raw);
    return Number.isFinite(val) ? val : null;
  }

  // Accept MM:SS(.ms) or HH:MM:SS(.ms)
  const parts = raw.split(":");
  if (parts.length !== 2 && parts.length !== 3) return null;
  const nums = parts.map((p) => Number(p));
  if (nums.some((n) => !Number.isFinite(n) || n < 0)) return null;

  if (parts.length === 2) {
    const [m, s] = nums;
    if (s >= 60) return null;
    return m * 60 + s;
  }
  const [h, m, s] = nums;
  if (m >= 60 || s >= 60) return null;
  return h * 3600 + m * 60 + s;
}

// Undo / Redo History helpers
const MAX_HISTORY = 50;

export function createHistory(initialPresent) {
  return {
    past: [],
    present: initialPresent,
    future: [],
  };
}

export function pushHistory(history, nextPresent) {
  if (JSON.stringify(history.present) === JSON.stringify(nextPresent)) {
    return history;
  }
  const past = [...history.past, history.present];
  if (past.length > MAX_HISTORY) past.shift();
  return {
    past,
    present: nextPresent,
    future: [],
  };
}

export function undoHistory(history) {
  if (!history.past.length) return history;
  const previous = history.past[history.past.length - 1];
  return {
    past: history.past.slice(0, -1),
    present: previous,
    future: [history.present, ...history.future],
  };
}

export function redoHistory(history) {
  if (!history.future.length) return history;
  const next = history.future[0];
  return {
    past: [...history.past, history.present],
    present: next,
    future: history.future.slice(1),
  };
}
