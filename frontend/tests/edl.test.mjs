import test from "node:test";
import assert from "node:assert/strict";
import {
  createHistory,
  createInitialEdl,
  deleteSegmentById,
  editedTimeToSource,
  formatTimestamp,
  getEditedDuration,
  parseTimestamp,
  pushHistory,
  redoHistory,
  sourceTimeToEdited,
  splitSegmentAt,
  trimSegment,
  undoHistory,
} from "../src/editor/edl.js";

test("initial EDL covers full duration", () => {
  const edl = createInitialEdl({ duration: 20, width: 1920, height: 1080 });
  assert.equal(edl.segments.length, 1);
  assert.equal(edl.segments[0].sourceStart, 0);
  assert.equal(edl.segments[0].sourceEnd, 20);
  assert.equal(getEditedDuration(edl.segments), 20);
});

test("trimSegment validates bounds and minimum duration", () => {
  const edl = createInitialEdl({ duration: 15 });
  const id = edl.segments[0].id;

  const badNegative = trimSegment(edl.segments, id, -1, 5, 15);
  assert.ok(badNegative.error);

  const badInverted = trimSegment(edl.segments, id, 8, 5, 15);
  assert.ok(badInverted.error);

  const badTooShort = trimSegment(edl.segments, id, 5, 5.1, 15);
  assert.ok(badTooShort.error);

  const badOverEnd = trimSegment(edl.segments, id, 2, 20, 15);
  assert.ok(badOverEnd.error);

  const ok = trimSegment(edl.segments, id, 2.5, 11.25, 15);
  assert.equal(ok.error, null);
  assert.equal(getEditedDuration(ok.segments), 8.75);
});

test("split, delete middle segment, and map edited <-> source timestamps", () => {
  const edl = createInitialEdl({ duration: 20 });
  const split1 = splitSegmentAt(edl.segments, 5);
  assert.equal(split1.error, null);
  assert.equal(split1.segments.length, 2);

  const split2 = splitSegmentAt(split1.segments, 12);
  assert.equal(split2.error, null);
  assert.equal(split2.segments.length, 3);
  // Segments: [0..5], [5..12], [12..20]
  assert.deepEqual(
    split2.segments.map((s) => [s.sourceStart, s.sourceEnd]),
    [[0, 5], [5, 12], [12, 20]]
  );

  // Delete middle segment [5..12]
  const middleId = split2.segments[1].id;
  const del = deleteSegmentById(split2.segments, middleId);
  assert.equal(del.error, null);
  assert.equal(del.segments.length, 2);
  assert.deepEqual(
    del.segments.map((s) => [s.sourceStart, s.sourceEnd]),
    [[0, 5], [12, 20]]
  );
  assert.equal(getEditedDuration(del.segments), 13);

  // Edited time 6s should map to segment 1 (sourceStart=12) + 1s = 13s!
  const mapped = editedTimeToSource(del.segments, 6);
  assert.equal(mapped.segmentIndex, 1);
  assert.equal(mapped.sourceTime, 13);
  assert.equal(sourceTimeToEdited(del.segments, 1, 13), 6);

  // Cannot delete last remaining segment
  const del2 = deleteSegmentById(del.segments, del.segments[0].id);
  assert.equal(del2.error, null);
  const delLast = deleteSegmentById(del2.segments, del2.segments[0].id);
  assert.ok(delLast.error);
});

test("timestamp parsing and formatting round-trip", () => {
  assert.equal(formatTimestamp(65.4), "01:05.4");
  assert.equal(formatTimestamp(3661.2), "1:01:01.2");
  assert.equal(parseTimestamp("01:05.4"), 65.4);
  assert.equal(parseTimestamp("1:01:01.2"), 3661.2);
  assert.equal(parseTimestamp("12.5"), 12.5);
  assert.equal(parseTimestamp("00:75"), null);
  assert.equal(parseTimestamp("abc"), null);
});

test("undo and redo history stack", () => {
  const init = createInitialEdl({ duration: 10 });
  let h = createHistory(init);
  const trimmed = { ...init, segments: [{ id: "seg-initial", sourceStart: 1, sourceEnd: 9 }] };
  h = pushHistory(h, trimmed);
  assert.equal(h.past.length, 1);
  assert.equal(getEditedDuration(h.present.segments), 8);

  h = undoHistory(h);
  assert.equal(getEditedDuration(h.present.segments), 10);
  assert.equal(h.future.length, 1);

  h = redoHistory(h);
  assert.equal(getEditedDuration(h.present.segments), 8);
});
