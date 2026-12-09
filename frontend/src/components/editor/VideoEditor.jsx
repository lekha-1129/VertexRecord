import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import toast from "react-hot-toast";
import {
  ArrowLeft,
  Crop,
  Download,
  Droplets,
  Film,
  Loader2,
  Maximize,
  Minimize,
  MousePointer,
  Pause,
  Play,
  Redo2,
  RotateCcw,
  Scissors,
  SlidersHorizontal,
  Trash2,
  Type,
  Undo2,
  Volume2,
  VolumeX,
} from "lucide-react";
import { fmtBytes } from "../../constants";
import {
  createHistory,
  createInitialEdl,
  deleteSegmentById,
  editedTimeToSource,
  formatTimestamp,
  getEditedDuration,
  getSegmentLayouts,
  pushHistory,
  redoHistory,
  splitSegmentAt,
  undoHistory,
} from "../../editor/edl";
import { computeExportDimensions } from "../../editor/exportEngine";
import {
  detectSilenceIntervals,
  generateTimelineThumbnails,
  probeVideoBlob,
  seekVideo,
} from "../../editor/mediaProbe";
import { renderCompositeFrame } from "../../editor/renderFrame";
import { Button } from "../ui";
import ExportModal from "./ExportModal";
import PreviewOverlays from "./PreviewOverlays";
import Timeline from "./Timeline";
import ToolPanels from "./ToolPanels";

const SIDEBAR_TOOLS = [
  { id: "trim", label: "Trim", icon: SlidersHorizontal },
  { id: "split", label: "Split", icon: Scissors },
  { id: "delete", label: "Delete", icon: Trash2 },
  { id: "crop", label: "Crop", icon: Crop },
  { id: "audio", label: "Audio", icon: Volume2 },
  { id: "text", label: "Text", icon: Type },
  { id: "blur", label: "Blur", icon: Droplets },
];

export default function VideoEditor({
  recording, // { blob, url, duration, width, height, quality, fps, title, cursorEvents }
  onBack,
  onSavedToLibrary,
}) {
  const [title, setTitle] = useState(
    () => recording?.title || `Recording ${new Date().toISOString().slice(0, 16).replace("T", " ")}`
  );
  const [mediaInfo, setMediaInfo] = useState(null);
  const [loadingMedia, setLoadingMedia] = useState(true);
  const [sourceUrl, setSourceUrl] = useState("");
  const [thumbnails, setThumbnails] = useState([]);

  const [history, setHistory] = useState(() => createHistory(createInitialEdl(recording)));
  const edl = history.present;
  const [draftSegments, setDraftSegments] = useState(null);
  const [draftCrop, setDraftCrop] = useState(null);
  const [draftTexts, setDraftTexts] = useState(null);
  const [draftBlurs, setDraftBlurs] = useState(null);
  const draftCropRef = useRef(null);
  const draftTextsRef = useRef(null);
  const draftBlursRef = useRef(null);

  const activeSegments = draftSegments || edl.segments;
  const activeEdl = useMemo(
    () => ({
      ...edl,
      segments: draftSegments || edl.segments,
      crop: draftCrop || edl.crop,
      textOverlays: draftTexts || edl.textOverlays,
      blurRegions: draftBlurs || edl.blurRegions,
    }),
    [edl, draftSegments, draftCrop, draftTexts, draftBlurs]
  );

  const [activeTool, setActiveTool] = useState("trim");
  const [selectedSegmentId, setSelectedSegmentId] = useState("seg-initial");
  const [showCropBox, setShowCropBox] = useState(true);
  const [selectedTextId, setSelectedTextId] = useState(null);
  const [selectedBlurId, setSelectedBlurId] = useState(null);
  const [editedTime, setEditedTime] = useState(0);
  const [isPlaying, setIsPlaying] = useState(false);
  const [previewVolume, setPreviewVolume] = useState(1);
  const [previewMuted, setPreviewMuted] = useState(false);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [zoom, setZoom] = useState(1);
  const [exportOpen, setExportOpen] = useState(false);

  const [silenceHint, setSilenceHint] = useState("");
  const [analyzingSilence, setAnalyzingSilence] = useState(false);

  const videoRef = useRef(null);
  const canvasRef = useRef(null);
  const previewStageRef = useRef(null);
  const audioCtxRef = useRef(null);
  const gainNodeRef = useRef(null);
  const mediaSourceConnectedRef = useRef(false);
  const rafRef = useRef(null);
  const isPlayingRef = useRef(false);
  const segIndexRef = useRef(0);
  const seekingRef = useRef(false);

  const isEditingCropBounds = activeTool === "crop" && showCropBox;
  const editedDuration = useMemo(() => getEditedDuration(activeSegments), [activeSegments]);
  const previewDims = useMemo(() => {
    const srcW = mediaInfo?.width || recording?.width || 1280;
    const srcH = mediaInfo?.height || recording?.height || 720;
    if (isEditingCropBounds) {
      return computeExportDimensions(srcW, srcH, null, "original");
    }
    return computeExportDimensions(srcW, srcH, activeEdl.crop, "original");
  }, [mediaInfo?.width, mediaInfo?.height, recording?.width, recording?.height, activeEdl.crop, isEditingCropBounds]);

  // Warn before closing tab with active edits
  useEffect(() => {
    if (history.past.length === 0) return;
    const warn = (e) => {
      e.preventDefault();
      e.returnValue = "";
    };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [history.past.length]);

  // Probe recording blob metadata and generate timeline thumbnails
  useEffect(() => {
    if (!recording?.blob) return;
    let alive = true;
    const thumbCtrl = new AbortController();
    const objUrl = URL.createObjectURL(recording.blob);
    setSourceUrl(objUrl);
    setLoadingMedia(true);

    probeVideoBlob(recording.blob, recording)
      .then((info) => {
        if (!alive) return;
        setMediaInfo(info);
        const init = createInitialEdl(info);
        setHistory(createHistory(init));
        setSelectedSegmentId(init.segments[0].id);
        setLoadingMedia(false);

        generateTimelineThumbnails(recording.blob, info.duration, 10, thumbCtrl.signal).then(
          (thumbs) => {
            if (alive) setThumbnails(thumbs);
          }
        );
      })
      .catch((err) => {
        if (!alive) return;
        toast.error(err?.message || "Failed to load recording into editor");
        setLoadingMedia(false);
      });

    return () => {
      alive = false;
      thumbCtrl.abort();
      URL.revokeObjectURL(objUrl);
    };
  }, [recording?.blob]);

  // Clean up AudioContext on unmount
  useEffect(() => {
    return () => {
      cancelAnimationFrame(rafRef.current);
      if (audioCtxRef.current) {
        audioCtxRef.current.close().catch(() => {});
      }
    };
  }, []);

  // Fullscreen listener
  useEffect(() => {
    const onFs = () => setIsFullscreen(Boolean(document.fullscreenElement));
    document.addEventListener("fullscreenchange", onFs);
    return () => document.removeEventListener("fullscreenchange", onFs);
  }, []);

  const ensureAudioGraph = useCallback(() => {
    const video = videoRef.current;
    if (!video || mediaSourceConnectedRef.current) return;
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    try {
      const ctx = new AC();
      const src = ctx.createMediaElementSource(video);
      const gain = ctx.createGain();
      src.connect(gain);
      gain.connect(ctx.destination);
      audioCtxRef.current = ctx;
      gainNodeRef.current = gain;
      mediaSourceConnectedRef.current = true;
    } catch {
      // Fallback to native <video> volume if MediaElementSource fails
    }
  }, []);

  const updateLiveAudioGain = useCallback(
    (tEdited) => {
      const video = videoRef.current;
      const effMuted = previewMuted || activeEdl.audio.muted;
      const baseVol = effMuted
        ? 0
        : Math.max(0, Math.min(2, previewVolume * (activeEdl.audio.volume ?? 1)));

      let gain = baseVol;
      const dur = Math.max(0.01, editedDuration);
      let fadeIn = Math.max(0, Number(activeEdl.audio.fadeIn) || 0);
      let fadeOut = Math.max(0, Number(activeEdl.audio.fadeOut) || 0);
      if (fadeIn + fadeOut > dur) {
        const ratio = dur / (fadeIn + fadeOut);
        fadeIn *= ratio;
        fadeOut *= ratio;
      }
      if (fadeIn > 0.01 && tEdited < fadeIn) {
        gain *= tEdited / fadeIn;
      }
      if (fadeOut > 0.01 && tEdited > dur - fadeOut) {
        gain *= Math.max(0, (dur - tEdited) / fadeOut);
      }

      if (gainNodeRef.current && audioCtxRef.current) {
        gainNodeRef.current.gain.setValueAtTime(Math.max(0, gain), audioCtxRef.current.currentTime);
        if (video) video.muted = false;
      } else if (video) {
        video.muted = effMuted;
        video.volume = Math.max(0, Math.min(1, gain));
      }
    },
    [previewMuted, previewVolume, activeEdl.audio, editedDuration]
  );

  const drawCurrentFrame = useCallback(
    (tEdited, tSource) => {
      const video = videoRef.current;
      const canvas = canvasRef.current;
      if (!video || !canvas || video.readyState < 2) return;
      const ctx = canvas.getContext("2d", { alpha: false });
      renderCompositeFrame({
        ctx,
        source: video,
        srcWidth: video.videoWidth || mediaInfo?.width || 1280,
        srcHeight: video.videoHeight || mediaInfo?.height || 720,
        outWidth: canvas.width,
        outHeight: canvas.height,
        edl: activeEdl,
        editedTime: tEdited,
        sourceTime: tSource,
        cursorEvents: mediaInfo?.cursorEvents,
        skipCrop: isEditingCropBounds,
      });
    },
    [activeEdl, mediaInfo, isEditingCropBounds]
  );

  const seekToEditedTime = useCallback(
    async (targetEditedTime) => {
      const video = videoRef.current;
      const mapped = editedTimeToSource(activeSegments, targetEditedTime);
      setEditedTime(mapped.clampedEditedTime);
      segIndexRef.current = Math.max(0, mapped.segmentIndex);
      if (!video || !sourceUrl) return;
      seekingRef.current = true;
      try {
        await seekVideo(video, mapped.sourceTime);
        drawCurrentFrame(mapped.clampedEditedTime, mapped.sourceTime);
      } finally {
        seekingRef.current = false;
      }
    },
    [activeSegments, sourceUrl, drawCurrentFrame]
  );

  // Redraw when EDL or canvas dimensions change while paused
  useEffect(() => {
    if (loadingMedia || isPlayingRef.current) return;
    const mapped = editedTimeToSource(activeSegments, editedTime);
    if (videoRef.current && videoRef.current.readyState >= 2) {
      if (Math.abs(videoRef.current.currentTime - mapped.sourceTime) > 0.04) {
        seekToEditedTime(mapped.clampedEditedTime);
      } else {
        drawCurrentFrame(mapped.clampedEditedTime, mapped.sourceTime);
      }
    }
  }, [activeEdl, previewDims.width, previewDims.height, loadingMedia]);

  const stopPlayback = useCallback(() => {
    isPlayingRef.current = false;
    setIsPlaying(false);
    cancelAnimationFrame(rafRef.current);
    videoRef.current?.pause();
  }, []);

  const startPlayback = useCallback(
    async (fromEditedTime) => {
      const video = videoRef.current;
      if (!video || !activeSegments.length) return;

      ensureAudioGraph();
      if (audioCtxRef.current && audioCtxRef.current.state === "suspended") {
        await audioCtxRef.current.resume().catch(() => {});
      }

      const startAt =
        typeof fromEditedTime === "number"
          ? fromEditedTime
          : editedTime >= editedDuration - 0.05
          ? 0
          : editedTime;

      const layouts = getSegmentLayouts(activeSegments);
      const mapped = editedTimeToSource(activeSegments, startAt);
      segIndexRef.current = Math.max(0, mapped.segmentIndex);
      setEditedTime(mapped.clampedEditedTime);

      await seekVideo(video, mapped.sourceTime);
      updateLiveAudioGain(mapped.clampedEditedTime);

      isPlayingRef.current = true;
      setIsPlaying(true);

      const loop = async () => {
        if (!isPlayingRef.current) return;
        const vid = videoRef.current;
        if (!vid) return;

        const curLayouts = getSegmentLayouts(activeSegments);
        const curSeg = curLayouts[segIndexRef.current];
        if (!curSeg) {
          stopPlayback();
          return;
        }

        const srcT = vid.currentTime;
        if (!seekingRef.current && (srcT >= curSeg.sourceEnd - 0.025 || vid.ended)) {
          const nextIdx = segIndexRef.current + 1;
          if (nextIdx < curLayouts.length) {
            segIndexRef.current = nextIdx;
            const nextSeg = curLayouts[nextIdx];
            seekingRef.current = true;
            vid.pause();
            await seekVideo(vid, nextSeg.sourceStart);
            seekingRef.current = false;
            if (!isPlayingRef.current) return;
            await vid.play().catch(() => {});
            const nextEdited = nextSeg.editedStart;
            setEditedTime(nextEdited);
            updateLiveAudioGain(nextEdited);
            drawCurrentFrame(nextEdited, nextSeg.sourceStart);
            rafRef.current = requestAnimationFrame(loop);
            return;
          } else {
            setEditedTime(curSeg.editedEnd);
            drawCurrentFrame(curSeg.editedEnd, curSeg.sourceEnd);
            stopPlayback();
            return;
          }
        }

        const local = Math.max(0, Math.min(curSeg.duration, srcT - curSeg.sourceStart));
        const curEdited = curSeg.editedStart + local;
        setEditedTime(curEdited);
        updateLiveAudioGain(curEdited);
        drawCurrentFrame(curEdited, srcT);
        rafRef.current = requestAnimationFrame(loop);
      };

      try {
        await video.play();
        rafRef.current = requestAnimationFrame(loop);
      } catch {
        stopPlayback();
      }
    },
    [
      activeSegments,
      editedTime,
      editedDuration,
      ensureAudioGraph,
      updateLiveAudioGain,
      drawCurrentFrame,
      stopPlayback,
    ]
  );

  const togglePlay = useCallback(() => {
    if (isPlayingRef.current) stopPlayback();
    else startPlayback();
  }, [startPlayback, stopPlayback]);

  // History actions
  const commitEdl = useCallback((updater) => {
    setHistory((h) => {
      const next = typeof updater === "function" ? updater(h.present) : updater;
      return pushHistory(h, next);
    });
  }, []);

  const handleUndo = useCallback(() => {
    stopPlayback();
    setDraftSegments(null);
    setDraftCrop(null);
    setDraftTexts(null);
    setDraftBlurs(null);
    setHistory((h) => undoHistory(h));
  }, [stopPlayback]);

  const handleRedo = useCallback(() => {
    stopPlayback();
    setDraftSegments(null);
    setDraftCrop(null);
    setDraftTexts(null);
    setDraftBlurs(null);
    setHistory((h) => redoHistory(h));
  }, [stopPlayback]);

  const handleResetAll = useCallback(() => {
    if (!mediaInfo) return;
    stopPlayback();
    setDraftSegments(null);
    setDraftCrop(null);
    setDraftTexts(null);
    setDraftBlurs(null);
    const fresh = createInitialEdl(mediaInfo);
    commitEdl(fresh);
    setSelectedSegmentId(fresh.segments[0].id);
    setSelectedTextId(null);
    setSelectedBlurId(null);
    setEditedTime(0);
    toast.success("All edits reset");
  }, [mediaInfo, stopPlayback, commitEdl]);

  // Split & Delete actions
  const handleSplitAtPlayhead = useCallback(() => {
    stopPlayback();
    const res = splitSegmentAt(edl.segments, editedTime);
    if (res.error) {
      toast.error(res.error);
      return;
    }
    commitEdl((prev) => ({ ...prev, segments: res.segments }));
    if (res.createdId) setSelectedSegmentId(res.createdId);
    toast.success("Split clip at playhead");
  }, [stopPlayback, edl.segments, editedTime, commitEdl]);

  const handleDeleteSelected = useCallback(() => {
    stopPlayback();
    const res = deleteSegmentById(edl.segments, selectedSegmentId);
    if (res.error) {
      toast.error(res.error);
      return;
    }
    commitEdl((prev) => ({ ...prev, segments: res.segments }));
    const nextSel = res.segments[Math.min(res.removedIndex, res.segments.length - 1)];
    if (nextSel) setSelectedSegmentId(nextSel.id);
    setEditedTime(0);
    toast.success("Segment removed");
  }, [stopPlayback, edl.segments, selectedSegmentId, commitEdl]);

  const handleResetTrim = useCallback(() => {
    if (!mediaInfo) return;
    stopPlayback();
    const full = [{ id: "seg-initial", sourceStart: 0, sourceEnd: mediaInfo.duration }];
    commitEdl((prev) => ({ ...prev, segments: full }));
    setSelectedSegmentId("seg-initial");
    setEditedTime(0);
    toast.success("Trim selection reset");
  }, [mediaInfo, stopPlayback, commitEdl]);

  // Keyboard shortcuts
  useEffect(() => {
    const onKeyDown = (e) => {
      if (exportOpen) return;
      const tag = e.target?.tagName;
      if (tag === "INPUT" || tag === "TEXTAREA" || e.target?.isContentEditable) return;

      if (e.code === "Space") {
        e.preventDefault();
        togglePlay();
      } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "z" && !e.shiftKey) {
        e.preventDefault();
        handleUndo();
      } else if ((e.ctrlKey || e.metaKey) && (e.key.toLowerCase() === "y" || (e.shiftKey && e.key.toLowerCase() === "z"))) {
        e.preventDefault();
        handleRedo();
      } else if (e.key.toLowerCase() === "s" && !e.ctrlKey && !e.metaKey) {
        e.preventDefault();
        handleSplitAtPlayhead();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [exportOpen, togglePlay, handleUndo, handleRedo, handleSplitAtPlayhead]);

  const toggleFullscreen = () => {
    const el = previewStageRef.current;
    if (!el) return;
    if (document.fullscreenElement) {
      document.exitFullscreen().catch(() => {});
    } else {
      el.requestFullscreen?.().catch(() => {});
    }
  };

  const downloadOriginal = () => {
    const safeName = (title || "recording").trim().replace(/[^\w\- ]+/g, "") || "recording";
    const a = document.createElement("a");
    a.href = sourceUrl;
    a.download = `${safeName}-original.webm`;
    a.click();
  };

  const handleAnalyzeSilence = async () => {
    if (!recording?.blob) return;
    setAnalyzingSilence(true);
    try {
      const gaps = await detectSilenceIntervals(recording.blob);
      if (!gaps.length) {
        setSilenceHint("No pauses >= 1.5s detected in the audio track.");
      } else {
        setSilenceHint(
          `Detected ${gaps.length} pause${gaps.length > 1 ? "s" : ""}: ${gaps
            .slice(0, 3)
            .map((g) => `${formatTimestamp(g.start)}–${formatTimestamp(g.end)}`)
            .join(", ")}${gaps.length > 3 ? "…" : ""}`
        );
      }
    } finally {
      setAnalyzingSilence(false);
    }
  };

  return (
    <section className="glass overflow-hidden border border-white/10 bg-ink-950/80">
      {/* Hidden source <video> for frame-accurate Canvas rendering */}
      <video
        ref={videoRef}
        src={sourceUrl || undefined}
        playsInline
        preload="auto"
        onLoadedData={() => {
          const mapped = editedTimeToSource(activeSegments, editedTime);
          drawCurrentFrame(mapped.clampedEditedTime, mapped.sourceTime);
        }}
        className="pointer-events-none absolute h-0 w-0 opacity-0"
      />

      {/* TOP TOOLBAR */}
      <header className="flex flex-wrap items-center justify-between gap-3 border-b border-white/10 bg-ink-900/90 px-4 py-3">
        <div className="flex min-w-0 flex-1 items-center gap-2.5">
          <button
            type="button"
            onClick={() => {
              if (history.past.length > 0 && !window.confirm("Leave editor? Unexported edits will be discarded. Original recording stays intact.")) {
                return;
              }
              stopPlayback();
              onBack();
            }}
            className="inline-flex items-center gap-1.5 rounded-xl border border-white/10 bg-white/5 px-3 py-2 text-xs font-semibold text-slate-200 transition hover:bg-white/10"
          >
            <ArrowLeft size={14} /> Back
          </button>

          <input
            aria-label="Recording filename"
            value={title}
            maxLength={100}
            onChange={(e) => setTitle(e.target.value)}
            className="min-w-0 flex-1 max-w-xs rounded-xl border border-white/10 bg-white/5 px-3 py-2 text-sm font-bold text-white outline-none focus:border-indigo-400"
          />

          {mediaInfo && (
            <span className="hidden text-xs text-slate-400 md:inline">
              Original: {mediaInfo.width}×{mediaInfo.height} · {fmtBytes(recording.blob.size)}
            </span>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={handleUndo}
            disabled={history.past.length === 0}
            title="Undo (Ctrl+Z)"
            aria-label="Undo"
            className="inline-flex items-center gap-1.5 rounded-xl border border-white/10 bg-white/5 px-3 py-2 text-xs font-semibold text-slate-200 hover:bg-white/10 disabled:cursor-not-allowed disabled:opacity-40"
          >
            <Undo2 size={14} /> <span className="hidden sm:inline">Undo</span>
          </button>

          <button
            type="button"
            onClick={handleRedo}
            disabled={history.future.length === 0}
            title="Redo (Ctrl+Y)"
            aria-label="Redo"
            className="inline-flex items-center gap-1.5 rounded-xl border border-white/10 bg-white/5 px-3 py-2 text-xs font-semibold text-slate-200 hover:bg-white/10 disabled:cursor-not-allowed disabled:opacity-40"
          >
            <Redo2 size={14} /> <span className="hidden sm:inline">Redo</span>
          </button>

          <button
            type="button"
            onClick={handleResetAll}
            disabled={history.past.length === 0}
            title="Reset all edits"
            className="inline-flex items-center gap-1.5 rounded-xl border border-white/10 bg-white/5 px-3 py-2 text-xs font-semibold text-slate-200 hover:bg-white/10 disabled:cursor-not-allowed disabled:opacity-40"
          >
            <RotateCcw size={14} /> <span className="hidden sm:inline">Reset</span>
          </button>

          <button
            type="button"
            onClick={downloadOriginal}
            title="Download original unedited recording"
            className="inline-flex items-center gap-1.5 rounded-xl border border-white/10 bg-white/5 px-3 py-2 text-xs font-semibold text-slate-200 hover:bg-white/10"
          >
            <Download size={14} /> <span className="hidden md:inline">Original</span>
          </button>

          <Button
            type="button"
            onClick={() => {
              stopPlayback();
              setExportOpen(true);
            }}
            disabled={loadingMedia}
            className="!px-4 !py-2 text-xs"
          >
            <Film size={14} /> Export
          </Button>
        </div>
      </header>

      {loadingMedia ? (
        <div className="grid min-h-[420px] place-items-center text-slate-400">
          <div className="flex flex-col items-center gap-3">
            <Loader2 size={28} className="animate-spin text-indigo-400" />
            <span className="text-sm font-semibold">Loading recording into browser editor...</span>
          </div>
        </div>
      ) : (
        <>
          {/* MAIN WORKSPACE: LEFT SIDEBAR + CENTER PREVIEW + RIGHT PANEL */}
          <div className="grid grid-cols-1 lg:grid-cols-[76px_1fr_300px]">
            {/* LEFT SIDEBAR */}
            <aside
              aria-label="Editing tools"
              className="flex flex-row gap-1.5 overflow-x-auto border-b border-white/10 bg-ink-900/60 p-2 lg:flex-col lg:border-b-0 lg:border-r"
            >
              {[
                ...SIDEBAR_TOOLS,
                ...(mediaInfo?.cursorEvents?.length
                  ? [{ id: "cursor", label: "Cursor", icon: MousePointer }]
                  : []),
              ].map((tool) => {
                const Icon = tool.icon;
                const active = activeTool === tool.id;
                return (
                  <button
                    key={tool.id}
                    type="button"
                    onClick={() => setActiveTool(tool.id)}
                    title={tool.label}
                    className={`flex shrink-0 flex-col items-center justify-center gap-1 rounded-xl px-3 py-2.5 text-[11px] font-semibold transition lg:px-1 ${
                      active
                        ? "bg-gradient-to-br from-indigo-500 to-violet-600 text-white shadow-lg shadow-indigo-500/20"
                        : "text-slate-400 hover:bg-white/5 hover:text-white"
                    }`}
                  >
                    <Icon size={17} />
                    <span>{tool.label}</span>
                  </button>
                );
              })}
            </aside>

            {/* CENTER VIDEO PREVIEW */}
            <div className="flex flex-col justify-between bg-black/40 p-3 sm:p-4">
              <div
                ref={previewStageRef}
                className="relative flex flex-1 items-center justify-center overflow-hidden rounded-2xl border border-white/10 bg-black min-h-[260px] sm:min-h-[340px]"
              >
                <div className="relative inline-flex max-h-[420px] max-w-full items-center justify-center">
                  <canvas
                    ref={canvasRef}
                    width={previewDims.width}
                    height={previewDims.height}
                    onClick={togglePlay}
                    className="block max-h-[420px] max-w-full cursor-pointer object-contain"
                  />
                  <PreviewOverlays
                    activeTool={activeTool}
                    showCropBox={showCropBox}
                    srcWidth={mediaInfo?.width || 1280}
                    srcHeight={mediaInfo?.height || 720}
                    edl={activeEdl}
                    editedTime={editedTime}
                    selectedTextId={selectedTextId}
                    onSelectText={setSelectedTextId}
                    onUpdateTextDraft={(id, patch) => {
                      const base = draftTextsRef.current || edl.textOverlays;
                      const next = base.map((t) => (t.id === id ? { ...t, ...patch } : t));
                      draftTextsRef.current = next;
                      setDraftTexts(next);
                    }}
                    onCommitText={() => {
                      const next = draftTextsRef.current;
                      if (!next) return;
                      draftTextsRef.current = null;
                      setDraftTexts(null);
                      commitEdl((prev) => ({ ...prev, textOverlays: next }));
                    }}
                    selectedBlurId={selectedBlurId}
                    onSelectBlur={setSelectedBlurId}
                    onUpdateBlurDraft={(id, patch) => {
                      const base = draftBlursRef.current || edl.blurRegions;
                      const next = base.map((b) => (b.id === id ? { ...b, ...patch } : b));
                      draftBlursRef.current = next;
                      setDraftBlurs(next);
                    }}
                    onCommitBlur={() => {
                      const next = draftBlursRef.current;
                      if (!next) return;
                      draftBlursRef.current = null;
                      setDraftBlurs(null);
                      commitEdl((prev) => ({ ...prev, blurRegions: next }));
                    }}
                    onAddBlurRegion={(region) => {
                      commitEdl((prev) => ({ ...prev, blurRegions: [...prev.blurRegions, region] }));
                      setSelectedBlurId(region.id);
                    }}
                    onUpdateCropDraft={(nextCrop) => {
                      draftCropRef.current = nextCrop;
                      setDraftCrop(nextCrop);
                    }}
                    onCommitCrop={() => {
                      const next = draftCropRef.current;
                      if (!next) return;
                      draftCropRef.current = null;
                      setDraftCrop(null);
                      commitEdl((prev) => ({ ...prev, crop: next }));
                    }}
                  />
                </div>
              </div>

              {/* Transport Controls */}
              <div className="mt-3 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-white/10 bg-ink-900/80 px-3 py-2">
                <div className="flex items-center gap-2.5">
                  <button
                    type="button"
                    onClick={togglePlay}
                    aria-label={isPlaying ? "Pause" : "Play"}
                    className="grid h-9 w-9 place-items-center rounded-xl bg-gradient-to-r from-indigo-500 to-violet-500 text-white shadow hover:opacity-95"
                  >
                    {isPlaying ? <Pause size={16} /> : <Play size={16} className="translate-x-0.5" />}
                  </button>

                  <div className="font-mono text-xs tabular-nums">
                    <span className="font-bold text-white">{formatTimestamp(editedTime)}</span>
                    <span className="mx-1 text-slate-500">/</span>
                    <span className="text-slate-400">{formatTimestamp(editedDuration)}</span>
                  </div>
                </div>

                <div className="flex items-center gap-3">
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => setPreviewMuted((m) => !m)}
                      aria-label={previewMuted ? "Unmute preview" : "Mute preview"}
                      className="rounded-lg p-1.5 text-slate-300 hover:bg-white/10"
                    >
                      {previewMuted || previewVolume === 0 ? <VolumeX size={16} /> : <Volume2 size={16} />}
                    </button>
                    <input
                      type="range"
                      min="0"
                      max="1"
                      step="0.05"
                      value={previewMuted ? 0 : previewVolume}
                      aria-label="Preview volume"
                      onChange={(e) => {
                        setPreviewMuted(false);
                        setPreviewVolume(Number(e.target.value));
                      }}
                      className="h-1.5 w-20 accent-indigo-500"
                    />
                  </div>

                  <button
                    type="button"
                    onClick={toggleFullscreen}
                    aria-label={isFullscreen ? "Exit fullscreen" : "Fullscreen preview"}
                    className="rounded-lg border border-white/10 bg-white/5 p-1.5 text-slate-300 hover:bg-white/10"
                  >
                    {isFullscreen ? <Minimize size={15} /> : <Maximize size={15} />}
                  </button>
                </div>
              </div>
            </div>

            {/* RIGHT SETTINGS PANEL */}
            <aside className="border-t border-white/10 bg-ink-900/60 p-4 lg:border-l lg:border-t-0">
              <ToolPanels
                activeTool={activeTool}
                mediaInfo={mediaInfo}
                edl={activeEdl}
                selectedSegmentId={selectedSegmentId}
                onSelectSegment={setSelectedSegmentId}
                editedTime={editedTime}
                onSeekEditedTime={(t) => {
                  stopPlayback();
                  seekToEditedTime(t);
                }}
                onPreviewSelection={() => {
                  const layouts = getSegmentLayouts(activeSegments);
                  const seg = layouts.find((s) => s.id === selectedSegmentId) || layouts[0];
                  startPlayback(seg ? seg.editedStart : 0);
                }}
                onApplySegments={(segs) => {
                  stopPlayback();
                  setDraftSegments(null);
                  commitEdl((prev) => ({ ...prev, segments: segs }));
                }}
                onSplitAtPlayhead={handleSplitAtPlayhead}
                onDeleteSelected={handleDeleteSelected}
                onResetTrim={handleResetTrim}
                silenceHint={silenceHint}
                onAnalyzeSilence={handleAnalyzeSilence}
                analyzingSilence={analyzingSilence}
                showCropBox={showCropBox}
                onToggleCropBox={setShowCropBox}
                onUpdateCrop={(crop) => {
                  setDraftCrop(null);
                  commitEdl((prev) => ({ ...prev, crop }));
                }}
                onResetCrop={() => {
                  setDraftCrop(null);
                  commitEdl((prev) => ({
                    ...prev,
                    crop: {
                      enabled: false,
                      aspect: "free",
                      x: 0,
                      y: 0,
                      width: 1,
                      height: 1,
                      outputWidth: mediaInfo?.width || 1280,
                      outputHeight: mediaInfo?.height || 720,
                      lockAspect: true,
                    },
                  }));
                }}
                onUpdateAudio={(audio) => commitEdl((prev) => ({ ...prev, audio }))}
                selectedTextId={selectedTextId}
                onSelectText={setSelectedTextId}
                onUpdateTextOverlays={(textOverlays) => {
                  setDraftTexts(null);
                  commitEdl((prev) => ({ ...prev, textOverlays }));
                }}
                selectedBlurId={selectedBlurId}
                onSelectBlur={setSelectedBlurId}
                onUpdateBlurRegions={(blurRegions) => {
                  setDraftBlurs(null);
                  commitEdl((prev) => ({ ...prev, blurRegions }));
                }}
                onUpdateCursorHighlight={(cursorHighlight) =>
                  commitEdl((prev) => ({ ...prev, cursorHighlight }))
                }
              />
            </aside>
          </div>

          {/* BOTTOM TIMELINE */}
          <Timeline
            originalDuration={mediaInfo.duration}
            segments={activeSegments}
            selectedSegmentId={selectedSegmentId}
            onSelectSegment={setSelectedSegmentId}
            editedTime={editedTime}
            onSeekEditedTime={(t) => {
              if (isPlayingRef.current) stopPlayback();
              seekToEditedTime(t);
            }}
            onChangeSegments={(nextSegs) => {
              if (isPlayingRef.current) stopPlayback();
              setDraftSegments(nextSegs);
            }}
            onCommitSegments={() => {
              if (!draftSegments) return;
              const segs = draftSegments;
              setDraftSegments(null);
              commitEdl((prev) => ({ ...prev, segments: segs }));
            }}
            onSplitAtPlayhead={handleSplitAtPlayhead}
            onDeleteSelected={handleDeleteSelected}
            thumbnails={thumbnails}
            zoom={zoom}
            onZoomChange={setZoom}
          />
        </>
      )}

      <ExportModal
        open={exportOpen}
        onClose={() => setExportOpen(false)}
        sourceBlob={recording.blob}
        mediaInfo={mediaInfo}
        edl={activeEdl}
        title={title}
        onSavedToLibrary={onSavedToLibrary}
      />
    </section>
  );
}
