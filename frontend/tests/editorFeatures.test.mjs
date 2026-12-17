import assert from "node:assert/strict";
import test from "node:test";
import {
  SPEED_PRESETS,
  createHistory,
  createInitialEdl,
  deleteSegmentById,
  editedTimeToSource,
  getEditedDuration,
  getSegmentLayouts,
  getSegmentMaxDuration,
  insertSegmentAt,
  moveSegmentToIndex,
  normalizeSegmentSpeed,
  pushHistory,
  redoHistory,
  setSeamTransition,
  sourceTimeToEdited,
  splitSegmentAt,
  swapSegmentsById,
  trimSegment,
  undoHistory,
  updateSegmentSpeed,
} from "../src/editor/edl.js";
import {
  TRANSITION_DURATIONS,
  TRANSITION_PRESETS,
  findActiveTransitionAtTime,
  resolveSeamTransition,
} from "../src/editor/transitionCatalog.js";
import {
  DEFAULT_TEXT_FONT,
  FONT_CATALOG,
  buildCanvasFontString,
  getFontEntry,
  resolveFontWeight,
} from "../src/editor/fontCatalog.js";
import {
  EFFECT_PRESETS,
  buildFilterCssForSegment,
  computeSmoothZoomRect,
  createEffectSegmentDefaults,
} from "../src/editor/effectCatalog.js";
import {
  AI_VOICE_OPTIONS,
  buildTextOverlaysFromBeats,
  mergeAiTextOverlays,
  splitNarrationIntoCaptions,
} from "../src/editor/aiScript.js";

test("speed presets & split clips preserve speed and map timestamps accurately", () => {
  assert.deepEqual(SPEED_PRESETS, [0.5, 1, 1.5, 2]);
  assert.equal(normalizeSegmentSpeed(undefined), 1);
  assert.equal(normalizeSegmentSpeed(-3), 1);
  assert.equal(normalizeSegmentSpeed(1.5), 1.5);

  const edl = createInitialEdl({ duration: 12, width: 1280, height: 720 });
  assert.equal(edl.segments[0].speed, 1);

  const seg2x = updateSegmentSpeed(edl.segments, "seg-initial", 2);
  assert.equal(getEditedDuration(seg2x), 6);
  assert.equal(editedTimeToSource(seg2x, 3).sourceTime, 6);

  const split = splitSegmentAt(seg2x, 3);
  assert.equal(split.error, null);
  assert.equal(split.segments.length, 2);
  assert.equal(split.segments[0].speed, 2);
  assert.equal(split.segments[1].speed, 2);
  assert.equal(split.segments[0].sourceEnd, 6);

  let mixed = updateSegmentSpeed(split.segments, split.segments[0].id, 0.5);
  mixed = updateSegmentSpeed(mixed, split.segments[1].id, 1.5);
  assert.equal(getEditedDuration(mixed), 16);
  const layouts = getSegmentLayouts(mixed);
  assert.equal(layouts[0].duration, 12);
  assert.equal(layouts[1].duration, 4);
  assert.equal(editedTimeToSource(mixed, 14).sourceTime, 9);
  assert.equal(sourceTimeToEdited(mixed, 1, 9), 14);
});

test("font catalog supports 14 fonts, weight clamping, and italic canvas strings", () => {
  assert.equal(FONT_CATALOG.length, 14);
  assert.equal(DEFAULT_TEXT_FONT.fontFamily, "Inter");
  assert.equal(resolveFontWeight("Anton", "800"), "400");
  assert.equal(resolveFontWeight("Bebas Neue", "700"), "400");
  assert.equal(resolveFontWeight("Inter", "600"), "600");
  assert.equal(getFontEntry("NonExistent").name, "Inter");

  const fontStr = buildCanvasFontString({
    fontFamily: "Playfair Display",
    fontWeight: "800",
    fontStyle: "italic",
    fontSize: 40,
  });
  assert.ok(fontStr.startsWith('italic 800 40px "Playfair Display"'));
});

test("effect catalog builds CSS filters and smoothstep zoom rectangles", () => {
  assert.equal(EFFECT_PRESETS.length, 11);
  const crispCss = buildFilterCssForSegment({ presetId: "crisp", intensity: 1 });
  assert.ok(crispCss.includes("contrast(") && crispCss.includes("brightness("));

  const zoomSeg = createEffectSegmentDefaults("zoom", 2, 6);
  const srcRect = { sx: 0, sy: 0, sw: 1920, sh: 1080 };
  assert.equal(computeSmoothZoomRect(srcRect, zoomSeg, 2).sw, 1920);
  const mid = computeSmoothZoomRect(srcRect, zoomSeg, 4);
  assert.ok(mid.sw < 1920 && mid.sh < 1080);
  assert.equal(computeSmoothZoomRect(srcRect, zoomSeg, 6).sw, 1920);

  let hist = createHistory(createInitialEdl({ duration: 10 }));
  hist = pushHistory(hist, { ...hist.present, effectSegments: [zoomSeg] });
  assert.equal(hist.present.effectSegments.length, 1);
  hist = undoHistory(hist);
  assert.equal(hist.present.effectSegments.length, 0);
  hist = redoHistory(hist);
  assert.equal(hist.present.effectSegments.length, 1);
});

test("aiScript splits long narration into time-aligned subtitle chunks and preserves manual overlays", () => {
  assert.ok(AI_VOICE_OPTIONS.length >= 4);
  const chunks = splitNarrationIntoCaptions(
    "one two three four five six seven eight nine ten eleven",
    0,
    11,
    5
  );
  assert.equal(chunks.length, 3);
  assert.equal(chunks[0].startTime, 0);
  assert.equal(chunks[2].endTime, 11);

  const generated = buildTextOverlaysFromBeats([
    { id: "b1", startTime: 0, endTime: 6, narration: "Welcome to Vertex Connect video editor demo" },
  ]);
  assert.ok(generated.length >= 1);
  assert.equal(generated[0].aiGenerated, true);
  assert.equal(generated[0].aiBeatId, "b1");

  const merged = mergeAiTextOverlays(
    [{ id: "manual-1", text: "Keep me" }, { id: "old-ai-1", text: "Replace me", aiGenerated: true }],
    generated
  );
  assert.ok(merged.some((t) => t.id === "manual-1"));
  assert.ok(!merged.some((t) => t.id === "old-ai-1"));
});

test("insertSegmentAt splices clip between split segments, recalculates timestamps, and supports trim/split/delete/undo", () => {
  let hist = createHistory(createInitialEdl({ duration: 36, width: 1920, height: 1080 }));
  const split = splitSegmentAt(hist.present.segments, 12);
  assert.equal(split.error, null);
  hist = pushHistory(hist, { ...hist.present, segments: split.segments });
  assert.equal(hist.present.segments.length, 2);

  // Insert an 8.5s external clip at index 1 (between Clip 1 and Clip 2)
  const inserted = insertSegmentAt(hist.present.segments, 1, {
    sourceId: "src-local-1",
    sourceLabel: "Intro B-Roll",
    sourceDuration: 8.5,
    sourceStart: 0,
    sourceEnd: 8.5,
  });
  assert.equal(inserted.error, null);
  hist = pushHistory(hist, { ...hist.present, segments: inserted.segments });

  assert.equal(hist.past.length, 2); // Unsaved edits + undo stack populated
  assert.equal(hist.present.segments.length, 3);
  assert.equal(getEditedDuration(hist.present.segments), 44.5);

  const layouts = getSegmentLayouts(hist.present.segments);
  assert.equal(layouts[0].editedStart, 0);
  assert.equal(layouts[0].editedEnd, 12);
  assert.equal(layouts[1].id, inserted.createdId);
  assert.equal(layouts[1].sourceId, "src-local-1");
  assert.equal(layouts[1].speed, 1);
  assert.equal(layouts[1].editedStart, 12);
  assert.equal(layouts[1].editedEnd, 20.5);
  assert.equal(layouts[2].editedStart, 20.5);
  assert.equal(layouts[2].editedEnd, 44.5);

  // Playback mapping routes inside inserted clip vs subsequent original clip
  const mappedInserted = editedTimeToSource(hist.present.segments, 15);
  assert.equal(mappedInserted.segment.sourceId, "src-local-1");
  assert.equal(mappedInserted.sourceTime, 3);

  const mappedLater = editedTimeToSource(hist.present.segments, 22.5);
  assert.equal(mappedLater.segmentIndex, 2);
  assert.equal(mappedLater.sourceTime, 14);

  // Trim inserted clip respects its own 8.5s sourceDuration (not primary 36s)
  const maxDur = getSegmentMaxDuration(layouts[1], 36);
  assert.equal(maxDur, 8.5);
  const badTrim = trimSegment(hist.present.segments, layouts[1].id, 0, 12, maxDur);
  assert.ok(badTrim.error);
  const okTrim = trimSegment(hist.present.segments, layouts[1].id, 1, 6, maxDur);
  assert.equal(okTrim.error, null);
  assert.equal(getEditedDuration(okTrim.segments), 41);

  // Split and delete work independently on inserted clip
  const splitInserted = splitSegmentAt(okTrim.segments, 14.5);
  assert.equal(splitInserted.error, null);
  assert.equal(splitInserted.segments.length, 4);
  assert.equal(splitInserted.segments[2].sourceId, "src-local-1");

  const deleted = deleteSegmentById(splitInserted.segments, layouts[1].id);
  assert.equal(deleted.error, null);
  assert.equal(deleted.segments.length, 3);

  // Undo restores pre-insert state cleanly
  hist = undoHistory(hist);
  assert.equal(hist.present.segments.length, 2);
  assert.equal(getEditedDuration(hist.present.segments), 36);
  hist = redoHistory(hist);
  assert.equal(hist.present.segments.length, 3);
  assert.equal(getEditedDuration(hist.present.segments), 44.5);
});

test("transitionCatalog & seam transitions resolve entry/exit/both cuts and active windows", () => {
  assert.ok(TRANSITION_PRESETS.length >= 12);
  assert.deepEqual(TRANSITION_DURATIONS, [0.25, 0.5, 0.8, 1.0]);

  const base = createInitialEdl({ duration: 20 });
  const split = splitSegmentAt(base.segments, 10);
  const inserted = insertSegmentAt(split.segments, 1, {
    sourceId: "src-clip-2",
    sourceLabel: "Feature Demo",
    sourceDuration: 6,
    entryTransition: "slide",
    exitTransition: "dip-to-black",
    transitionDirection: "right",
    transitionDuration: 0.8,
  });
  assert.equal(inserted.error, null);
  const layouts = getSegmentLayouts(inserted.segments);
  assert.equal(layouts.length, 3);

  // Seam 0 (Clip 1 -> Inserted Clip 2): resolves entryTransition ("slide")
  const seam0 = resolveSeamTransition(layouts[0], layouts[1]);
  assert.equal(seam0.type, "slide");
  assert.equal(seam0.direction, "right");
  assert.equal(seam0.duration, 0.8);

  // Seam 1 (Inserted Clip 2 -> Clip 3): resolves exitTransition ("dip-to-black")
  const seam1 = resolveSeamTransition(layouts[1], layouts[2]);
  assert.equal(seam1.type, "dip-to-black");
  assert.equal(seam1.duration, 0.8);

  // Active window lookup at seamTime (10s) yields progress ~0.5
  const activeAt10 = findActiveTransitionAtTime(layouts, 10.0);
  assert.ok(activeAt10);
  assert.equal(activeAt10.seamIndex, 0);
  assert.equal(activeAt10.type, "slide");
  assert.ok(Math.abs(activeAt10.progress - 0.5) < 0.01);

  // Editing seam 0 via setSeamTransition updates or clears transition cleanly
  const updated = setSeamTransition(inserted.segments, 0, {
    type: "circle-wipe",
    duration: 0.5,
    direction: "left",
  });
  const updatedLayouts = getSegmentLayouts(updated);
  assert.equal(resolveSeamTransition(updatedLayouts[0], updatedLayouts[1]).type, "circle-wipe");

  const cleared = setSeamTransition(updated, 0, { type: "none" });
  assert.equal(resolveSeamTransition(getSegmentLayouts(cleared)[0], getSegmentLayouts(cleared)[1]).type, "none");
});

test("moveSegmentToIndex drags Clip 1 between Clip 2 & Clip 3, prevents self-drop, and preserves metadata/undo", () => {
  let hist = createHistory(createInitialEdl({ duration: 30 }));
  // Split into 3 clips: Clip 1 (0..8), Clip 2 (8..18), Clip 3 (18..30)
  const s1 = splitSegmentAt(hist.present.segments, 8);
  const s2 = splitSegmentAt(s1.segments, 18);
  let segs = updateSegmentSpeed(s2.segments, s2.segments[0].id, 2); // Clip 1 is 2x speed (duration 4s)
  segs = setSeamTransition(segs, 0, { type: "chop", duration: 0.5, direction: "left" });
  hist = pushHistory(hist, { ...hist.present, segments: segs });

  const clip1Id = hist.present.segments[0].id;
  const clip2Id = hist.present.segments[1].id;
  const clip3Id = hist.present.segments[2].id;
  const beforeTotal = getEditedDuration(hist.present.segments); // 4 + 10 + 12 = 26

  // Self-drop at boundary 0 or 1 must be a no-op
  assert.equal(moveSegmentToIndex(hist.present.segments, clip1Id, 0).moved, false);
  assert.equal(moveSegmentToIndex(hist.present.segments, clip1Id, 1).moved, false);

  // Drag Clip 1 between Clip 2 and Clip 3 (boundary 2)
  const moved = moveSegmentToIndex(hist.present.segments, clip1Id, 2);
  assert.equal(moved.moved, true);
  assert.deepEqual(
    moved.segments.map((s) => s.id),
    [clip2Id, clip1Id, clip3Id]
  );

  hist = pushHistory(hist, { ...hist.present, segments: moved.segments });
  assert.equal(getEditedDuration(hist.present.segments), beforeTotal);
  const layouts = getSegmentLayouts(hist.present.segments);
  assert.equal(layouts[0].editedStart, 0);
  assert.equal(layouts[0].editedEnd, 10);
  assert.equal(layouts[1].id, clip1Id);
  assert.equal(layouts[1].speed, 2);
  assert.equal(layouts[1].editedStart, 10);
  assert.equal(layouts[1].editedEnd, 14);
  assert.equal(layouts[2].editedStart, 14);
  assert.equal(layouts[2].editedEnd, 26);

  // Undo restores original [Clip 1, Clip 2, Clip 3] order
  hist = undoHistory(hist);
  assert.deepEqual(
    hist.present.segments.map((s) => s.id),
    [clip1Id, clip2Id, clip3Id]
  );
  hist = redoHistory(hist);
  assert.deepEqual(
    hist.present.segments.map((s) => s.id),
    [clip2Id, clip1Id, clip3Id]
  );
});

test("swapSegmentsById swaps two clips without overwriting, preserves total length, and supports undo/redo", () => {
  let hist = createHistory(createInitialEdl({ duration: 36 }));
  const s1 = splitSegmentAt(hist.present.segments, 8);
  const s2 = splitSegmentAt(s1.segments, 20);
  hist = pushHistory(hist, { ...hist.present, segments: s2.segments });

  const [c1, c2, c3] = hist.present.segments.map((s) => s.id);

  // Self-swap is a no-op
  assert.equal(swapSegmentsById(hist.present.segments, c1, c1).swapped, false);

  // Swap Clip 1 and Clip 3 -> [Clip 3, Clip 2, Clip 1]
  const swapped = swapSegmentsById(hist.present.segments, c1, c3);
  assert.equal(swapped.swapped, true);
  assert.deepEqual(
    swapped.segments.map((s) => s.id),
    [c3, c2, c1]
  );

  hist = pushHistory(hist, { ...hist.present, segments: swapped.segments });
  assert.equal(getEditedDuration(hist.present.segments), 36);
  const layouts = getSegmentLayouts(hist.present.segments);
  assert.equal(layouts[0].editedStart, 0);
  assert.equal(layouts[0].editedEnd, 16);
  assert.equal(layouts[1].editedStart, 16);
  assert.equal(layouts[1].editedEnd, 28);
  assert.equal(layouts[2].editedStart, 28);
  assert.equal(layouts[2].editedEnd, 36);

  hist = undoHistory(hist);
  assert.deepEqual(
    hist.present.segments.map((s) => s.id),
    [c1, c2, c3]
  );
});
