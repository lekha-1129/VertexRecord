export function reorderRecordingIds(ids, draggedId, targetId) {
  const current = ids.map(String);
  const from = current.indexOf(String(draggedId));
  const to = current.indexOf(String(targetId));
  if (from < 0 || to < 0 || from === to) return current;
  const next = [...current];
  next.splice(from, 1);
  next.splice(to, 0, String(draggedId));
  return next;
}

export function moveRecordingId(ids, recordingId, direction) {
  const current = ids.map(String);
  const index = current.indexOf(String(recordingId));
  const target = index + direction;
  if (index < 0 || target < 0 || target >= current.length) return current;
  const next = [...current];
  [next[index], next[target]] = [next[target], next[index]];
  return next;
}

export function createCombinedOrderDraft(recordings, now = new Date()) {
  if (!Array.isArray(recordings) || recordings.length < 2) {
    throw new Error("Select at least two recordings to create a combined project.");
  }
  const date = now instanceof Date ? now : new Date(now);
  const randomPart = Math.random().toString(36).slice(2, 8);
  return {
    id: `combined-${date.getTime()}-${randomPart}`,
    version: 1,
    title: `Combined project ${date.toLocaleString()}`,
    recordingIds: recordings.map((rec) => String(rec.id)),
    createdAt: date.toISOString(),
  };
}
