import { useEffect, useState } from "react";
import {
  AlertCircle,
  ArrowLeft,
  ArrowRight,
  Check,
  Copy,
  Crop,
  Droplets,
  MousePointer,
  Play,
  Plus,
  RotateCcw,
  Scissors,
  SlidersHorizontal,
  Sparkles,
  Trash2,
  Type,
  Volume2,
  VolumeX,
} from "lucide-react";
import {
  MIN_SEGMENT_DURATION,
  SPEED_PRESETS,
  deleteSegmentById,
  duplicateSegmentById,
  editedTimeToSource,
  formatTimestamp,
  getEditedDuration,
  getSegmentLayouts,
  moveSegmentById,
  nextId,
  normalizeSegmentSpeed,
  parseTimestamp,
  trimSegment,
  updateSegmentAudio,
} from "../../editor/edl";
import { probeAudioFile } from "../../editor/mediaProbe";
import { Button } from "../ui";

const CROP_ASPECTS = [
  { id: "free", label: "Freeform", ratio: null },
  { id: "16:9", label: "16:9", ratio: 16 / 9 },
  { id: "4:3", label: "4:3", ratio: 4 / 3 },
  { id: "1:1", label: "1:1", ratio: 1 },
  { id: "custom", label: "Custom", ratio: null },
];

export default function ToolPanels({
  activeTool,
  onSwitchTool,
  mediaInfo,
  edl,
  selectedSegmentId,
  onSelectSegment,
  editedTime,
  onSeekEditedTime,
  onPreviewSelection,
  onApplySegments,
  onSplitAtPlayhead,
  onDeleteSelected,
  onResetTrim,
  onChangeSegmentSpeed,
  silenceHint,
  onAnalyzeSilence,
  analyzingSilence,
  // Phase 2 props
  showCropBox,
  onToggleCropBox,
  onUpdateCrop,
  onResetCrop,
  onUpdateAudio,
  selectedTextId,
  onSelectText,
  onUpdateTextOverlays,
  selectedBlurId,
  onSelectBlur,
  onUpdateBlurRegions,
  onUpdateCursorHighlight,
}) {
  const layouts = getSegmentLayouts(edl.segments);
  const selectedSeg = layouts.find((s) => s.id === selectedSegmentId) || layouts[0];
  const editedDuration = getEditedDuration(edl.segments);

  const [startInput, setStartInput] = useState("00:00.0");
  const [endInput, setEndInput] = useState("00:00.0");
  const [trimErr, setTrimErr] = useState("");

  useEffect(() => {
    if (!selectedSeg) return;
    setStartInput(formatTimestamp(selectedSeg.sourceStart));
    setEndInput(formatTimestamp(selectedSeg.sourceEnd));
    setTrimErr("");
  }, [selectedSeg?.id, selectedSeg?.sourceStart, selectedSeg?.sourceEnd]);

  const applyExactTrim = (e) => {
    e?.preventDefault();
    if (!selectedSeg) return;
    const s = parseTimestamp(startInput);
    const endVal = parseTimestamp(endInput);
    if (s === null || endVal === null) {
      setTrimErr("Use MM:SS.d (e.g. 00:04.5) or seconds (e.g. 4.5).");
      return;
    }
    const res = trimSegment(edl.segments, selectedSeg.id, s, endVal, mediaInfo.duration);
    if (res.error) {
      setTrimErr(res.error);
      return;
    }
    setTrimErr("");
    onApplySegments(res.segments);
    const updatedLayout = getSegmentLayouts(res.segments).find((seg) => seg.id === selectedSeg.id);
    onSeekEditedTime(updatedLayout ? updatedLayout.editedStart : 0);
  };

  const trimSelectedEdgeToPlayhead = (edge) => {
    if (!selectedSeg) return;
    const mapped = editedTimeToSource(edl.segments, editedTime);
    if (mapped.segment?.id !== selectedSeg.id) {
      setTrimErr(`Move the playhead inside Clip ${(selectedSeg.index ?? 0) + 1} to trim to playhead.`);
      return;
    }
    const nextStart = edge === "start" ? mapped.sourceTime : selectedSeg.sourceStart;
    const nextEnd = edge === "end" ? mapped.sourceTime : selectedSeg.sourceEnd;
    const res = trimSegment(edl.segments, selectedSeg.id, nextStart, nextEnd, mediaInfo.duration);
    if (res.error) {
      setTrimErr(res.error);
      return;
    }
    setTrimErr("");
    onApplySegments(res.segments);
    const updatedLayout = getSegmentLayouts(res.segments).find((seg) => seg.id === selectedSeg.id);
    if (updatedLayout) {
      onSeekEditedTime(edge === "start" ? updatedLayout.editedStart : Math.max(updatedLayout.editedStart, updatedLayout.editedEnd - 0.05));
    }
  };

  if (activeTool === "trim") {
    const selectedIdx = layouts.findIndex((s) => s.id === selectedSeg?.id);
    const clipMuted = Boolean(selectedSeg?.muted);
    const clipVolume = selectedSeg?.volume ?? 1;
    const mappedPlayhead = editedTimeToSource(edl.segments, editedTime);
    const playheadInSelected = mappedPlayhead.segment?.id === selectedSeg?.id;

    return (
      <div className="space-y-4">
        <div>
          <h3 className="text-sm font-extrabold uppercase tracking-wider text-slate-200">Trim Selection</h3>
          <p className="mt-1 text-xs text-slate-400">
            Drag the timeline handles or enter exact timestamps for{" "}
            <span className="font-semibold text-[#F5D66E]">
              {layouts.length > 1 ? `Clip ${(selectedSeg?.index ?? 0) + 1}` : "the recording"}
            </span>
            .
          </p>
        </div>

        {layouts.length > 1 && (
          <div className="space-y-1.5">
            <div className="text-[11px] font-bold uppercase tracking-wider text-slate-400">
              Select Split Clip ({layouts.length})
            </div>
            <div className="flex flex-wrap gap-1.5">
              {layouts.map((seg, i) => {
                const active = seg.id === selectedSeg?.id;
                return (
                  <button
                    key={seg.id}
                    type="button"
                    onClick={() => {
                      onSelectSegment(seg.id);
                      onSeekEditedTime(seg.editedStart);
                    }}
                    className={`rounded-lg border px-2.5 py-1 text-[11px] font-semibold transition ${
                      active
                        ? "border-[#F5D66E] bg-[#F5D66E]/20 text-[#F5D66E]"
                        : "border-[#343434] bg-[#202020] text-slate-300 hover:bg-[#292929] hover:text-white"
                    }`}
                  >
                    Clip {i + 1}
                  </button>
                );
              })}
            </div>
          </div>
        )}

        <form onSubmit={applyExactTrim} className="space-y-3">
          <div className="grid grid-cols-2 gap-2.5">
            <div>
              <label htmlFor="trim-start-input" className="mb-1 block text-[11px] font-semibold text-slate-300">
                Start time
              </label>
              <input
                id="trim-start-input"
                value={startInput}
                onChange={(e) => { setStartInput(e.target.value); setTrimErr(""); }}
                className="w-full rounded-xl border border-[#343434] bg-[#292929] px-3 py-2 font-mono text-xs text-white outline-none focus:border-[#F5D66E]"
                placeholder="00:00.0"
              />
            </div>
            <div>
              <label htmlFor="trim-end-input" className="mb-1 block text-[11px] font-semibold text-slate-300">
                End time
              </label>
              <input
                id="trim-end-input"
                value={endInput}
                onChange={(e) => { setEndInput(e.target.value); setTrimErr(""); }}
                className="w-full rounded-xl border border-[#343434] bg-[#292929] px-3 py-2 font-mono text-xs text-white outline-none focus:border-[#F5D66E]"
                placeholder="00:10.0"
              />
            </div>
          </div>

          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              onClick={() => trimSelectedEdgeToPlayhead("start")}
              disabled={!playheadInSelected}
              title="Trim clip start to current playhead"
              className="rounded-xl border border-[#343434] bg-[#202020] px-2.5 py-1.5 text-[11px] font-semibold text-slate-300 transition hover:border-[#F5D66E]/40 hover:text-white disabled:opacity-40"
            >
              Set In at Playhead
            </button>
            <button
              type="button"
              onClick={() => trimSelectedEdgeToPlayhead("end")}
              disabled={!playheadInSelected}
              title="Trim clip end to current playhead"
              className="rounded-xl border border-[#343434] bg-[#202020] px-2.5 py-1.5 text-[11px] font-semibold text-slate-300 transition hover:border-[#F5D66E]/40 hover:text-white disabled:opacity-40"
            >
              Set Out at Playhead
            </button>
          </div>

          {trimErr && (
            <div role="alert" className="flex items-start gap-1.5 rounded-xl border border-rose-400/30 bg-rose-500/10 p-2.5 text-xs text-rose-200">
              <AlertCircle size={14} className="mt-0.5 shrink-0" />
              <span>{trimErr}</span>
            </div>
          )}

          <div className="flex items-center justify-between rounded-xl border border-[#343434] bg-[#202020] px-3 py-2 text-xs">
            <span className="text-slate-400">Selected duration</span>
            <span className="font-mono font-bold text-[#F5D66E]">
              {formatTimestamp(selectedSeg?.duration || 0)}
            </span>
          </div>

          <div className="flex flex-wrap gap-2">
            <Button type="submit" className="flex-1 !px-3 !py-2 text-xs">
              <Check size={14} /> Apply timestamps
            </Button>
            <Button type="button" variant="ghost" onClick={onPreviewSelection} className="!px-3 !py-2 text-xs">
              <Play size={14} /> Preview
            </Button>
          </div>
        </form>

        {selectedSeg && onChangeSegmentSpeed && (
          <div className="space-y-2 rounded-xl border border-[#343434] bg-[#202020] p-3 text-xs">
            <div className="flex items-center justify-between">
              <span className="text-[11px] font-bold uppercase tracking-wider text-slate-300">
                {layouts.length > 1 ? `Clip ${selectedIdx + 1} Speed` : "Playback Speed"}
              </span>
              <span className="font-mono text-[11px] font-bold text-[#F5D66E]">
                {normalizeSegmentSpeed(selectedSeg.speed)}x
              </span>
            </div>
            <div className="grid grid-cols-4 gap-1.5" role="group" aria-label="Clip playback speed">
              {SPEED_PRESETS.map((spd) => {
                const active = Math.abs(normalizeSegmentSpeed(selectedSeg.speed) - spd) < 0.01;
                return (
                  <button
                    key={spd}
                    type="button"
                    onClick={() => onChangeSegmentSpeed(selectedSeg.id, spd)}
                    aria-pressed={active}
                    className={`rounded-lg border py-1.5 font-mono text-xs font-bold transition ${
                      active
                        ? "border-[#F5D66E] bg-[#F5D66E] text-[#080808]"
                        : "border-[#343434] bg-[#292929] text-slate-300 hover:border-[#F5D66E]/40 hover:text-white"
                    }`}
                  >
                    {spd}x
                  </button>
                );
              })}
            </div>
          </div>
        )}

        {layouts.length > 1 && selectedSeg && (
          <div className="space-y-3 rounded-xl border border-[#343434] bg-[#202020] p-3 text-xs">
            <div className="flex items-center justify-between">
              <span className="text-[11px] font-bold uppercase tracking-wider text-slate-300">
                Clip {selectedIdx + 1} Actions
              </span>
              <div className="flex items-center gap-1">
                <button
                  type="button"
                  disabled={selectedIdx <= 0}
                  onClick={() => {
                    const res = moveSegmentById(edl.segments, selectedSeg.id, -1);
                    onApplySegments(res.segments, selectedSeg.id);
                  }}
                  title="Move clip earlier"
                  aria-label="Move clip left"
                  className="rounded-lg border border-[#343434] bg-[#292929] p-1.5 text-slate-300 hover:text-white disabled:opacity-35"
                >
                  <ArrowLeft size={12} />
                </button>
                <button
                  type="button"
                  disabled={selectedIdx < 0 || selectedIdx >= layouts.length - 1}
                  onClick={() => {
                    const res = moveSegmentById(edl.segments, selectedSeg.id, 1);
                    onApplySegments(res.segments, selectedSeg.id);
                  }}
                  title="Move clip later"
                  aria-label="Move clip right"
                  className="rounded-lg border border-[#343434] bg-[#292929] p-1.5 text-slate-300 hover:text-white disabled:opacity-35"
                >
                  <ArrowRight size={12} />
                </button>
                <button
                  type="button"
                  onClick={() => {
                    const res = duplicateSegmentById(edl.segments, selectedSeg.id);
                    if (!res.error) onApplySegments(res.segments, res.createdId);
                  }}
                  title="Duplicate this clip"
                  aria-label="Duplicate clip"
                  className="rounded-lg border border-[#343434] bg-[#292929] p-1.5 text-slate-300 hover:border-[#F5D66E]/40 hover:text-[#F5D66E]"
                >
                  <Copy size={12} />
                </button>
                <button
                  type="button"
                  onClick={onDeleteSelected}
                  title="Delete this clip"
                  aria-label="Delete clip"
                  className="rounded-lg border border-[#343434] bg-[#292929] p-1.5 text-slate-300 hover:border-rose-400/50 hover:text-rose-300"
                >
                  <Trash2 size={12} />
                </button>
              </div>
            </div>

            {mediaInfo.hasAudio && (
              <div className="space-y-2 border-t border-[#2e2e2e] pt-2.5">
                <div className="flex items-center justify-between">
                  <span className="text-[11px] font-semibold text-slate-300">Clip Audio</span>
                  <button
                    type="button"
                    onClick={() =>
                      onApplySegments(
                        updateSegmentAudio(edl.segments, selectedSeg.id, { muted: !clipMuted }),
                        selectedSeg.id
                      )
                    }
                    className={`inline-flex items-center gap-1 rounded-lg border px-2 py-0.5 text-[11px] font-semibold transition ${
                      clipMuted
                        ? "border-rose-400/40 bg-rose-500/15 text-rose-200"
                        : "border-[#343434] bg-[#292929] text-slate-200 hover:border-[#F5D66E]/40"
                    }`}
                  >
                    {clipMuted ? <VolumeX size={11} /> : <Volume2 size={11} />}
                    {clipMuted ? "Clip Muted" : "Audio On"}
                  </button>
                </div>
                <div>
                  <div className="mb-1 flex justify-between text-[11px] text-slate-400">
                    <span>Clip Volume</span>
                    <span className="font-mono text-white">{Math.round(clipVolume * 100)}%</span>
                  </div>
                  <input
                    type="range"
                    min="0"
                    max="2"
                    step="0.05"
                    disabled={clipMuted}
                    value={clipVolume}
                    aria-label="Clip volume"
                    onChange={(e) =>
                      onApplySegments(
                        updateSegmentAudio(edl.segments, selectedSeg.id, { volume: Number(e.target.value) }),
                        selectedSeg.id
                      )
                    }
                    className="h-1.5 w-full accent-[#F5D66E] disabled:opacity-40"
                  />
                </div>
              </div>
            )}
          </div>
        )}

        <div className="border-t border-[#343434] pt-3">
          <button
            type="button"
            onClick={onResetTrim}
            className="inline-flex w-full items-center justify-center gap-1.5 rounded-xl border border-[#343434] bg-[#292929] px-3 py-2 text-xs font-semibold text-slate-300 transition hover:bg-white/10"
          >
            <RotateCcw size={13} /> Reset trim selection
          </button>
        </div>

        <div className="rounded-xl border border-[#343434] bg-white/[0.02] p-3">
          <div className="flex items-center justify-between gap-2">
            <span className="flex items-center gap-1.5 text-xs font-semibold text-slate-300">
              <Sparkles size={13} className="text-[#F5D66E]" /> Pause detection
            </span>
            <button
              type="button"
              onClick={onAnalyzeSilence}
              disabled={analyzingSilence || !mediaInfo.hasAudio}
              className="rounded-lg border border-[#F5D66E]/30 bg-[#F5D66E]/10 px-2 py-1 text-[11px] font-semibold text-[#F5D66E] hover:bg-[#F5D66E]/15 disabled:opacity-40"
            >
              {analyzingSilence ? "Scanning..." : "Scan pauses"}
            </button>
          </div>
          <p className="mt-1.5 text-[11px] text-slate-400">
            {!mediaInfo.hasAudio
              ? "No audio track detected for silence analysis."
              : silenceHint || "Optional local audio scan to spot long silent pauses (>= 1.5s)."}
          </p>
        </div>
      </div>
    );
  }

  if (activeTool === "split") {
    return (
      <div className="space-y-4">
        <div>
          <h3 className="text-sm font-extrabold uppercase tracking-wider text-slate-200">Split Clips</h3>
          <p className="mt-1 text-xs text-slate-400">
            Move the playhead to any cut point and split into independent segments.
          </p>
        </div>

        <div className="rounded-xl border border-[#343434] bg-[#202020] p-3 text-xs">
          <div className="flex justify-between">
            <span className="text-slate-400">Playhead position</span>
            <span className="font-mono font-bold text-white">{formatTimestamp(editedTime)}</span>
          </div>
          <div className="mt-1 flex justify-between">
            <span className="text-slate-400">Total edited length</span>
            <span className="font-mono text-[#F5D66E]">{formatTimestamp(editedDuration)}</span>
          </div>
        </div>

        <Button type="button" onClick={onSplitAtPlayhead} className="w-full !py-2.5 text-xs">
          <Scissors size={14} /> Split at Playhead (S)
        </Button>

        {selectedSeg && onChangeSegmentSpeed && (
          <div className="space-y-2 rounded-xl border border-[#343434] bg-[#202020] p-3 text-xs">
            <div className="flex items-center justify-between">
              <span className="text-[11px] font-bold uppercase tracking-wider text-slate-300">
                {layouts.length > 1 ? `Clip ${(selectedSeg.index ?? 0) + 1} Speed` : "Clip Speed"}
              </span>
              <span className="font-mono text-[11px] font-bold text-[#F5D66E]">
                {normalizeSegmentSpeed(selectedSeg.speed)}x
              </span>
            </div>
            <div className="grid grid-cols-4 gap-1.5" role="group" aria-label="Selected split clip speed">
              {SPEED_PRESETS.map((spd) => {
                const active = Math.abs(normalizeSegmentSpeed(selectedSeg.speed) - spd) < 0.01;
                return (
                  <button
                    key={spd}
                    type="button"
                    onClick={() => onChangeSegmentSpeed(selectedSeg.id, spd)}
                    aria-pressed={active}
                    className={`rounded-lg border py-1.5 font-mono text-xs font-bold transition ${
                      active
                        ? "border-[#F5D66E] bg-[#F5D66E] text-[#080808]"
                        : "border-[#343434] bg-[#292929] text-slate-300 hover:border-[#F5D66E]/40 hover:text-white"
                    }`}
                  >
                    {spd}x
                  </button>
                );
              })}
            </div>
          </div>
        )}

        <div className="space-y-1.5">
          <div className="text-[11px] font-bold uppercase tracking-wider text-slate-400">
            Timeline Segments ({layouts.length})
          </div>
          <div className="max-h-60 space-y-1.5 overflow-y-auto pr-1">
            {layouts.map((seg, i) => {
              const active = seg.id === selectedSegmentId;
              return (
                <div
                  key={seg.id}
                  className={`flex items-center justify-between gap-2 rounded-xl border px-2.5 py-2 text-xs transition ${
                    active
                      ? "border-[#F5D66E]/60 bg-[#F5D66E]/15 text-white"
                      : "border-[#343434] bg-[#202020] text-slate-300 hover:bg-white/[0.05]"
                  }`}
                >
                  <button
                    type="button"
                    onClick={() => {
                      onSelectSegment(seg.id);
                      onSeekEditedTime(seg.editedStart);
                    }}
                    className="min-w-0 flex-1 text-left"
                  >
                    <div className="flex items-center gap-1.5 font-bold">
                      <span>Clip {i + 1}</span>
                      <span className="font-mono text-[10px] font-semibold text-[#F5D66E]">
                        {formatTimestamp(seg.duration)}
                      </span>
                      {seg.speed !== 1 && (
                        <span className="rounded bg-[#F5D66E]/20 px-1 font-mono text-[10px] font-bold text-[#F5D66E]">
                          {seg.speed}x
                        </span>
                      )}
                    </div>
                    <div className="truncate font-mono text-[10px] text-slate-400">
                      {formatTimestamp(seg.sourceStart)} → {formatTimestamp(seg.sourceEnd)}
                    </div>
                  </button>
                  <div className="flex shrink-0 items-center gap-1">
                    <button
                      type="button"
                      onClick={() => {
                        onSelectSegment(seg.id);
                        onSeekEditedTime(seg.editedStart);
                        onSwitchTool?.("trim");
                      }}
                      title={`Trim Clip ${i + 1}`}
                      className="inline-flex items-center gap-1 rounded-lg border border-[#F5D66E]/35 bg-[#F5D66E]/15 px-2 py-1 text-[11px] font-semibold text-[#F5D66E] transition hover:bg-[#F5D66E]/25"
                    >
                      <SlidersHorizontal size={11} /> Trim
                    </button>
                    {layouts.length > 1 && (
                      <button
                        type="button"
                        onClick={() => {
                          const res = deleteSegmentById(edl.segments, seg.id);
                          if (!res.error) {
                            const nextSel = res.segments[Math.min(res.removedIndex, res.segments.length - 1)]?.id;
                            onApplySegments(res.segments, nextSel);
                          }
                        }}
                        title={`Delete Clip ${i + 1}`}
                        aria-label={`Delete Clip ${i + 1}`}
                        className="rounded-lg border border-[#343434] bg-[#292929] p-1 text-slate-400 transition hover:border-rose-400/50 hover:text-rose-300"
                      >
                        <Trash2 size={12} />
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      </div>
    );
  }

  if (activeTool === "delete") {
    return (
      <div className="space-y-4">
        <div>
          <h3 className="text-sm font-extrabold uppercase tracking-wider text-slate-200">Delete Segment</h3>
          <p className="mt-1 text-xs text-slate-400">
            Select any split clip and remove it. Remaining clips join automatically in order.
          </p>
        </div>

        {selectedSeg && (
          <div className="rounded-xl border border-[#343434] bg-[#202020] p-3 text-xs space-y-1.5">
            <div className="font-bold text-white">Selected: Clip {(selectedSeg.index ?? 0) + 1}</div>
            <div className="flex justify-between text-slate-400">
              <span>Source range</span>
              <span className="font-mono text-slate-200">
                {formatTimestamp(selectedSeg.sourceStart)} – {formatTimestamp(selectedSeg.sourceEnd)}
              </span>
            </div>
            <div className="flex justify-between text-slate-400">
              <span>Duration</span>
              <span className="font-mono text-[#F5D66E]">{formatTimestamp(selectedSeg.duration)}</span>
            </div>
          </div>
        )}

        <Button
          type="button"
          variant="danger"
          onClick={onDeleteSelected}
          disabled={edl.segments.length <= 1 || !selectedSeg}
          className="w-full !py-2.5 text-xs"
        >
          <Trash2 size={14} /> Delete Selected Segment
        </Button>

        {edl.segments.length <= 1 && (
          <p className="rounded-xl border border-amber-400/20 bg-amber-500/10 p-2.5 text-[11px] text-amber-200">
            Only 1 clip remains. Split the video first (min {MIN_SEGMENT_DURATION}s per clip) to delete a middle or end section.
          </p>
        )}
      </div>
    );
  }

  if (activeTool === "crop") {
    const c = edl.crop;
    const srcW = mediaInfo.width || 1280;
    const srcH = mediaInfo.height || 720;
    const cropPxW = Math.max(2, Math.round(c.width * srcW));
    const cropPxH = Math.max(2, Math.round(c.height * srcH));

    const selectAspect = (aspectObj) => {
      if (!aspectObj.ratio) {
        onUpdateCrop({
          ...c,
          enabled: aspectObj.id === "custom" ? true : c.enabled,
          aspect: aspectObj.id,
          outputWidth: cropPxW,
          outputHeight: cropPxH,
        });
        return;
      }
      const targetRatio = aspectObj.ratio;
      const srcRatio = srcW / srcH;
      let wNorm = 1;
      let hNorm = 1;
      if (srcRatio > targetRatio) {
        wNorm = targetRatio / srcRatio;
      } else {
        hNorm = srcRatio / targetRatio;
      }
      onUpdateCrop({
        ...c,
        enabled: true,
        aspect: aspectObj.id,
        x: Number(((1 - wNorm) / 2).toFixed(4)),
        y: Number(((1 - hNorm) / 2).toFixed(4)),
        width: Number(wNorm.toFixed(4)),
        height: Number(hNorm.toFixed(4)),
        outputWidth: Math.round(wNorm * srcW),
        outputHeight: Math.round(hNorm * srcH),
      });
    };

    const handleCustomDim = (axis, raw) => {
      const val = Math.max(64, Number(raw) || 64);
      const maxW = cropPxW;
      const maxH = cropPxH;
      const ratio = cropPxW / Math.max(1, cropPxH);

      let nextW = c.outputWidth || maxW;
      let nextH = c.outputHeight || maxH;
      if (axis === "w") {
        nextW = Math.min(maxW, val);
        if (c.lockAspect) nextH = Math.min(maxH, Math.max(64, Math.round(nextW / ratio)));
      } else {
        nextH = Math.min(maxH, val);
        if (c.lockAspect) nextW = Math.min(maxW, Math.max(64, Math.round(nextH * ratio)));
      }
      onUpdateCrop({
        ...c,
        enabled: true,
        aspect: "custom",
        outputWidth: nextW,
        outputHeight: nextH,
      });
    };

    return (
      <div className="space-y-4">
        <div className="flex items-center justify-between">
          <h3 className="text-sm font-extrabold uppercase tracking-wider text-slate-200 flex items-center gap-1.5">
            <Crop size={14} /> Crop & Resize
          </h3>
          <button
            type="button"
            onClick={() => onToggleCropBox(!showCropBox)}
            className={`rounded-lg border px-2 py-1 text-[11px] font-semibold transition ${
              showCropBox
                ? "border-[#F5D66E]/50 bg-[#F5D66E]/15 text-[#F5D66E]"
                : "border-[#343434] bg-[#292929] text-slate-300"
            }`}
          >
            {showCropBox ? "Preview Cropped" : "Edit Crop Box"}
          </button>
        </div>

        <p className="text-xs text-slate-400">
          {showCropBox
            ? "Drag the frame or corner handle on the video to crop."
            : "Showing cropped result. Switch to Edit Crop Box to adjust."}
        </p>

        <div className="grid grid-cols-3 gap-1.5">
          {CROP_ASPECTS.map((a) => {
            const active = c.aspect === a.id && (c.enabled || a.id === "free");
            return (
              <button
                key={a.id}
                type="button"
                onClick={() => selectAspect(a)}
                className={`rounded-xl border px-2.5 py-2 text-xs font-bold transition ${
                  active
                    ? "border-[#F5D66E] bg-[#F5D66E]/15 text-white"
                    : "border-[#343434] bg-[#202020] text-slate-300 hover:bg-white/[0.08]"
                }`}
              >
                {a.label}
              </button>
            );
          })}
        </div>

        <div className="rounded-xl border border-[#343434] bg-[#202020] p-3 text-xs space-y-2">
          <div className="flex justify-between">
            <span className="text-slate-400">Crop area</span>
            <span className="font-mono font-bold text-[#F5D66E]">{cropPxW}×{cropPxH}</span>
          </div>

          {c.aspect === "custom" && (
            <div className="space-y-2 pt-1 border-t border-[#343434]">
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="mb-1 block text-[10px] text-slate-400">Width (max {cropPxW})</label>
                  <input
                    type="number"
                    min={64}
                    max={cropPxW}
                    value={c.outputWidth || cropPxW}
                    onChange={(e) => handleCustomDim("w", e.target.value)}
                    className="w-full rounded-lg border border-[#343434] bg-[#292929] px-2.5 py-1.5 font-mono text-xs text-white"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-[10px] text-slate-400">Height (max {cropPxH})</label>
                  <input
                    type="number"
                    min={64}
                    max={cropPxH}
                    value={c.outputHeight || cropPxH}
                    onChange={(e) => handleCustomDim("h", e.target.value)}
                    className="w-full rounded-lg border border-[#343434] bg-[#292929] px-2.5 py-1.5 font-mono text-xs text-white"
                  />
                </div>
              </div>
              <label className="flex items-center gap-2 text-[11px] text-slate-300">
                <input
                  type="checkbox"
                  checked={Boolean(c.lockAspect)}
                  onChange={(e) => onUpdateCrop({ ...c, lockAspect: e.target.checked })}
                  className="accent-[#F5D66E]"
                />
                Maintain aspect ratio (no upscaling)
              </label>
            </div>
          )}
        </div>

        <button
          type="button"
          onClick={onResetCrop}
          className="inline-flex w-full items-center justify-center gap-1.5 rounded-xl border border-[#343434] bg-[#292929] px-3 py-2 text-xs font-semibold text-slate-300 hover:bg-white/10"
        >
          <RotateCcw size={13} /> Reset crop
        </button>
      </div>
    );
  }

  if (activeTool === "audio") {
    const a = edl.audio;
    const extra = a.extraTrack || null;
    const handlePickAudio = async (e) => {
      const file = e.target.files?.[0];
      if (!file) return;
      if (extra?.url) URL.revokeObjectURL(extra.url);
      const url = URL.createObjectURL(file);
      e.target.value = "";
      const meta = await probeAudioFile(file).catch(() => ({ duration: 0, peaks: [] }));
      onUpdateAudio({
        ...a,
        extraTrack: {
          name: file.name,
          url,
          file,
          volume: 1,
          startAt: 0,
          loop: false,
          duration: meta.duration || 0,
          peaks: meta.peaks || [],
        },
      });
    };
    const removeExtraAudio = () => {
      if (extra?.url) URL.revokeObjectURL(extra.url);
      onUpdateAudio({ ...a, extraTrack: null });
    };
    return (
      <div className="space-y-4">
        <h3 className="text-sm font-extrabold uppercase tracking-wider text-slate-200 flex items-center gap-1.5">
          <Volume2 size={14} /> Audio Controls
        </h3>

        {mediaInfo.hasAudio ? (
          <div className="flex items-center justify-between rounded-xl border border-sky-400/25 bg-sky-500/10 px-2.5 py-2 text-[11px] text-sky-200">
            <span>Original video audio extracted</span>
            {mediaInfo.audioPeaks?.length > 0 && (
              <span className="font-mono text-[10px] text-sky-300/80">Waveform ready</span>
            )}
          </div>
        ) : (
          <div className="rounded-xl border border-amber-400/25 bg-amber-500/10 p-2.5 text-[11px] text-amber-200">
            {extra
              ? "Source video has no audio track — playing your added audio track."
              : "This recording has no detected audio track. You can add background audio or voiceover below."}
          </div>
        )}

        <div className="space-y-3 rounded-xl border border-[#343434] bg-[#202020] p-3">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-slate-200">Mute audio track</span>
            <button
              type="button"
              onClick={() => onUpdateAudio({ ...a, muted: !a.muted })}
              aria-pressed={a.muted}
              className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1 text-xs font-bold transition ${
                a.muted
                  ? "border-rose-400/50 bg-rose-500/20 text-rose-200"
                  : "border-[#343434] bg-[#292929] text-slate-300"
              }`}
            >
              {a.muted ? <><VolumeX size={13} /> Muted</> : <><Volume2 size={13} /> Active</>}
            </button>
          </div>

          <div>
            <div className="mb-1 flex justify-between text-xs">
              <span className="text-slate-400">Volume</span>
              <span className="font-mono font-bold text-[#F5D66E]">{Math.round(a.volume * 100)}%</span>
            </div>
            <input
              type="range"
              min="0"
              max="2"
              step="0.05"
              disabled={a.muted}
              value={a.volume}
              onChange={(e) => onUpdateAudio({ ...a, volume: Number(e.target.value) })}
              className="w-full accent-[#F5D66E] disabled:opacity-40"
            />
          </div>

          <div>
            <div className="mb-1 flex justify-between text-xs">
              <span className="text-slate-400">Fade in</span>
              <span className="font-mono font-bold text-slate-200">{Number(a.fadeIn).toFixed(1)}s</span>
            </div>
            <input
              type="range"
              min="0"
              max={Math.min(5, Math.max(0.5, editedDuration / 2)).toFixed(1)}
              step="0.1"
              disabled={a.muted}
              value={a.fadeIn}
              onChange={(e) => onUpdateAudio({ ...a, fadeIn: Number(e.target.value) })}
              className="w-full accent-[#F5D66E] disabled:opacity-40"
            />
          </div>

          <div>
            <div className="mb-1 flex justify-between text-xs">
              <span className="text-slate-400">Fade out</span>
              <span className="font-mono font-bold text-slate-200">{Number(a.fadeOut).toFixed(1)}s</span>
            </div>
            <input
              type="range"
              min="0"
              max={Math.min(5, Math.max(0.5, editedDuration / 2)).toFixed(1)}
              step="0.1"
              disabled={a.muted}
              value={a.fadeOut}
              onChange={(e) => onUpdateAudio({ ...a, fadeOut: Number(e.target.value) })}
              className="w-full accent-[#F5D66E] disabled:opacity-40"
            />
          </div>
        </div>

        <div className="space-y-3 rounded-xl border border-[#343434] bg-[#202020] p-3">
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold text-slate-200">Add audio from device</span>
            <label className="cursor-pointer rounded-lg bg-[#F5D66E] px-2.5 py-1 text-[11px] font-bold text-[#080808] hover:bg-[#e8c658]">
              {extra ? "Replace" : "Choose File"}
              <input type="file" accept="audio/*" onChange={handlePickAudio} className="hidden" />
            </label>
          </div>
          {extra ? (
            <div className="space-y-2.5 pt-1 border-t border-white/10">
              <div className="flex items-center justify-between gap-2 text-xs">
                <div className="min-w-0">
                  <div className="truncate font-medium text-slate-200" title={extra.name}>{extra.name}</div>
                  {extra.duration > 0 && (
                    <div className="font-mono text-[10px] text-[#F5D66E]">
                      Length {formatTimestamp(extra.duration)}
                    </div>
                  )}
                </div>
                <button type="button" onClick={removeExtraAudio} className="shrink-0 text-rose-400 hover:text-rose-300" title="Remove added audio">
                  <Trash2 size={13} />
                </button>
              </div>
              <div>
                <div className="mb-1 flex justify-between text-xs">
                  <span className="text-slate-400">Added audio volume</span>
                  <span className="font-mono font-bold text-[#F5D66E]">{Math.round((extra.volume ?? 1) * 100)}%</span>
                </div>
                <input
                  type="range"
                  min="0"
                  max="2"
                  step="0.05"
                  value={extra.volume ?? 1}
                  onChange={(e) => onUpdateAudio({ ...a, extraTrack: { ...extra, volume: Number(e.target.value) } })}
                  className="w-full accent-[#F5D66E]"
                />
              </div>
              <div>
                <div className="mb-1 flex justify-between text-xs">
                  <span className="text-slate-400">Start at</span>
                  <span className="font-mono font-bold text-slate-200">{Number(extra.startAt || 0).toFixed(1)}s</span>
                </div>
                <input
                  type="range"
                  min="0"
                  max={Math.max(0, editedDuration - 0.1).toFixed(1)}
                  step="0.1"
                  value={extra.startAt || 0}
                  onChange={(e) => onUpdateAudio({ ...a, extraTrack: { ...extra, startAt: Number(e.target.value) } })}
                  className="w-full accent-[#F5D66E]"
                />
              </div>
              <label className="flex items-center justify-between text-xs text-slate-300 cursor-pointer">
                <span>Loop added audio</span>
                <input
                  type="checkbox"
                  checked={Boolean(extra.loop)}
                  onChange={(e) => onUpdateAudio({ ...a, extraTrack: { ...extra, loop: e.target.checked } })}
                  className="accent-[#F5D66E]"
                />
              </label>
            </div>
          ) : (
            <p className="text-[11px] text-slate-400">Add background music or voiceover (MP3, WAV, M4A, OGG) from your computer.</p>
          )}
        </div>

        <div className="flex gap-2">
          <Button type="button" variant="ghost" onClick={onPreviewSelection} className="flex-1 !py-2 text-xs">
            <Play size={13} /> Preview Audio
          </Button>
          <button
            type="button"
            onClick={() => onUpdateAudio({ volume: 1, muted: false, fadeIn: 0, fadeOut: 0 })}
            className="rounded-xl border border-[#343434] bg-[#292929] px-3 py-2 text-xs font-semibold text-slate-300 hover:bg-white/10"
          >
            Reset
          </button>
        </div>
      </div>
    );
  }

  if (activeTool === "text") {
    const texts = edl.textOverlays || [];
    const current = texts.find((t) => t.id === selectedTextId) || texts[0];

    const addText = () => {
      const start = Number(Math.max(0, Math.min(editedDuration - 0.5, editedTime)).toFixed(2));
      const end = Number(Math.min(editedDuration, start + 4).toFixed(2));
      const item = {
        id: nextId("txt"),
        text: "Title or annotation",
        x: 0.5,
        y: 0.82,
        fontSize: 34,
        color: "#ffffff",
        bgColor: "#0b1026",
        bgOpacity: 0.72,
        startTime: start,
        endTime: Math.max(start + 0.3, end),
      };
      onUpdateTextOverlays([...texts, item]);
      onSelectText(item.id);
    };

    const patchCurrent = (patch) => {
      if (!current) return;
      onUpdateTextOverlays(texts.map((t) => (t.id === current.id ? { ...t, ...patch } : t)));
    };

    return (
      <div className="space-y-3">
        <div className="flex items-center justify-between">
          <h3 className="text-sm font-extrabold uppercase tracking-wider text-slate-200 flex items-center gap-1.5">
            <Type size={14} /> Text Overlays
          </h3>
          <button
            type="button"
            onClick={addText}
            className="inline-flex items-center gap-1 rounded-lg bg-[#F5D66E] px-2.5 py-1 text-xs font-bold text-[#080808] hover:bg-[#e8c658]"
          >
            <Plus size={13} /> Add text
          </button>
        </div>

        {texts.length === 0 ? (
          <p className="rounded-xl border border-[#343434] bg-[#202020] p-3 text-xs text-slate-400">
            Add introductory titles or callout annotations. You can drag text directly on the preview.
          </p>
        ) : (
          <>
            <div className="flex flex-wrap gap-1.5">
              {texts.map((t, i) => (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => {
                    onSelectText(t.id);
                    onSeekEditedTime(t.startTime);
                  }}
                  className={`rounded-lg border px-2 py-1 text-[11px] font-semibold ${
                    current?.id === t.id
                      ? "border-[#F5D66E] bg-[#F5D66E]/15 text-white"
                      : "border-[#343434] bg-[#292929] text-slate-300"
                  }`}
                >
                  #{i + 1} {t.text.slice(0, 12) || "Text"}
                </button>
              ))}
            </div>

            {current && (
              <div className="space-y-2.5 rounded-xl border border-[#343434] bg-[#202020] p-3 text-xs">
                <div>
                  <label className="mb-1 block text-[11px] font-semibold text-slate-300">Text content</label>
                  <textarea
                    rows={2}
                    value={current.text}
                    onChange={(e) => patchCurrent({ text: e.target.value })}
                    className="w-full rounded-lg border border-[#343434] bg-[#292929] px-2.5 py-1.5 text-xs text-white outline-none focus:border-[#F5D66E]"
                  />
                </div>

                <div className="grid grid-cols-3 gap-2">
                  <div>
                    <label className="mb-1 block text-[10px] text-slate-400">Size ({current.fontSize}px)</label>
                    <input
                      type="range"
                      min="16"
                      max="72"
                      value={current.fontSize}
                      onChange={(e) => patchCurrent({ fontSize: Number(e.target.value) })}
                      className="w-full accent-[#F5D66E]"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-[10px] text-slate-400">Text color</label>
                    <input
                      type="color"
                      value={current.color}
                      onChange={(e) => patchCurrent({ color: e.target.value })}
                      className="h-7 w-full cursor-pointer rounded bg-transparent"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-[10px] text-slate-400">Bg color</label>
                    <input
                      type="color"
                      value={current.bgColor}
                      onChange={(e) => patchCurrent({ bgColor: e.target.value })}
                      className="h-7 w-full cursor-pointer rounded bg-transparent"
                    />
                  </div>
                </div>

                <div>
                  <div className="mb-1 flex justify-between text-[10px] text-slate-400">
                    <span>Background opacity</span>
                    <span>{Math.round(current.bgOpacity * 100)}%</span>
                  </div>
                  <input
                    type="range"
                    min="0"
                    max="1"
                    step="0.05"
                    value={current.bgOpacity}
                    onChange={(e) => patchCurrent({ bgOpacity: Number(e.target.value) })}
                    className="w-full accent-[#F5D66E]"
                  />
                </div>

                <div className="grid grid-cols-3 gap-1.5">
                  {[
                    { label: "Top", x: 0.5, y: 0.16 },
                    { label: "Center", x: 0.5, y: 0.5 },
                    { label: "Bottom", x: 0.5, y: 0.84 },
                  ].map((pos) => (
                    <button
                      key={pos.label}
                      type="button"
                      onClick={() => patchCurrent({ x: pos.x, y: pos.y })}
                      className="rounded-lg border border-[#343434] bg-[#292929] py-1 text-[10px] font-semibold text-slate-300 hover:bg-white/10"
                    >
                      {pos.label}
                    </button>
                  ))}
                </div>

                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <label className="mb-1 block text-[10px] text-slate-400">Start (s)</label>
                    <input
                      type="number"
                      step="0.1"
                      min="0"
                      max={Math.max(0, current.endTime - 0.1)}
                      value={current.startTime}
                      onChange={(e) => {
                        const v = Math.max(0, Math.min(current.endTime - 0.1, Number(e.target.value) || 0));
                        patchCurrent({ startTime: Number(v.toFixed(2)) });
                      }}
                      className="w-full rounded-lg border border-[#343434] bg-[#292929] px-2 py-1 font-mono text-xs text-white"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-[10px] text-slate-400">End (s)</label>
                    <input
                      type="number"
                      step="0.1"
                      min={current.startTime + 0.1}
                      max={editedDuration}
                      value={current.endTime}
                      onChange={(e) => {
                        const v = Math.min(editedDuration, Math.max(current.startTime + 0.1, Number(e.target.value) || 0.2));
                        patchCurrent({ endTime: Number(v.toFixed(2)) });
                      }}
                      className="w-full rounded-lg border border-[#343434] bg-[#292929] px-2 py-1 font-mono text-xs text-white"
                    />
                  </div>
                </div>

                <button
                  type="button"
                  onClick={() => {
                    const remaining = texts.filter((t) => t.id !== current.id);
                    onUpdateTextOverlays(remaining);
                    onSelectText(remaining[0]?.id || null);
                  }}
                  className="inline-flex w-full items-center justify-center gap-1 rounded-lg border border-rose-400/30 bg-rose-500/10 py-1.5 text-[11px] font-bold text-rose-200 hover:bg-rose-500/20"
                >
                  <Trash2 size={12} /> Remove Text Overlay
                </button>
              </div>
            )}
          </>
        )}
      </div>
    );
  }

  if (activeTool === "blur") {
    const blurs = edl.blurRegions || [];
    const current = blurs.find((b) => b.id === selectedBlurId) || blurs[0];

    const addBlur = () => {
      const item = {
        id: nextId("blur"),
        mode: "blur",
        x: 0.3,
        y: 0.3,
        width: 0.3,
        height: 0.2,
        intensity: 16,
        startTime: 0,
        endTime: Number(editedDuration.toFixed(2)),
      };
      onUpdateBlurRegions([...blurs, item]);
      onSelectBlur(item.id);
    };

    const patchCurrent = (patch) => {
      if (!current) return;
      onUpdateBlurRegions(blurs.map((b) => (b.id === current.id ? { ...b, ...patch } : b)));
    };

    return (
      <div className="space-y-3">
        <div className="flex items-center justify-between">
          <h3 className="text-sm font-extrabold uppercase tracking-wider text-slate-200 flex items-center gap-1.5">
            <Droplets size={14} /> Privacy Blur
          </h3>
          <button
            type="button"
            onClick={addBlur}
            className="inline-flex items-center gap-1 rounded-lg bg-[#F5D66E] px-2.5 py-1 text-xs font-bold text-[#080808] hover:bg-[#e8c658]"
          >
            <Plus size={13} /> Add box
          </button>
        </div>

        <p className="text-[11px] text-slate-400">
          Draw a rectangle directly on the video preview or click Add box. Effects are baked into the exported video.
        </p>

        {blurs.length > 0 && (
          <>
            <div className="flex flex-wrap gap-1.5">
              {blurs.map((b, i) => (
                <button
                  key={b.id}
                  type="button"
                  onClick={() => {
                    onSelectBlur(b.id);
                    onSeekEditedTime(b.startTime);
                  }}
                  className={`rounded-lg border px-2 py-1 text-[11px] font-semibold ${
                    current?.id === b.id
                      ? "border-[#F5D66E] bg-[#F5D66E]/15 text-white"
                      : "border-[#343434] bg-[#292929] text-slate-300"
                  }`}
                >
                  {b.mode === "pixelate" ? "Pixel" : "Blur"} #{i + 1}
                </button>
              ))}
            </div>

            {current && (
              <div className="space-y-2.5 rounded-xl border border-[#343434] bg-[#202020] p-3 text-xs">
                <div className="grid grid-cols-2 gap-1.5">
                  {[
                    { id: "blur", label: "Gaussian Blur" },
                    { id: "pixelate", label: "Pixelate" },
                  ].map((m) => (
                    <button
                      key={m.id}
                      type="button"
                      onClick={() => patchCurrent({ mode: m.id })}
                      className={`rounded-lg border py-1.5 text-[11px] font-bold ${
                        current.mode === m.id
                          ? "border-[#F5D66E] bg-[#F5D66E]/15 text-white"
                          : "border-[#343434] bg-[#292929] text-slate-300"
                      }`}
                    >
                      {m.label}
                    </button>
                  ))}
                </div>

                <div>
                  <div className="mb-1 flex justify-between text-[10px] text-slate-400">
                    <span>Intensity</span>
                    <span>{current.intensity}</span>
                  </div>
                  <input
                    type="range"
                    min="4"
                    max="36"
                    value={current.intensity}
                    onChange={(e) => patchCurrent({ intensity: Number(e.target.value) })}
                    className="w-full accent-[#F5D66E]"
                  />
                </div>

                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <label className="mb-1 block text-[10px] text-slate-400">Start (s)</label>
                    <input
                      type="number"
                      step="0.1"
                      min="0"
                      max={Math.max(0, current.endTime - 0.1)}
                      value={current.startTime}
                      onChange={(e) => {
                        const v = Math.max(0, Math.min(current.endTime - 0.1, Number(e.target.value) || 0));
                        patchCurrent({ startTime: Number(v.toFixed(2)) });
                      }}
                      className="w-full rounded-lg border border-[#343434] bg-[#292929] px-2 py-1 font-mono text-xs text-white"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-[10px] text-slate-400">End (s)</label>
                    <input
                      type="number"
                      step="0.1"
                      min={current.startTime + 0.1}
                      max={editedDuration}
                      value={current.endTime}
                      onChange={(e) => {
                        const v = Math.min(editedDuration, Math.max(current.startTime + 0.1, Number(e.target.value) || 0.2));
                        patchCurrent({ endTime: Number(v.toFixed(2)) });
                      }}
                      className="w-full rounded-lg border border-[#343434] bg-[#292929] px-2 py-1 font-mono text-xs text-white"
                    />
                  </div>
                </div>

                <button
                  type="button"
                  onClick={() => {
                    const remaining = blurs.filter((b) => b.id !== current.id);
                    onUpdateBlurRegions(remaining);
                    onSelectBlur(remaining[0]?.id || null);
                  }}
                  className="inline-flex w-full items-center justify-center gap-1 rounded-lg border border-rose-400/30 bg-rose-500/10 py-1.5 text-[11px] font-bold text-rose-200 hover:bg-rose-500/20"
                >
                  <Trash2 size={12} /> Remove Region
                </button>
              </div>
            )}
          </>
        )}
      </div>
    );
  }

  if (activeTool === "cursor") {
    const hasCursorData = Boolean(mediaInfo?.cursorEvents?.length);
    const ch = edl.cursorHighlight;
    return (
      <div className="space-y-3">
        <h3 className="text-sm font-extrabold uppercase tracking-wider text-slate-200 flex items-center gap-1.5">
          <MousePointer size={14} /> Cursor Highlight
        </h3>
        {!hasCursorData ? (
          <p className="rounded-xl border border-[#343434] bg-[#202020] p-3 text-xs text-slate-400">
            Cursor tracking coordinates were not captured by browser <code className="text-slate-300">getDisplayMedia</code> for this recording. Cursor highlights are automatically enabled when a recording includes cursor telemetry.
          </p>
        ) : (
          <div className="space-y-3 rounded-xl border border-[#343434] bg-[#202020] p-3 text-xs">
            <label className="flex items-center justify-between font-semibold text-slate-200">
              <span>Highlight cursor</span>
              <input
                type="checkbox"
                checked={ch.enabled}
                onChange={(e) => onUpdateCursorHighlight({ ...ch, enabled: e.target.checked })}
                className="accent-[#F5D66E]"
              />
            </label>
            <label className="flex items-center justify-between text-slate-300">
              <span>Click indicator rings</span>
              <input
                type="checkbox"
                checked={ch.clickRings}
                onChange={(e) => onUpdateCursorHighlight({ ...ch, clickRings: e.target.checked })}
                className="accent-[#F5D66E]"
              />
            </label>
            <div>
              <div className="mb-1 flex justify-between text-[10px] text-slate-400">
                <span>Radius</span>
                <span>{ch.radius}px</span>
              </div>
              <input
                type="range"
                min="12"
                max="48"
                value={ch.radius}
                onChange={(e) => onUpdateCursorHighlight({ ...ch, radius: Number(e.target.value) })}
                className="w-full accent-[#F5D66E]"
              />
            </div>
          </div>
        )}
      </div>
    );
  }

  return null;
}
