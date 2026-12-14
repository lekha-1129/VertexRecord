import assert from "node:assert/strict";
import test from "node:test";
import {
  createCombinedEdl,
  createHistory,
  createInitialEdl,
  deleteSegmentById,
  editedTimeToSource,
  getEditedDuration,
  getSegmentLayouts,
  pushHistory,
  redoHistory,
  reorderSegments,
  splitSegmentAt,
  trimSegment,
  undoHistory,
} from "../src/editor/edl.js";

const recordings = [
  { id: "rec-a", title: "A", duration_seconds: 5, width: 1920, height: 1080, fps: 60, mime_type: "video/webm" },
  { id: "rec-b", title: "B", duration_seconds: 3, width: 1280, height: 720, fps: 30, mime_type: "video/mp4" },
  { id: "rec-c", title: "C", duration_seconds: 4, width: 720, height: 1280, fps: 24, hasAudio: false },
];

test("single-source EDL gains compatible source metadata", () => {
  const edl = createInitialEdl({ id: "single", duration: 8, width: 1280, height: 720 });
  assert.equal(edl.version, 2);
  assert.equal(edl.sources.length, 1);
  assert.equal(edl.sources[0].recordingId, "single");
  assert.equal(edl.segments[0].sourceId, "single");
  assert.equal(edl.segments[0].sourceDuration, 8);
  assert.equal(getEditedDuration(edl.segments), 8);
});

test("combined EDL preserves source order and derives sequential timeline layouts", () => {
  const edl = createCombinedEdl(recordings);
  assert.equal(edl.version, 2);
  assert.deepEqual(edl.segments.map((seg) => seg.sourceId), ["rec-a", "rec-b", "rec-c"]);
  assert.deepEqual(getSegmentLayouts(edl.segments).map((seg) => [seg.editedStart, seg.editedEnd]), [[0, 5], [5, 8], [8, 12]]);
  assert.equal(getEditedDuration(edl.segments), 12);
  assert.equal(edl.sources[1].width, 1280);
  assert.equal(edl.sources[2].hasAudio, false);
});

test("edited time maps to the correct recording and local source timestamp", () => {
  const { segments } = createCombinedEdl(recordings);
  const first = editedTimeToSource(segments, 4.5);
  const second = editedTimeToSource(segments, 5.5);
  const third = editedTimeToSource(segments, 9.25);
  assert.equal(first.segment.sourceId, "rec-a");
  assert.equal(first.sourceTime, 4.5);
  assert.equal(second.segment.sourceId, "rec-b");
  assert.equal(second.sourceTime, 0.5);
  assert.equal(third.segment.sourceId, "rec-c");
  assert.equal(third.sourceTime, 1.25);
});

test("split preserves source identity, source duration, and total timeline duration", () => {
  const edl = createCombinedEdl(recordings);
  const result = splitSegmentAt(edl.segments, 6.5);
  assert.equal(result.error, null);
  assert.equal(result.segments.length, 4);
  assert.deepEqual(result.segments.map((seg) => seg.sourceId), ["rec-a", "rec-b", "rec-b", "rec-c"]);
  assert.equal(result.segments[1].sourceDuration, 3);
  assert.equal(result.segments[2].sourceDuration, 3);
  assert.equal(result.segments[1].sourceStart, 0);
  assert.equal(result.segments[1].sourceEnd, 1.5);
  assert.equal(result.segments[2].sourceStart, 1.5);
  assert.equal(getEditedDuration(result.segments), 12);
  assert.notEqual(result.segments[1].id, result.segments[2].id);
});

test("legacy segments without source metadata split safely as primary source", () => {
  const legacy = [{ id: "legacy", sourceStart: 1, sourceEnd: 6, custom: "preserved" }];
  const result = splitSegmentAt(legacy, 2);
  assert.equal(result.error, null);
  assert.equal(result.segments[0].sourceId, "primary");
  assert.equal(result.segments[1].sourceId, "primary");
  assert.equal(result.segments[0].custom, "preserved");
  assert.equal(result.segments[1].custom, "preserved");
});

test("trim uses the selected clip source duration rather than another recording duration", () => {
  const { segments } = createCombinedEdl(recordings);
  const secondId = segments[1].id;
  const valid = trimSegment(segments, secondId, 0.5, 2.5, 5);
  assert.equal(valid.error, null);
  assert.equal(valid.segments[1].sourceStart, 0.5);
  assert.equal(valid.segments[1].sourceEnd, 2.5);
  const invalid = trimSegment(segments, secondId, 0, 4, 5);
  assert.match(invalid.error, /between 0 and/);
});

test("reordering clips updates timeline ownership without mutating source ranges", () => {
  const { segments } = createCombinedEdl(recordings);
  const reordered = reorderSegments(segments, segments[2].id, segments[0].id);
  assert.deepEqual(reordered.map((seg) => seg.sourceId), ["rec-c", "rec-a", "rec-b"]);
  const layouts = getSegmentLayouts(reordered);
  assert.deepEqual(layouts.map((seg) => [seg.sourceId, seg.editedStart, seg.editedEnd]), [
    ["rec-c", 0, 4],
    ["rec-a", 4, 9],
    ["rec-b", 9, 12],
  ]);
  assert.equal(getEditedDuration(reordered), 12);
  assert.deepEqual(segments.map((seg) => seg.sourceId), ["rec-a", "rec-b", "rec-c"]);
});

test("deleting one recording clip leaves other sources and timing intact", () => {
  const { segments } = createCombinedEdl(recordings);
  const result = deleteSegmentById(segments, segments[1].id);
  assert.equal(result.error, null);
  assert.deepEqual(result.segments.map((seg) => seg.sourceId), ["rec-a", "rec-c"]);
  assert.equal(getEditedDuration(result.segments), 9);
  assert.deepEqual(getSegmentLayouts(result.segments).map((seg) => [seg.editedStart, seg.editedEnd]), [[0, 5], [5, 9]]);
});

test("combined reorder participates in existing undo and redo history", () => {
  const edl = createCombinedEdl(recordings);
  const initialHistory = createHistory(edl);
  const reordered = { ...edl, segments: reorderSegments(edl.segments, edl.segments[1].id, edl.segments[0].id) };
  const changed = pushHistory(initialHistory, reordered);
  assert.deepEqual(changed.present.segments.map((seg) => seg.sourceId), ["rec-b", "rec-a", "rec-c"]);
  const undone = undoHistory(changed);
  assert.deepEqual(undone.present.segments.map((seg) => seg.sourceId), ["rec-a", "rec-b", "rec-c"]);
  const redone = redoHistory(undone);
  assert.deepEqual(redone.present.segments.map((seg) => seg.sourceId), ["rec-b", "rec-a", "rec-c"]);
});

test("EDL source metadata remains JSON-safe and excludes runtime blobs", () => {
  const edl = createCombinedEdl(recordings.map((rec) => ({ ...rec, blob: new Blob(["video"]) })));
  const serialized = JSON.stringify(edl);
  assert.ok(serialized.length > 0);
  assert.equal(edl.sources[0].blob, undefined);
  assert.deepEqual(JSON.parse(serialized).segments.map((seg) => seg.sourceId), ["rec-a", "rec-b", "rec-c"]);
});

test("combined EDL validates minimum source count", () => {
  assert.throws(() => createCombinedEdl([recordings[0]]), /At least two recordings/);
});
