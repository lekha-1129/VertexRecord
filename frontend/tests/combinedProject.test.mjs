import assert from "node:assert/strict";
import test from "node:test";
import {
  createCombinedOrderDraft,
  moveRecordingId,
  reorderRecordingIds,
} from "../src/utils/combinedProject.js";

test("drag ordering moves recordings forward and backward without losing IDs", () => {
  assert.deepEqual(reorderRecordingIds(["a", "b", "c"], "a", "c"), ["b", "c", "a"]);
  assert.deepEqual(reorderRecordingIds(["a", "b", "c"], "c", "a"), ["c", "a", "b"]);
  assert.deepEqual(reorderRecordingIds(["a", "b", "c"], "b", "b"), ["a", "b", "c"]);
  assert.deepEqual(reorderRecordingIds(["a", "b"], "missing", "a"), ["a", "b"]);
});

test("move controls swap adjacent recordings and respect boundaries", () => {
  assert.deepEqual(moveRecordingId(["a", "b", "c"], "b", -1), ["b", "a", "c"]);
  assert.deepEqual(moveRecordingId(["a", "b", "c"], "b", 1), ["a", "c", "b"]);
  assert.deepEqual(moveRecordingId(["a", "b"], "a", -1), ["a", "b"]);
  assert.deepEqual(moveRecordingId(["a", "b"], "b", 1), ["a", "b"]);
});

test("combined draft preserves selected order and rejects fewer than two recordings", () => {
  const now = new Date("2026-01-02T03:04:05.000Z");
  const draft = createCombinedOrderDraft([{ id: "second" }, { id: "first" }], now);
  assert.equal(draft.version, 1);
  assert.deepEqual(draft.recordingIds, ["second", "first"]);
  assert.equal(draft.createdAt, now.toISOString());
  assert.throws(() => createCombinedOrderDraft([{ id: "only" }], now), /at least two/);
});
