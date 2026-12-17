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
  SkipBack,
  SkipForward,
  SlidersHorizontal,
  Sparkles,
  Plus,
  Trash2,
  Type,
  Undo2,
  Volume2,
  VolumeX,
  Wand2,
} from "lucide-react";
import { api, errMsg } from "../../api";
import { fmtBytes } from "../../constants";
import {
  SPEED_PRESETS,
  createHistory,
  createInitialEdl,
  deleteSegmentById,
  editedTimeToSource,
  formatTimestamp,
  getEditedDuration,
  getSegmentLayouts,
  insertSegmentAt,
  normalizeSegmentSpeed,
  pushHistory,
  redoHistory,
  setSeamTransition,
  sourceTimeToEdited,
  splitSegmentAt,
  undoHistory,
  updateSegmentSpeed,
} from "../../editor/edl";
import { findActiveTransitionAtTime } from "../../editor/transitionCatalog";
import {
  AI_VOICE_OPTIONS,
  base64WavToFile,
  buildTextOverlaysFromBeats,
  mergeAiTextOverlays,
  sampleVideoFramesForAi,
} from "../../editor/aiScript";
import { computeExportDimensions } from "../../editor/exportEngine";
import { ensureFontLoaded } from "../../editor/fontCatalog";
import {
  detectSilenceIntervals,
  extractVideoAudioPeaks,
  generateTimelineThumbnails,
  probeAudioFile,
  probeVideoBlob,
  seekVideo,
} from "../../editor/mediaProbe";
import { renderCompositeFrame } from "../../editor/renderFrame";
import { Button } from "../ui";
import ExportModal from "./ExportModal";
import InsertClipModal from "./InsertClipModal";
import MediaLibraryPanel from "./MediaLibraryPanel";
import PreviewOverlays from "./PreviewOverlays";
import Timeline from "./Timeline";
import ToolPanels from "./ToolPanels";
import TransitionModal from "./TransitionModal";

const SIDEBAR_TOOLS = [
  { id: "media", label: "Media", icon: Film },
  { id: "trim", label: "Trim", icon: SlidersHorizontal },
  { id: "split", label: "Split", icon: Scissors },
  { id: "delete", label: "Delete", icon: Trash2 },
  { id: "crop", label: "Crop", icon: Crop },
  { id: "audio", label: "Audio", icon: Volume2 },
  { id: "text", label: "Text", icon: Type },
  { id: "blur", label: "Blur", icon: Droplets },
  { id: "effects", label: "Filters", icon: Sparkles },
  { id: "ai", label: "AI Voice", icon: Wand2 },
];

export default function VideoEditor({
  recording, // { blob, url, duration, width, height, quality, fps, title, cursorEvents }
  project = null,
  onBack,
  onSavedToLibrary,
  onOpenRecording,
  immersive = false,
  setImmersive,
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
  const [draftEffects, setDraftEffects] = useState(null);
  const draftCropRef = useRef(null);
  const draftTextsRef = useRef(null);
  const draftBlursRef = useRef(null);
  const draftEffectsRef = useRef(null);

  const activeSegments = draftSegments || edl.segments;
  const activeEdl = useMemo(
    () => ({
      ...edl,
      segments: draftSegments || edl.segments,
      crop: draftCrop || edl.crop,
      textOverlays: draftTexts || edl.textOverlays,
      blurRegions: draftBlurs || edl.blurRegions,
      effectSegments: draftEffects || edl.effectSegments || [],
    }),
    [edl, draftSegments, draftCrop, draftTexts, draftBlurs, draftEffects]
  );

  const [activeTool, setActiveTool] = useState("trim");
  const [selectedSegmentId, setSelectedSegmentId] = useState("seg-initial");
  const [showCropBox, setShowCropBox] = useState(true);
  const [selectedTextId, setSelectedTextId] = useState(null);
  const [selectedBlurId, setSelectedBlurId] = useState(null);
  const [selectedEffectId, setSelectedEffectId] = useState(null);
  const [editedTime, setEditedTime] = useState(0);
  const [isPlaying, setIsPlaying] = useState(false);
  const [previewVolume, setPreviewVolume] = useState(1);
  const [previewMuted, setPreviewMuted] = useState(false);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [zoom, setZoom] = useState(1);
  const [exportOpen, setExportOpen] = useState(false);

  const loadPanelBool = (key, defaultValue) => {
    try {
      const stored = localStorage.getItem(key);
      return stored === null ? defaultValue : stored === "true";
    } catch {
      return defaultValue;
    }
  };

  const loadPanelHeight = (key) => {
    try {
      const n = Number(localStorage.getItem(key));
      return Number.isFinite(n) && n > 0 ? Math.max(202, n) : null;
    } catch {
      return null;
    }
  };

  const [mediaPanelOpen, setMediaPanelOpen] = useState(() => loadPanelBool("vr_editor_media_panel", true));
  const [inspectorOpen, setInspectorOpen] = useState(() => loadPanelBool("vr_editor_inspector", true));
  const [timelineOpen, setTimelineOpen] = useState(() => loadPanelBool("vr_editor_timeline", true));
  const [timelineHeight, setTimelineHeight] = useState(() => loadPanelHeight("vr_editor_timeline_height"));
  const [resizingTimeline, setResizingTimeline] = useState(false);

  const timelineWrapperRef = useRef(null);
  const timelineHeightRef = useRef(timelineHeight);

  useEffect(() => {
    try {
      localStorage.setItem("vr_editor_media_panel", String(mediaPanelOpen));
    } catch {}
  }, [mediaPanelOpen]);

  useEffect(() => {
    try {
      localStorage.setItem("vr_editor_inspector", String(inspectorOpen));
    } catch {}
  }, [inspectorOpen]);

  useEffect(() => {
    if (timelineHeight !== null) {
      try {
        localStorage.setItem("vr_editor_timeline_height", String(timelineHeight));
      } catch {}
    }
  }, [timelineHeight]);

  useEffect(() => {
    timelineHeightRef.current = timelineHeight;
  }, [timelineHeight]);

  const [silenceHint, setSilenceHint] = useState("");
  const [analyzingSilence, setAnalyzingSilence] = useState(false);
  const [insertModalIndex, setInsertModalIndex] = useState(null);
  const [transitionModalState, setTransitionModalState] = useState(null); // { seamIndex, initialTransition }
  const [aiState, setAiState] = useState({
    summary: "",
    beats: [],
    messages: [],
    voiceName: AI_VOICE_OPTIONS[0].id,
    paceMode: "fit",
    autoCaptions: true,
    tone: "clear, concise tutorial",
    transcriptHint: "",
    analyzing: false,
    chatting: false,
    synthesizing: false,
    lastBeatTimings: null,
  });

  const videoRef = useRef(null);
  const extraAudioRef = useRef(null);
  const canvasRef = useRef(null);
  const previewStageRef = useRef(null);
  const editorRef = useRef(null);
  const audioCtxRef = useRef(null);
  const gainNodeRef = useRef(null);
  const mediaSourceConnectedRef = useRef(false);
  const mediaSourcesRef = useRef({});
  const sourceVideoElsRef = useRef({});
  const sourceGainMapRef = useRef({});
  const transitionFromCanvasRef = useRef(null);
  const transitionSnapshotSeamRef = useRef(-1);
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

  const [stageSize, setStageSize] = useState({ w: 0, h: 0 });
  useEffect(() => {
    const el = previewStageRef.current;
    if (!el || loadingMedia) return;
    const measure = () => {
      setStageSize({ w: el.clientWidth, h: el.clientHeight });
    };
    measure();
    if (typeof ResizeObserver === "undefined") {
      window.addEventListener("resize", measure);
      return () => window.removeEventListener("resize", measure);
    }
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, [loadingMedia]);

  const canvasBoxStyle = useMemo(() => {
    const ratio = previewDims.width / Math.max(1, previewDims.height);
    if (!stageSize.w || !stageSize.h) {
      return { aspectRatio: `${previewDims.width} / ${previewDims.height}`, maxWidth: "100%", maxHeight: "100%" };
    }
    if (stageSize.w / stageSize.h > ratio) {
      const h = stageSize.h;
      return { width: `${Math.floor(h * ratio)}px`, height: `${Math.floor(h)}px` };
    }
    const w = stageSize.w;
    return { width: `${Math.floor(w)}px`, height: `${Math.floor(w / ratio)}px` };
  }, [stageSize.w, stageSize.h, previewDims.width, previewDims.height]);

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

        extractVideoAudioPeaks(recording.blob, thumbCtrl.signal).then((peaks) => {
          if (!alive || !peaks.length) return;
          setMediaInfo((prev) => (prev ? { ...prev, hasAudio: true, audioPeaks: peaks } : prev));
        });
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
      for (const el of Object.values(sourceVideoElsRef.current)) {
        el.pause();
        el.removeAttribute("src");
        el.load();
      }
      sourceVideoElsRef.current = {};
      for (const src of Object.values(mediaSourcesRef.current)) {
        if (src?.url) URL.revokeObjectURL(src.url);
      }
      mediaSourcesRef.current = {};
      sourceGainMapRef.current = {};
    };
  }, [recording?.blob]);

  const getVideoForSource = useCallback((sourceId) => {
    const sid = sourceId || "primary";
    if (sid === "primary") return videoRef.current;
    if (sourceVideoElsRef.current[sid]) return sourceVideoElsRef.current[sid];
    const meta = mediaSourcesRef.current[sid];
    if (!meta?.url) return videoRef.current;
    const el = document.createElement("video");
    el.playsInline = true;
    el.preload = "auto";
    el.src = meta.url;
    el.load();
    sourceVideoElsRef.current[sid] = el;
    return el;
  }, []);

  const pauseAllSourceVideos = useCallback((exceptSourceId = null) => {
    if (exceptSourceId !== "primary") videoRef.current?.pause();
    for (const [sid, el] of Object.entries(sourceVideoElsRef.current)) {
      if (sid !== exceptSourceId) el.pause();
    }
  }, []);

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

  // Ensure added device audio element reloads when source URL changes
  useEffect(() => {
    const el = extraAudioRef.current;
    if (!el) return;
    el.load();
  }, [activeEdl.audio?.extraTrack?.url]);

  const ensureAudioGraph = useCallback(async (targetSourceId = "primary") => {
    const sid = targetSourceId || "primary";
    const video = getVideoForSource(sid);
    if (!video) return;
    const needsBoostOrFade =
      (activeEdl.audio?.volume ?? 1) > 1 ||
      (activeEdl.audio?.fadeIn || 0) > 0 ||
      (activeEdl.audio?.fadeOut || 0) > 0 ||
      activeSegments.some((s) => (s.volume ?? 1) > 1);

    if (audioCtxRef.current?.state === "suspended") {
      await audioCtxRef.current.resume().catch(() => {});
    }
    const alreadyConnected = sid === "primary" ? mediaSourceConnectedRef.current : Boolean(sourceGainMapRef.current[sid]);
    if (alreadyConnected || (!needsBoostOrFade && !audioCtxRef.current)) return;

    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    try {
      const ctx = audioCtxRef.current || new AC();
      if (ctx.state === "suspended") {
        await ctx.resume().catch(() => {});
      }
      if (ctx.state !== "running") return; // Never trap <video> inside a suspended AudioContext
      const src = ctx.createMediaElementSource(video);
      const gain = ctx.createGain();
      src.connect(gain);
      gain.connect(ctx.destination);
      audioCtxRef.current = ctx;
      sourceGainMapRef.current[sid] = gain;
      if (sid === "primary") {
        gainNodeRef.current = gain;
        mediaSourceConnectedRef.current = true;
      }
    } catch {
      // Fallback to native <video> volume if MediaElementSource fails
    }
  }, [activeEdl.audio?.volume, activeEdl.audio?.fadeIn, activeEdl.audio?.fadeOut, activeSegments, getVideoForSource]);

  const syncExtraAudioAt = useCallback(
    (tEdited, playNow = false) => {
      const extraAudio = extraAudioRef.current;
      const extra = activeEdl.audio?.extraTrack;
      if (!extraAudio || !extra?.url) return;

      const startAt = Number(extra.startAt) || 0;
      const offset = tEdited - startAt;
      const trackDur =
        Number.isFinite(extraAudio.duration) && extraAudio.duration > 0
          ? extraAudio.duration
          : Number(extra.duration) || 0;
      const rawExtraVol = extra.volume ?? 1;
      const safeExtraVol = Number.isFinite(Number(rawExtraVol)) ? Number(rawExtraVol) : 1;
      const effVol = Math.max(0, Math.min(1, (Number(previewVolume) || 0) * safeExtraVol));
      extraAudio.muted = Boolean(previewMuted || safeExtraVol === 0);
      extraAudio.volume = effVol;

      if (offset < 0 || (!extra.loop && trackDur > 0 && offset >= trackDur)) {
        if (!extraAudio.paused) extraAudio.pause();
        return;
      }

      const target = extra.loop && trackDur > 0 ? offset % trackDur : offset;
      if (extraAudio.readyState >= 1 && Math.abs((extraAudio.currentTime || 0) - target) > 0.12) {
        try {
          extraAudio.currentTime = Math.max(0, target);
        } catch {}
      }
      if (playNow && extraAudio.paused) {
        extraAudio.play().catch(() => {});
      }
    },
    [activeEdl.audio?.extraTrack, previewMuted, previewVolume]
  );

  const updateLiveAudioGain = useCallback(
    (tEdited) => {
      const mappedSeg = editedTimeToSource(activeSegments, tEdited)?.segment;
      const activeSid = mappedSeg?.sourceId || "primary";
      const video = getVideoForSource(activeSid);
      const segMuted = Boolean(mappedSeg?.muted);
      const rawSegVol = mappedSeg?.volume ?? 1;
      const segVol = segMuted ? 0 : Math.max(0, Math.min(2, Number.isFinite(Number(rawSegVol)) ? Number(rawSegVol) : 1));
      const rawEdlVol = activeEdl.audio.volume ?? 1;
      const edlVol = Number.isFinite(Number(rawEdlVol)) ? Number(rawEdlVol) : 1;
      const safePreviewVol = Number.isFinite(Number(previewVolume)) ? Number(previewVolume) : 1;
      const effMuted = previewMuted || activeEdl.audio.muted || segMuted;
      const baseVol = effMuted
        ? 0
        : Math.max(0, Math.min(2, safePreviewVol * edlVol * segVol));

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
        gain *= Math.max(0, tEdited / fadeIn);
      }
      if (fadeOut > 0.01 && tEdited > dur - fadeOut) {
        gain *= Math.max(0, (dur - tEdited) / fadeOut);
      }
      const safeGain = Number.isFinite(gain) ? Math.max(0, gain) : 1;

      const ctxRunning = audioCtxRef.current?.state === "running";
      const activeGainNode = sourceGainMapRef.current[activeSid] || (activeSid === "primary" ? gainNodeRef.current : null);
      if (activeGainNode && ctxRunning) {
        activeGainNode.gain.setValueAtTime(safeGain, audioCtxRef.current.currentTime);
        if (video) {
          video.muted = false;
          video.volume = 1;
        }
      } else if (video) {
        video.muted = effMuted;
        video.volume = Math.max(0, Math.min(1, safeGain));
      }

      // Keep inactive source video elements silent
      if (activeSid !== "primary" && videoRef.current) {
        videoRef.current.muted = true;
      }
      for (const [sid, el] of Object.entries(sourceVideoElsRef.current)) {
        if (sid !== activeSid) el.muted = true;
      }

      const extraAudio = extraAudioRef.current;
      const extra = activeEdl.audio?.extraTrack;
      if (extraAudio && extra) {
        const rawExtraVol = extra.volume ?? 1;
        const safeExtraVol = Number.isFinite(Number(rawExtraVol)) ? Number(rawExtraVol) : 1;
        extraAudio.muted = Boolean(previewMuted || safeExtraVol === 0);
        extraAudio.volume = Math.max(0, Math.min(1, safePreviewVol * safeExtraVol));
      }
    },
    [previewMuted, previewVolume, activeEdl.audio, activeSegments, editedDuration, getVideoForSource]
  );

  // Sync live volume/mute changes immediately even mid-playback
  useEffect(() => {
    updateLiveAudioGain(editedTime);
  }, [previewMuted, previewVolume, activeEdl.audio, updateLiveAudioGain]);

  const drawCurrentFrame = useCallback(
    (tEdited, tSource) => {
      const layouts = getSegmentLayouts(activeSegments);
      const mapped = editedTimeToSource(activeSegments, tEdited);
      const sid = mapped.segment?.sourceId || "primary";
      const video = getVideoForSource(sid);
      const canvas = canvasRef.current;
      if (!video || !canvas || video.readyState < 2) return;
      const ctx = canvas.getContext("2d", { alpha: false });

      let transitionBlend = null;
      const activeTr = !isEditingCropBounds ? findActiveTransitionAtTime(layouts, tEdited) : null;
      if (activeTr) {
        const fromSid = activeTr.prevSeg.sourceId || "primary";
        const toSid = activeTr.nextSeg.sourceId || "primary";
        const fromVid = getVideoForSource(fromSid);
        const toVid = getVideoForSource(toSid);

        if (fromSid !== toSid && fromVid?.readyState >= 2 && toVid?.readyState >= 2) {
          transitionBlend = {
            fromSource: fromVid,
            fromW: fromVid.videoWidth || mediaInfo?.width || 1280,
            fromH: fromVid.videoHeight || mediaInfo?.height || 720,
            toSource: toVid,
            toW: toVid.videoWidth || mediaInfo?.width || 1280,
            toH: toVid.videoHeight || mediaInfo?.height || 720,
            type: activeTr.type,
            direction: activeTr.direction,
            progress: activeTr.progress,
          };
        } else if (fromSid === toSid) {
          // For same-source cuts, capture outgoing frame onto scratch canvas before seam, then blend after seam
          if (tEdited < activeTr.seamTime && fromVid?.readyState >= 2) {
            if (!transitionFromCanvasRef.current) {
              transitionFromCanvasRef.current = document.createElement("canvas");
            }
            const sc = transitionFromCanvasRef.current;
            const fw = fromVid.videoWidth || mediaInfo?.width || 1280;
            const fh = fromVid.videoHeight || mediaInfo?.height || 720;
            if (sc.width !== fw || sc.height !== fh) {
              sc.width = fw;
              sc.height = fh;
            }
            sc.getContext("2d", { alpha: false })?.drawImage(fromVid, 0, 0, fw, fh);
            transitionSnapshotSeamRef.current = activeTr.seamIndex;
          }
          if (activeTr.type === "dip-to-black") {
            const curSrc = tEdited < activeTr.seamTime ? fromVid : toVid;
            if (curSrc?.readyState >= 2) {
              transitionBlend = {
                fromSource: curSrc,
                fromW: curSrc.videoWidth || mediaInfo?.width || 1280,
                fromH: curSrc.videoHeight || mediaInfo?.height || 720,
                toSource: curSrc,
                toW: curSrc.videoWidth || mediaInfo?.width || 1280,
                toH: curSrc.videoHeight || mediaInfo?.height || 720,
                type: "dip-to-black",
                direction: activeTr.direction,
                progress: activeTr.progress,
              };
            }
          } else if (
            tEdited >= activeTr.seamTime &&
            transitionSnapshotSeamRef.current === activeTr.seamIndex &&
            transitionFromCanvasRef.current &&
            toVid?.readyState >= 2
          ) {
            const sc = transitionFromCanvasRef.current;
            transitionBlend = {
              fromSource: sc,
              fromW: sc.width,
              fromH: sc.height,
              toSource: toVid,
              toW: toVid.videoWidth || mediaInfo?.width || 1280,
              toH: toVid.videoHeight || mediaInfo?.height || 720,
              type: activeTr.type,
              direction: activeTr.direction,
              progress: activeTr.progress,
            };
          }
        }
      }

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
        cursorEvents: sid === "primary" ? mediaInfo?.cursorEvents : null,
        skipCrop: isEditingCropBounds,
        transitionBlend,
      });
    },
    [activeEdl, activeSegments, mediaInfo, isEditingCropBounds, getVideoForSource]
  );

  const seekToEditedTime = useCallback(
    async (targetEditedTime) => {
      const mapped = editedTimeToSource(activeSegments, targetEditedTime);
      const sid = mapped.segment?.sourceId || "primary";
      const video = getVideoForSource(sid);
      setEditedTime(mapped.clampedEditedTime);
      segIndexRef.current = Math.max(0, mapped.segmentIndex);
      if (!video || !sourceUrl) return;
      pauseAllSourceVideos(sid);
      seekingRef.current = true;
      try {
        if (video.readyState < 1) {
          await new Promise((resolve) => {
            const done = () => {
              video.removeEventListener("loadeddata", done);
              video.removeEventListener("error", done);
              resolve();
            };
            video.addEventListener("loadeddata", done);
            video.addEventListener("error", done);
            setTimeout(done, 1500);
          });
        }
        await seekVideo(video, mapped.sourceTime);
        syncExtraAudioAt(mapped.clampedEditedTime, false);
        drawCurrentFrame(mapped.clampedEditedTime, mapped.sourceTime);
      } finally {
        seekingRef.current = false;
      }
    },
    [activeSegments, sourceUrl, drawCurrentFrame, syncExtraAudioAt, getVideoForSource, pauseAllSourceVideos]
  );

  // Redraw when EDL or canvas dimensions change while paused
  useEffect(() => {
    if (loadingMedia || isPlayingRef.current) return;
    const mapped = editedTimeToSource(activeSegments, editedTime);
    const sid = mapped.segment?.sourceId || "primary";
    const vid = getVideoForSource(sid);
    if (vid && vid.readyState >= 2) {
      if (Math.abs(vid.currentTime - mapped.sourceTime) > 0.04) {
        seekToEditedTime(mapped.clampedEditedTime);
      } else {
        drawCurrentFrame(mapped.clampedEditedTime, mapped.sourceTime);
      }
    }
  }, [activeEdl, previewDims.width, previewDims.height, loadingMedia]);

  // Ensure newly selected text overlay fonts redraw the canvas once loaded
  useEffect(() => {
    const overlays = activeEdl.textOverlays || [];
    if (!overlays.length) return;
    let alive = true;
    Promise.all(overlays.map((t) => ensureFontLoaded(t.fontFamily, t.fontWeight, t.fontStyle))).then(() => {
      if (!alive || loadingMedia || isPlayingRef.current) return;
      const mapped = editedTimeToSource(activeSegments, editedTime);
      const vid = getVideoForSource(mapped.segment?.sourceId || "primary");
      if (vid && vid.readyState >= 2) {
        drawCurrentFrame(mapped.clampedEditedTime, mapped.sourceTime);
      }
    });
    return () => {
      alive = false;
    };
  }, [activeEdl.textOverlays, activeSegments, editedTime, loadingMedia, drawCurrentFrame, getVideoForSource]);

  const stopPlayback = useCallback(() => {
    isPlayingRef.current = false;
    setIsPlaying(false);
    cancelAnimationFrame(rafRef.current);
    pauseAllSourceVideos(null);
    extraAudioRef.current?.pause();
  }, [pauseAllSourceVideos]);

  const startPlayback = useCallback(
    async (fromEditedTime) => {
      if (!activeSegments.length) return;

      const startAt =
        typeof fromEditedTime === "number"
          ? fromEditedTime
          : editedTime >= editedDuration - 0.05
          ? 0
          : editedTime;

      const mapped = editedTimeToSource(activeSegments, startAt);
      const startSid = mapped.segment?.sourceId || "primary";
      const video = getVideoForSource(startSid);
      if (!video) return;

      segIndexRef.current = Math.max(0, mapped.segmentIndex);
      setEditedTime(mapped.clampedEditedTime);
      pauseAllSourceVideos(startSid);

      // Prime user-activated media playback synchronously BEFORE awaiting async seekVideo/resume
      updateLiveAudioGain(mapped.clampedEditedTime);
      syncExtraAudioAt(mapped.clampedEditedTime, true);
      await ensureAudioGraph(startSid);
      await seekVideo(video, mapped.sourceTime);
      video.playbackRate = mapped.segment?.speed || 1;
      updateLiveAudioGain(mapped.clampedEditedTime);
      syncExtraAudioAt(mapped.clampedEditedTime, true);

      isPlayingRef.current = true;
      setIsPlaying(true);

      const preSeekedSeams = new Set();

      const loop = async () => {
        if (!isPlayingRef.current) return;

        const curLayouts = getSegmentLayouts(activeSegments);
        const curSeg = curLayouts[segIndexRef.current];
        if (!curSeg) {
          stopPlayback();
          return;
        }
        const curSid = curSeg.sourceId || "primary";
        const vid = getVideoForSource(curSid);
        if (!vid) {
          stopPlayback();
          return;
        }

        const segSpeed = curSeg.speed || 1;
        if (Math.abs(vid.playbackRate - segSpeed) > 0.01) {
          vid.playbackRate = segSpeed;
        }

        const srcT = vid.currentTime;
        const localEst = Math.max(0, Math.min(curSeg.duration, (srcT - curSeg.sourceStart) / segSpeed));
        const editedEst = curSeg.editedStart + localEst;
        const upcomingTr = findActiveTransitionAtTime(curLayouts, editedEst + 0.15);
        if (upcomingTr && !preSeekedSeams.has(upcomingTr.seamIndex)) {
          const nextSid = upcomingTr.nextSeg.sourceId || "primary";
          if (nextSid !== curSid) {
            preSeekedSeams.add(upcomingTr.seamIndex);
            const nextVid = getVideoForSource(nextSid);
            if (nextVid) {
              seekVideo(nextVid, upcomingTr.nextSeg.sourceStart).catch(() => {});
            }
          }
        }
        if (!seekingRef.current && (srcT >= curSeg.sourceEnd - 0.025 * segSpeed || vid.ended)) {
          const nextIdx = segIndexRef.current + 1;
          if (nextIdx < curLayouts.length) {
            segIndexRef.current = nextIdx;
            const nextSeg = curLayouts[nextIdx];
            const nextSid = nextSeg.sourceId || "primary";
            const nextVid = getVideoForSource(nextSid);
            seekingRef.current = true;
            vid.pause();
            if (!nextVid) {
              seekingRef.current = false;
              stopPlayback();
              return;
            }
            await ensureAudioGraph(nextSid);
            await seekVideo(nextVid, nextSeg.sourceStart);
            seekingRef.current = false;
            if (!isPlayingRef.current) return;
            nextVid.playbackRate = nextSeg.speed || 1;
            const nextEdited = nextSeg.editedStart;
            updateLiveAudioGain(nextEdited);
            await nextVid.play().catch(() => {});
            setEditedTime(nextEdited);
            syncExtraAudioAt(nextEdited, true);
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

        const local = Math.max(0, Math.min(curSeg.duration, (srcT - curSeg.sourceStart) / segSpeed));
        const curEdited = curSeg.editedStart + local;
        setEditedTime(curEdited);
        updateLiveAudioGain(curEdited);
        syncExtraAudioAt(curEdited, true);
        drawCurrentFrame(curEdited, srcT);
        rafRef.current = requestAnimationFrame(loop);
      };

      try {
        await video.play();
        syncExtraAudioAt(mapped.clampedEditedTime, true);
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
      syncExtraAudioAt,
      drawCurrentFrame,
      stopPlayback,
      getVideoForSource,
      pauseAllSourceVideos,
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
    setDraftEffects(null);
    draftEffectsRef.current = null;
    setHistory((h) => undoHistory(h));
  }, [stopPlayback]);

  const handleRedo = useCallback(() => {
    stopPlayback();
    setDraftSegments(null);
    setDraftCrop(null);
    setDraftTexts(null);
    setDraftBlurs(null);
    setDraftEffects(null);
    draftEffectsRef.current = null;
    setHistory((h) => redoHistory(h));
  }, [stopPlayback]);

  const handleResetAll = useCallback(() => {
    if (!mediaInfo) return;
    stopPlayback();
    setDraftSegments(null);
    setDraftCrop(null);
    setDraftTexts(null);
    setDraftBlurs(null);
    setDraftEffects(null);
    draftEffectsRef.current = null;
    const fresh = createInitialEdl(mediaInfo);
    commitEdl(fresh);
    setSelectedSegmentId(fresh.segments[0].id);
    setSelectedTextId(null);
    setSelectedBlurId(null);
    setSelectedEffectId(null);
    setEditedTime(0);
    toast.success("All edits reset");
  }, [mediaInfo, stopPlayback, commitEdl]);

  // Split & Delete actions
  const handleInsertClipAt = useCallback(
    (insertIndex, clipData) => {
      if (!clipData?.sourceId) return;
      stopPlayback();
      mediaSourcesRef.current[clipData.sourceId] = clipData;
      getVideoForSource(clipData.sourceId);

      const res = insertSegmentAt(edl.segments, insertIndex, {
        sourceId: clipData.sourceId,
        sourceLabel: clipData.sourceLabel,
        sourceDuration: clipData.duration,
        sourceStart: 0,
        sourceEnd: clipData.duration,
        speed: 1,
        muted: false,
        volume: 1,
        entryTransition: clipData.entryTransition || "none",
        exitTransition: clipData.exitTransition || "none",
        transitionDirection: clipData.transitionDirection || "left",
        transitionDuration: clipData.transitionDuration ?? 0.5,
      });
      if (res.error) {
        toast.error(res.error);
        return;
      }
      setDraftSegments(null);
      commitEdl((prev) => ({ ...prev, segments: res.segments }));
      setSelectedSegmentId(res.createdId);
      const insertedLayout = getSegmentLayouts(res.segments).find((s) => s.id === res.createdId);
      if (insertedLayout) {
        setTimeout(() => {
          seekToEditedTime(insertedLayout.editedStart);
        }, 60);
      }
      toast.success(`Inserted "${clipData.sourceLabel || "clip"}" into timeline`);
    },
    [stopPlayback, getVideoForSource, edl.segments, commitEdl, seekToEditedTime]
  );

  const handleApplySeamTransition = useCallback(
    (seamIndex, transitionPatch) => {
      stopPlayback();
      setDraftSegments(null);
      commitEdl((prev) => ({
        ...prev,
        segments: setSeamTransition(prev.segments, seamIndex, transitionPatch),
      }));
      toast.success(
        transitionPatch?.type && transitionPatch.type !== "none"
          ? `Applied ${transitionPatch.type} transition`
          : "Transition removed (hard cut)"
      );
    },
    [stopPlayback, commitEdl]
  );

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
    const full = [{ id: "seg-initial", sourceStart: 0, sourceEnd: mediaInfo.duration, speed: 1 }];
    commitEdl((prev) => ({ ...prev, segments: full }));
    setSelectedSegmentId("seg-initial");
    setEditedTime(0);
    toast.success("Trim selection reset");
  }, [mediaInfo, stopPlayback, commitEdl]);

  const handleChangeSegmentSpeed = useCallback(
    (segmentId, nextSpeed) => {
      const targetId = segmentId || selectedSegmentId || edl.segments[0]?.id;
      if (!targetId) return;
      stopPlayback();
      setDraftSegments(null);
      const prevMapped = editedTimeToSource(edl.segments, editedTime);
      const nextSegs = updateSegmentSpeed(edl.segments, targetId, nextSpeed);
      commitEdl((prev) => ({ ...prev, segments: nextSegs }));
      setSelectedSegmentId(targetId);

      const newDur = getEditedDuration(nextSegs);
      if (prevMapped.segmentIndex >= 0) {
        const nextEdited = sourceTimeToEdited(nextSegs, prevMapped.segmentIndex, prevMapped.sourceTime);
        setEditedTime(Math.max(0, Math.min(newDur, nextEdited)));
      } else {
        setEditedTime((t) => Math.max(0, Math.min(newDur, t)));
      }
    },
    [stopPlayback, selectedSegmentId, edl.segments, editedTime, commitEdl]
  );

  // Keyboard shortcuts
  useEffect(() => {
    const onKeyDown = (e) => {
      if (exportOpen) return;
      const tag = e.target?.tagName;
      if (tag === "INPUT" || tag === "TEXTAREA" || e.target?.isContentEditable) return;

      if (e.code === "Space") {
        e.preventDefault();
        togglePlay();
      } else if (e.code === "F11") {
        e.preventDefault();
        toggleFullscreen();
      } else if (e.key === "Escape") {
        e.preventDefault();
        if (document.fullscreenElement) {
          try {
            document.exitFullscreen();
          } catch {}
        } else if (setImmersive) {
          setImmersive(false);
        }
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
  }, [exportOpen, togglePlay, handleUndo, handleRedo, handleSplitAtPlayhead, setImmersive]);

  const toggleFullscreen = () => {
    const el = editorRef.current || previewStageRef.current;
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

  const stepFrame = (direction) => {
    stopPlayback();
    const frameDuration = 1 / Math.max(1, mediaInfo?.fps || recording?.fps || 30);
    seekToEditedTime(Math.max(0, Math.min(editedDuration, editedTime + direction * frameDuration)));
  };

  const startTimelineResize = useCallback((e) => {
    e.preventDefault();
    setResizingTimeline(true);
  }, []);

  const stopTimelineResize = useCallback(() => setResizingTimeline(false), []);

  const onTimelineMove = useCallback(
    (e) => {
      if (!resizingTimeline || !timelineWrapperRef.current) return;
      const top = timelineWrapperRef.current.getBoundingClientRect().top;
      const next = Math.max(202, Math.min(window.innerHeight * 0.6, e.clientY - top));
      setTimelineHeight(next);
    },
    [resizingTimeline]
  );

  useEffect(() => {
    if (!resizingTimeline) return;
    window.addEventListener("pointermove", onTimelineMove);
    window.addEventListener("pointerup", stopTimelineResize);
    window.addEventListener("pointercancel", stopTimelineResize);
    return () => {
      window.removeEventListener("pointermove", onTimelineMove);
      window.removeEventListener("pointerup", stopTimelineResize);
      window.removeEventListener("pointercancel", stopTimelineResize);
    };
  }, [resizingTimeline, onTimelineMove, stopTimelineResize]);

  const handleMediaOpen = async (rec) => {
    if (!onOpenRecording || String(rec.id) === String(recording?.id)) return;
    if (history.past.length > 0 && !window.confirm("Open another recording? Unexported edits will be discarded.")) return;
    stopPlayback();
    await onOpenRecording(rec);
  };

  const handleAnalyzeVideoForAi = useCallback(async () => {
    if (!recording?.blob) return;
    setAiState((s) => ({ ...s, analyzing: true }));
    try {
      const frames = await sampleVideoFramesForAi(recording.blob, activeSegments, 14);
      const res = await api.post(
        "/ai/analyze",
        {
          duration: Math.max(0.5, editedDuration),
          title: title || "Screen Recording",
          tone: aiState.tone,
          transcriptHint: aiState.transcriptHint || "",
          frames,
        },
        { timeout: 120000 }
      );
      const beats = res.data?.beats;
      if (!Array.isArray(beats) || beats.length === 0) {
        throw new Error("AI returned an empty script. Please try again.");
      }
      const summary = res.data?.summary || "";
      setAiState((s) => ({
        ...s,
        analyzing: false,
        summary,
        beats,
        lastBeatTimings: null,
        messages: [
          ...s.messages,
          { role: "assistant", content: summary ? `Analyzed video: ${summary}` : `Generated ${beats.length} script beats.` },
        ],
      }));
      toast.success(`Generated ${beats.length} script beats`);
    } catch (err) {
      setAiState((s) => ({ ...s, analyzing: false }));
      toast.error(err?.response?.data?.detail || errMsg(err));
    }
  }, [recording?.blob, activeSegments, editedDuration, title, aiState.tone, aiState.transcriptHint]);

  const handleAiChatRefine = useCallback(
    async (userPrompt) => {
      const clean = String(userPrompt || "").trim();
      if (!clean) return;
      const nextMessages = [...aiState.messages, { role: "user", content: clean }];
      setAiState((s) => ({ ...s, chatting: true, messages: nextMessages }));
      try {
        const res = await api.post(
          "/ai/chat",
          {
            duration: Math.max(0.5, editedDuration),
            title: title || "Screen Recording",
            beats: aiState.beats,
            messages: nextMessages,
            userPrompt: clean,
          },
          { timeout: 90000 }
        );
        const updatedBeats = res.data?.beats;
        if (!Array.isArray(updatedBeats) || updatedBeats.length === 0) {
          throw new Error("AI returned an empty script update. Existing script preserved.");
        }
        const reply = res.data?.reply || "Updated script.";
        setAiState((s) => ({
          ...s,
          chatting: false,
          beats: updatedBeats,
          lastBeatTimings: null,
          messages: [...nextMessages, { role: "assistant", content: reply }],
        }));
      } catch (err) {
        setAiState((s) => ({ ...s, chatting: false }));
        toast.error(err?.response?.data?.detail || errMsg(err));
      }
    },
    [aiState.messages, aiState.beats, editedDuration, title]
  );

  const handleGenerateAiVoiceover = useCallback(async () => {
    if (!aiState.beats.length) {
      toast.error("Analyze the video or add at least one script beat first.");
      return;
    }
    stopPlayback();
    setAiState((s) => ({ ...s, synthesizing: true }));
    try {
      const res = await api.post(
        "/ai/voiceover",
        {
          beats: aiState.beats,
          voiceName: aiState.voiceName,
          paceMode: aiState.paceMode,
        },
        { timeout: 120000 }
      );
      const { audioBase64, beatTimings, provider } = res.data || {};
      if (!audioBase64) throw new Error("No voiceover audio returned");

      const file = base64WavToFile(audioBase64, "AI Voiceover.wav");
      const probed = await probeAudioFile(file);
      const timingMap = new Map((beatTimings || []).map((t) => [t.id, t]));
      const syncedBeats =
        aiState.paceMode === "extend"
          ? aiState.beats.map((b) => {
              const t = timingMap.get(b.id);
              return t ? { ...b, startTime: t.startTime, endTime: t.endTime } : b;
            })
          : aiState.beats;

      const generatedCaptions = aiState.autoCaptions
        ? buildTextOverlaysFromBeats(syncedBeats, beatTimings)
        : null;

      commitEdl((prev) => ({
        ...prev,
        audio: {
          ...prev.audio,
          extraTrack: {
            name: file.name,
            url: URL.createObjectURL(file),
            file,
            volume: prev.audio?.extraTrack?.volume ?? 1,
            startAt: 0,
            loop: false,
            duration: probed.duration || res.data.totalDuration || 0,
            peaks: probed.peaks || [],
          },
        },
        textOverlays: generatedCaptions
          ? mergeAiTextOverlays(prev.textOverlays, generatedCaptions)
          : prev.textOverlays,
      }));

      setAiState((s) => ({
        ...s,
        synthesizing: false,
        beats: syncedBeats,
        lastBeatTimings: beatTimings || null,
      }));
      const suffix = provider === "system" ? " (local voice — Gemini TTS quota reached)" : "";
      toast.success(
        aiState.autoCaptions
          ? `Voiceover & synced Text captions added to timeline!${suffix}`
          : `AI Voiceover added to Audio track!${suffix}`
      );
    } catch (err) {
      setAiState((s) => ({ ...s, synthesizing: false }));
      toast.error(err?.response?.data?.detail || errMsg(err));
    }
  }, [aiState.beats, aiState.voiceName, aiState.paceMode, aiState.autoCaptions, stopPlayback, commitEdl]);

  const handleResyncAiCaptions = useCallback(() => {
    if (!aiState.beats.length) return;
    const generated = buildTextOverlaysFromBeats(aiState.beats, aiState.lastBeatTimings);
    commitEdl((prev) => ({
      ...prev,
      textOverlays: mergeAiTextOverlays(prev.textOverlays, generated),
    }));
    toast.success(`Synced ${generated.length} caption overlays to Text track`);
  }, [aiState.beats, aiState.lastBeatTimings, commitEdl]);

  return (
    <section
      ref={editorRef}
      className={`flex flex-col overflow-hidden rounded-2xl border border-[#343434] bg-[#080808] text-[#F5F5F5] shadow-2xl shadow-black/40 transition-all duration-200 ${immersive || isFullscreen ? "h-[100dvh] rounded-none border-0 shadow-none" : "h-[min(88dvh,860px)]"}`}
    >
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
      <audio
        ref={extraAudioRef}
        src={activeEdl.audio?.extraTrack?.url || undefined}
        loop={Boolean(activeEdl.audio?.extraTrack?.loop)}
        preload="auto"
        className="hidden"
      />

      {/* COMPACT PROJECT HEADER */}
      <header className="flex min-h-14 flex-wrap items-center justify-between gap-2 border-b border-[#343434] bg-[#171717] px-3 py-2">
        <div className="flex min-w-0 flex-1 items-center gap-2">
          <button
            type="button"
            onClick={() => {
              if (history.past.length > 0 && !window.confirm("Leave editor? Unexported edits will be discarded. Original recording stays intact.")) return;
              stopPlayback();
              onBack();
            }}
            className="grid h-8 w-8 shrink-0 place-items-center rounded-lg text-[#A1A1AA] transition hover:bg-[#292929] hover:text-white"
            title="Back to recordings"
            aria-label="Back to recordings"
          >
            <ArrowLeft size={16} />
          </button>
          <div className="h-6 w-px bg-[#343434]" />
          <input
            aria-label="Project name"
            value={title}
            maxLength={100}
            onChange={(e) => setTitle(e.target.value)}
            className="min-w-0 max-w-sm flex-1 rounded-lg border border-transparent bg-transparent px-2 py-1.5 text-sm font-bold text-[#F5F5F5] outline-none transition hover:border-[#343434] focus:border-[#F5D66E]/70 focus:bg-[#202020]"
          />
          <span className="hidden items-center gap-1.5 whitespace-nowrap text-[11px] text-[#888] md:flex">
            <span className={`h-1.5 w-1.5 rounded-full ${history.past.length ? "bg-[#F5D66E]" : "bg-emerald-500"}`} />
            {history.past.length ? "Unsaved edits" : "Original preserved"}
          </span>
        </div>

        <div className="flex items-center gap-1.5">
          <button type="button" onClick={handleUndo} disabled={!history.past.length} title="Undo (Ctrl+Z)" aria-label="Undo"
            className="grid h-8 w-8 place-items-center rounded-lg text-[#A1A1AA] transition hover:bg-[#292929] hover:text-white disabled:opacity-30">
            <Undo2 size={15} />
          </button>
          <button type="button" onClick={handleRedo} disabled={!history.future.length} title="Redo (Ctrl+Y)" aria-label="Redo"
            className="grid h-8 w-8 place-items-center rounded-lg text-[#A1A1AA] transition hover:bg-[#292929] hover:text-white disabled:opacity-30">
            <Redo2 size={15} />
          </button>
          <button type="button" onClick={downloadOriginal} title="Download original" aria-label="Download original"
            className="hidden h-8 w-8 place-items-center rounded-lg text-[#A1A1AA] transition hover:bg-[#292929] hover:text-white sm:grid">
            <Download size={15} />
          </button>
          <Button type="button" onClick={() => { stopPlayback(); setExportOpen(true); }} disabled={loadingMedia} className="!rounded-lg !px-4 !py-2 text-xs">
            <Film size={14} /> Export
          </Button>
          <button
            type="button"
            onClick={() => {
              if (setImmersive) setImmersive(!immersive);
            }}
            disabled={!setImmersive}
            title={immersive ? "Exit immersive mode" : "Enter immersive mode"}
            className="grid h-8 w-8 place-items-center rounded-lg text-[#A1A1AA] transition hover:bg-[#292929] hover:text-white disabled:opacity-30"
          >
            {immersive ? <Minimize size={15} /> : <Maximize size={15} />}
          </button>
          <button
            type="button"
            onClick={() => setInspectorOpen(!inspectorOpen)}
            title={inspectorOpen ? "Collapse properties" : "Expand properties"}
            className="grid h-8 w-8 place-items-center rounded-lg text-[#A1A1AA] transition hover:bg-[#292929] hover:text-white"
          >
            {inspectorOpen ? <Minimize size={15} /> : <Plus size={15} />}
          </button>
          <button
            type="button"
            onClick={() => {
              if (activeTool !== "media") setActiveTool("media");
              setMediaPanelOpen(!mediaPanelOpen);
            }}
            title={mediaPanelOpen ? "Collapse media panel" : "Expand media panel"}
            className="grid h-8 w-8 place-items-center rounded-lg text-[#A1A1AA] transition hover:bg-[#292929] hover:text-white"
          >
            {mediaPanelOpen ? <Film size={15} /> : <Plus size={15} />}
          </button>
        </div>
      </header>

      {loadingMedia ? (
        <div className="grid min-h-[420px] place-items-center text-[#A1A1AA]">
          <div className="flex flex-col items-center gap-3">
            <Loader2 size={28} className="animate-spin text-[#F5D66E]" />
            <span className="text-sm font-semibold">Loading recording into browser editor...</span>
          </div>
        </div>
      ) : (
        <>
          {/* PROFESSIONAL WORKSPACE */}
          <div
            className="flex flex-1 min-h-0 flex-col overflow-hidden transition-all duration-200 lg:flex-row"
          >
            {/* VERTICAL EDITING TOOLBAR */}
            <aside
              aria-label="Editing tools"
              className="flex shrink-0 flex-row gap-1 overflow-x-auto border-b border-[#343434] bg-[#171717] p-1.5 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden lg:w-[74px] lg:flex-col lg:overflow-y-auto lg:border-b-0 lg:border-r"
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
                    onClick={() => {
                      setActiveTool(tool.id);
                      if (tool.id === "media") {
                        setMediaPanelOpen(true);
                      } else {
                        setInspectorOpen(true);
                      }
                    }}
                    title={tool.label}
                    aria-pressed={active}
                    className={`relative flex h-[46px] w-[58px] shrink-0 flex-col items-center justify-center gap-0.5 rounded-lg text-[10px] font-semibold transition lg:w-full ${
                      active
                        ? "bg-[#F5D66E]/15 text-[#F5D66E]"
                        : "text-[#888] hover:bg-[#292929] hover:text-[#F5F5F5]"
                    }`}
                  >
                    {active && <span className="absolute left-0 top-1.5 h-[calc(100%-12px)] w-0.5 rounded-full bg-[#F5D66E] lg:left-[-6px]" />}
                    <Icon size={16} />
                    <span>{tool.label}</span>
                  </button>
                );
              })}
            </aside>

            {activeTool === "media" && (
              <div
                className={`flex shrink-0 flex-col border-b border-[#343434] bg-[#171717] transition-all duration-200 ${mediaPanelOpen ? "w-full lg:w-[290px] xl:w-[320px] max-h-[40vh] lg:max-h-none overflow-hidden lg:border-b-0 lg:border-r" : "w-0 min-w-0 overflow-hidden opacity-0 pointer-events-none"}`}
              >
                <MediaLibraryPanel currentRecordingId={recording?.id} onOpenRecording={onOpenRecording ? handleMediaOpen : null} />
              </div>
            )}

            {/* CENTRAL VIDEO PREVIEW */}
            <div className={`flex min-w-0 min-h-0 flex-1 flex-col bg-[#101010] p-1.5 sm:p-2 ${immersive ? "p-1" : ""}`}>
              <div
                ref={previewStageRef}
                className={`relative flex min-h-0 flex-1 items-center justify-center overflow-hidden rounded-xl border border-[#292929] bg-black shadow-inner transition-all duration-200 ${immersive ? "rounded-none border-0 shadow-none" : ""}`}
              >
                <div style={canvasBoxStyle} className="relative shrink-0">
                  <canvas
                    ref={canvasRef}
                    width={previewDims.width}
                    height={previewDims.height}
                    onClick={togglePlay}
                    className="block h-full w-full cursor-pointer"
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

              {/* COMPACT TRANSPORT CONTROLS */}
              <div className="mt-1.5 flex h-[38px] shrink-0 items-center gap-2 rounded-lg border border-[#343434] bg-[#171717] px-2.5 py-1">
                <div className="flex items-center gap-1 shrink-0">
                  <button type="button" onClick={() => stepFrame(-1)} aria-label="Previous frame" title="Previous frame"
                    className="grid h-7 w-7 place-items-center rounded-md text-[#A1A1AA] hover:bg-[#292929] hover:text-white">
                    <SkipBack size={14} />
                  </button>
                  <button type="button" onClick={togglePlay} aria-label={isPlaying ? "Pause" : "Play"}
                    className="grid h-7 w-7 place-items-center rounded-md bg-[#F5D66E] text-[#080808] shadow-sm shadow-[#F5D66E]/15 transition hover:bg-[#e8c658]">
                    {isPlaying ? <Pause size={14} /> : <Play size={14} className="translate-x-0.5" />}
                  </button>
                  <button type="button" onClick={() => stepFrame(1)} aria-label="Next frame" title="Next frame"
                    className="grid h-7 w-7 place-items-center rounded-md text-[#A1A1AA] hover:bg-[#292929] hover:text-white">
                    <SkipForward size={14} />
                  </button>
                  <div className="ml-1.5 font-mono text-[11px] tabular-nums">
                    <span className="font-bold text-[#F5F5F5]">{formatTimestamp(editedTime)}</span>
                    <span className="mx-1 text-[#555]">/</span>
                    <span className="text-[#888]">{formatTimestamp(editedDuration)}</span>
                  </div>
                </div>

                <input
                  type="range"
                  min="0"
                  max={Math.max(0.01, editedDuration)}
                  step="0.01"
                  value={Math.min(editedTime, editedDuration)}
                  aria-label="Playback progress"
                  onChange={(e) => { stopPlayback(); seekToEditedTime(Number(e.target.value)); }}
                  className="h-1 min-w-[60px] flex-1 cursor-pointer accent-[#F5D66E]"
                />

                <div className="flex items-center gap-1.5 shrink-0">
                  {(() => {
                    const activeSegIdx = Math.max(0, activeSegments.findIndex((s) => s.id === selectedSegmentId));
                    const activeSeg = activeSegments[activeSegIdx] || activeSegments[0];
                    const currentSpeed = normalizeSegmentSpeed(activeSeg?.speed);
                    return (
                      <div
                        className="hidden items-center rounded-md border border-[#343434] bg-[#202020] p-0.5 sm:flex"
                        role="group"
                        aria-label={activeSegments.length > 1 ? `Speed for Clip ${activeSegIdx + 1}` : "Video speed"}
                        title={activeSegments.length > 1 ? `Speed for Clip ${activeSegIdx + 1}` : "Video playback & export speed"}
                      >
                        {SPEED_PRESETS.map((spd) => {
                          const active = Math.abs(currentSpeed - spd) < 0.01;
                          return (
                            <button
                              key={spd}
                              type="button"
                              onClick={() => handleChangeSegmentSpeed(activeSeg?.id, spd)}
                              aria-pressed={active}
                              className={`rounded px-1.5 py-0.5 font-mono text-[10px] font-bold transition ${
                                active
                                  ? "bg-[#F5D66E] text-[#080808]"
                                  : "text-[#A1A1AA] hover:text-white"
                              }`}
                            >
                              {spd}x
                            </button>
                          );
                        })}
                      </div>
                    );
                  })()}
                  <button type="button" onClick={() => setPreviewMuted((m) => !m)} aria-label={previewMuted ? "Unmute preview" : "Mute preview"}
                    className="rounded-md p-1 text-[#A1A1AA] hover:bg-[#292929] hover:text-white">
                    {previewMuted || previewVolume === 0 ? <VolumeX size={15} /> : <Volume2 size={15} />}
                  </button>
                  <input type="range" min="0" max="1" step="0.05" value={previewMuted ? 0 : previewVolume} aria-label="Preview volume"
                    onChange={(e) => { setPreviewMuted(false); setPreviewVolume(Number(e.target.value)); }}
                    className="h-1 w-14 accent-[#F5D66E] sm:w-16" />
                  <button type="button" onClick={toggleFullscreen} aria-label={isFullscreen ? "Exit fullscreen" : "Fullscreen preview"}
                    className="rounded-md p-1 text-[#A1A1AA] hover:bg-[#292929] hover:text-white">
                    {isFullscreen ? <Minimize size={14} /> : <Maximize size={14} />}
                  </button>
                </div>
              </div>
            </div>

            {/* CONTEXT-SENSITIVE PROPERTIES INSPECTOR (hidden in Media view) */}
            {activeTool !== "media" && (
            <aside
              className={`w-full shrink-0 overflow-y-auto border-t border-[#343434] bg-[#171717] [scrollbar-width:thin] [scrollbar-color:#343434_transparent] transition-all duration-200 ${inspectorOpen ? "max-h-[42vh] p-4 lg:max-h-full lg:min-h-0 lg:w-[290px] lg:border-l lg:border-t-0 xl:w-[310px] opacity-100 pointer-events-auto" : "h-0 w-0 min-h-0 p-0 lg:w-0 xl:w-0 border-0 opacity-0 pointer-events-none"}`}
            >
              <div className="mb-4 flex items-center justify-between border-b border-[#343434] pb-3">
                <h2 className="text-xs font-bold uppercase tracking-[0.14em] text-[#F5F5F5]">Properties</h2>
                <span className="rounded-md bg-[#292929] px-2 py-0.5 text-[10px] capitalize text-[#A1A1AA]">{activeTool}</span>
              </div>
              {activeTool === "media" && mediaInfo && (
                <dl className="mb-5 space-y-2 rounded-xl border border-[#343434] bg-[#202020] p-3 text-xs">
                  <div className="flex justify-between gap-3"><dt className="text-[#888]">Resolution</dt><dd className="font-mono text-[#F5F5F5]">{mediaInfo.width}×{mediaInfo.height}</dd></div>
                  <div className="flex justify-between gap-3"><dt className="text-[#888]">Duration</dt><dd className="font-mono text-[#F5F5F5]">{formatTimestamp(mediaInfo.duration)}</dd></div>
                  <div className="flex justify-between gap-3"><dt className="text-[#888]">Source size</dt><dd className="font-mono text-[#F5F5F5]">{fmtBytes(recording.blob.size)}</dd></div>
                  <div className="flex justify-between gap-3"><dt className="text-[#888]">Audio</dt><dd className="text-[#F5F5F5]">{mediaInfo.hasAudio ? "Available" : "None"}</dd></div>
                </dl>
              )}
              <ToolPanels
                activeTool={activeTool}
                onSwitchTool={(nextTool) => {
                  setActiveTool(nextTool);
                  if (nextTool === "media") setMediaPanelOpen(true);
                  else setInspectorOpen(true);
                }}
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
                onApplySegments={(segs, nextSelectedId) => {
                  stopPlayback();
                  setDraftSegments(null);
                  commitEdl((prev) => ({ ...prev, segments: segs }));
                  if (nextSelectedId) setSelectedSegmentId(nextSelectedId);
                }}
                onSplitAtPlayhead={handleSplitAtPlayhead}
                onOpenInsertClip={(idx) => setInsertModalIndex(idx)}
                onOpenTransitionModal={(seamIndex, initialTransition) =>
                  setTransitionModalState({ seamIndex, initialTransition })
                }
                onDeleteSelected={handleDeleteSelected}
                onResetTrim={handleResetTrim}
                onChangeSegmentSpeed={handleChangeSegmentSpeed}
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
                selectedEffectId={selectedEffectId}
                onSelectEffect={setSelectedEffectId}
                onUpdateEffectSegments={(effectSegments) => {
                  draftEffectsRef.current = null;
                  setDraftEffects(null);
                  commitEdl((prev) => ({ ...prev, effectSegments }));
                }}
                aiState={aiState}
                onUpdateAiState={(patch) => setAiState((s) => ({ ...s, ...patch }))}
                onAnalyzeVideoForAi={handleAnalyzeVideoForAi}
                onAiChatRefine={handleAiChatRefine}
                onGenerateAiVoiceover={handleGenerateAiVoiceover}
                onResyncAiCaptions={handleResyncAiCaptions}
                onUpdateCursorHighlight={(cursorHighlight) =>
                  commitEdl((prev) => ({ ...prev, cursorHighlight }))
                }
              />
            </aside>
            )}
          </div>

          <div
            className="w-full shrink-0 cursor-row-resize select-none py-0.5 hover:bg-[#F5D66E]/30"
            onPointerDown={startTimelineResize}
            title="Resize timeline"
            aria-label="Resize timeline"
          />
          <div
            ref={timelineWrapperRef}
            className={`shrink-0 overflow-hidden transition-height duration-200 ${timelineOpen ? "" : "h-0 opacity-0 pointer-events-none"}`}
            style={{ height: timelineOpen && timelineHeight ? `${Math.max(202, timelineHeight)}px` : undefined }}
          >
            {/* COMPATIBLE MULTI-LANE TIMELINE */}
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
              onReorderSegments={(nextSegs, movedId, mode = "insert") => {
                stopPlayback();
                setDraftSegments(null);
                commitEdl((prev) => ({ ...prev, segments: nextSegs }));
                if (movedId) {
                  setSelectedSegmentId(movedId);
                  const movedLayout = getSegmentLayouts(nextSegs).find((s) => s.id === movedId);
                  if (movedLayout) seekToEditedTime(movedLayout.editedStart);
                }
                toast.success(mode === "swap" ? "Swapped clips" : "Inserted clip into new position");
              }}
              onSplitAtPlayhead={handleSplitAtPlayhead}
              onOpenInsertClip={(idx) => setInsertModalIndex(idx)}
              onOpenTransitionModal={(seamIndex, initialTransition) =>
                setTransitionModalState({ seamIndex, initialTransition })
              }
              onDeleteSelected={handleDeleteSelected}
              onResetAll={handleResetAll}
              canReset={history.past.length > 0}
              thumbnails={thumbnails}
              audio={activeEdl.audio}
              textOverlays={activeEdl.textOverlays}
              selectedTextId={selectedTextId}
              onSelectText={setSelectedTextId}
              onChangeTextOverlays={(nextTexts) => {
                if (isPlayingRef.current) stopPlayback();
                draftTextsRef.current = nextTexts;
                setDraftTexts(nextTexts);
              }}
              onCommitTextOverlays={() => {
                const next = draftTextsRef.current;
                if (!next) return;
                draftTextsRef.current = null;
                setDraftTexts(null);
                commitEdl((prev) => ({ ...prev, textOverlays: next }));
              }}
              onSelectTextTool={() => {
                setActiveTool("text");
                setInspectorOpen(true);
              }}
              blurRegions={activeEdl.blurRegions}
              selectedBlurId={selectedBlurId}
              onSelectBlur={setSelectedBlurId}
              onChangeBlurRegions={(nextBlurs) => {
                if (isPlayingRef.current) stopPlayback();
                draftBlursRef.current = nextBlurs;
                setDraftBlurs(nextBlurs);
              }}
              onCommitBlurRegions={() => {
                const next = draftBlursRef.current;
                if (!next) return;
                draftBlursRef.current = null;
                setDraftBlurs(null);
                commitEdl((prev) => ({ ...prev, blurRegions: next }));
              }}
              onSelectBlurTool={() => {
                setActiveTool("blur");
                setInspectorOpen(true);
              }}
              effectSegments={activeEdl.effectSegments}
              selectedEffectId={selectedEffectId}
              onSelectEffect={setSelectedEffectId}
              onChangeEffectSegments={(nextEffects) => {
                if (isPlayingRef.current) stopPlayback();
                draftEffectsRef.current = nextEffects;
                setDraftEffects(nextEffects);
              }}
              onCommitEffectSegments={() => {
                const next = draftEffectsRef.current;
                if (!next) return;
                draftEffectsRef.current = null;
                setDraftEffects(null);
                commitEdl((prev) => ({ ...prev, effectSegments: next }));
              }}
              onSelectEffectsTool={() => {
                setActiveTool("effects");
                setInspectorOpen(true);
              }}
              hasAudio={mediaInfo.hasAudio}
              audioPeaks={mediaInfo.audioPeaks}
              onSelectAudioTool={() => {
                setActiveTool("audio");
                setInspectorOpen(true);
              }}
              zoom={zoom}
              onZoomChange={setZoom}
            />
          </div>
        </>
      )}

      <ExportModal
        open={exportOpen}
        onClose={() => setExportOpen(false)}
        sourceBlob={recording.blob}
        mediaSources={mediaSourcesRef.current}
        mediaInfo={mediaInfo}
        edl={activeEdl}
        title={title}
        onSavedToLibrary={onSavedToLibrary}
      />
      <InsertClipModal
        open={insertModalIndex !== null}
        insertIndex={insertModalIndex ?? activeSegments.length}
        totalClips={activeSegments.length}
        onClose={() => setInsertModalIndex(null)}
        onInsertClip={handleInsertClipAt}
      />
      <TransitionModal
        open={transitionModalState !== null}
        seamIndex={transitionModalState?.seamIndex ?? 0}
        initialTransition={transitionModalState?.initialTransition}
        onClose={() => setTransitionModalState(null)}
        onApply={handleApplySeamTransition}
      />
    </section>
  );
}
