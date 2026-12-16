import assert from "node:assert/strict";
import test from "node:test";
import {
  SPEED_PRESETS,
  createHistory,
  createInitialEdl,
  editedTimeToSource,
  getEditedDuration,
  getSegmentLayouts,
  normalizeSegmentSpeed,
  pushHistory,
  redoHistory,
  sourceTimeToEdited,
  splitSegmentAt,
  undoHistory,
  updateSegmentSpeed,
} from "../src/editor/edl.js";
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
