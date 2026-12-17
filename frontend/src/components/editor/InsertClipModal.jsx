import { memo, useEffect, useMemo, useRef, useState } from "react";
import toast from "react-hot-toast";
import { CheckCircle2, Film, FolderUp, Library, Loader2, Search, Sparkles, Upload, X } from "lucide-react";
import { useAuth } from "../../AuthContext";
import { fmtDuration } from "../../constants";
import { MIN_SEGMENT_DURATION, formatTimestamp, nextId } from "../../editor/edl";
import { probeVideoBlob } from "../../editor/mediaProbe";
import {
  DEFAULT_TRANSITION_DIRECTION,
  DEFAULT_TRANSITION_DURATION,
  getTransitionPreset,
} from "../../editor/transitionCatalog";
import {
  fetchRecordingBlob,
  getRecordingFormat,
  getRecordingThumbnailUrls,
  listUserRecordings,
} from "../../utils/recordingsApi";
import TransitionPickerGrid from "./TransitionPickerGrid";

const LibraryThumb = memo(function LibraryThumb({ src, title }) {
  const hostRef = useRef(null);
  const [visible, setVisible] = useState(false);

  useEffect(() => {
    const el = hostRef.current;
    if (!el || !src || typeof IntersectionObserver === "undefined") return;
    const obs = new IntersectionObserver(
      ([entry]) => {
        if (entry.isIntersecting) {
          setVisible(true);
          obs.disconnect();
        }
      },
      { rootMargin: "100px" }
    );
    obs.observe(el);
    return () => obs.disconnect();
  }, [src]);

  return (
    <div ref={hostRef} className="relative aspect-video w-full overflow-hidden rounded-lg bg-[#0d0d0d]">
      {src && visible ? (
        <video
          src={`${src}#t=0.1`}
          preload="metadata"
          muted
          playsInline
          aria-label={`${title} thumbnail`}
          className="h-full w-full object-cover"
        />
      ) : (
        <div className="grid h-full w-full place-items-center text-[#555]">
          <Film size={20} />
        </div>
      )}
    </div>
  );
});

export default function InsertClipModal({
  open,
  insertIndex,
  totalClips,
  onClose,
  onInsertClip,
}) {
  const { user } = useAuth();
  const fileInputRef = useRef(null);
  const [tab, setTab] = useState("device"); // device | library | transition
  const [busyLabel, setBusyLabel] = useState("");
  const [error, setError] = useState("");
  const [stagedClip, setStagedClip] = useState(null);

  // Transition options (default hard cut)
  const [transitionType, setTransitionType] = useState("none");
  const [transitionDuration, setTransitionDuration] = useState(DEFAULT_TRANSITION_DURATION);
  const [transitionDirection, setTransitionDirection] = useState(DEFAULT_TRANSITION_DIRECTION);
  const [applyTo, setApplyTo] = useState("entry"); // entry | exit | both

  const [libraryItems, setLibraryItems] = useState(null);
  const [thumbUrls, setThumbUrls] = useState({});
  const [libraryLoading, setLibraryLoading] = useState(false);
  const [libraryQuery, setLibraryQuery] = useState("");

  useEffect(() => {
    if (!open) return;
    setError("");
    setBusyLabel("");
    setStagedClip(null);
    setTransitionType("none");
    setTransitionDuration(DEFAULT_TRANSITION_DURATION);
    setTransitionDirection(DEFAULT_TRANSITION_DIRECTION);
    setApplyTo("entry");
    if (tab === "transition") setTab("device");
    const onKey = (e) => {
      if (e.key === "Escape" && !busyLabel) onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open]);

  useEffect(() => {
    if (!open || libraryItems !== null) return;
    let active = true;
    setLibraryLoading(true);
    listUserRecordings(user?.id)
      .then((recs) => {
        if (!active) return;
        setLibraryItems(recs);
        setLibraryLoading(false);
        getRecordingThumbnailUrls(recs)
          .then((urls) => {
            if (active) setThumbUrls(urls || {});
          })
          .catch(() => {});
      })
      .catch((err) => {
        if (active) {
          setError(err?.message || "Failed to load Vertex Connect library.");
          setLibraryItems([]);
          setLibraryLoading(false);
        }
      });
    return () => {
      active = false;
    };
  }, [open, libraryItems, user?.id]);

  const filteredLibrary = useMemo(() => {
    const q = libraryQuery.trim().toLowerCase();
    const list = libraryItems || [];
    if (!q) return list;
    return list.filter((r) => String(r.title || "").toLowerCase().includes(q));
  }, [libraryItems, libraryQuery]);

  if (!open) return null;

  const insertPositionLabel =
    insertIndex > 0 && insertIndex < totalClips
      ? `Between Clip ${insertIndex} & Clip ${insertIndex + 1}`
      : `At position ${insertIndex + 1}`;

  const handleLocalFile = async (file) => {
    if (!file) return;
    setError("");
    setBusyLabel(`Loading ${file.name}...`);
    try {
      const info = await probeVideoBlob(file, { mimeType: file.type });
      if (!info.duration || info.duration < MIN_SEGMENT_DURATION) {
        throw new Error(`Video must be at least ${MIN_SEGMENT_DURATION}s long.`);
      }
      if (stagedClip?.url) URL.revokeObjectURL(stagedClip.url);
      const sourceId = nextId("src");
      const url = URL.createObjectURL(file);
      setStagedClip({
        sourceId,
        sourceLabel: file.name.replace(/\.[^/.]+$/, "") || "Uploaded clip",
        blob: file,
        url,
        duration: info.duration,
        width: info.width,
        height: info.height,
        hasAudio: info.hasAudio,
      });
      setTab("transition");
    } catch (err) {
      setError(err?.message || "Could not load selected video file.");
    } finally {
      setBusyLabel("");
      if (fileInputRef.current) fileInputRef.current.value = "";
    }
  };

  const handlePickLibraryItem = async (rec) => {
    if (!rec || busyLabel) return;
    setError("");
    setBusyLabel(`Downloading "${rec.title}"...`);
    try {
      const blob = await fetchRecordingBlob(rec, (pct) => {
        setBusyLabel(`Downloading "${rec.title}" (${pct}%)...`);
      });
      setBusyLabel(`Preparing "${rec.title}"...`);
      const info = await probeVideoBlob(blob, {
        duration: rec.duration_seconds,
        width: rec.width,
        height: rec.height,
        fps: rec.fps,
        mimeType: rec.mime_type,
      });
      if (!info.duration || info.duration < MIN_SEGMENT_DURATION) {
        throw new Error(`Recording must be at least ${MIN_SEGMENT_DURATION}s long.`);
      }
      if (stagedClip?.url) URL.revokeObjectURL(stagedClip.url);
      const sourceId = nextId("src");
      const url = URL.createObjectURL(blob);
      setStagedClip({
        sourceId,
        sourceLabel: rec.title || "Library clip",
        blob,
        url,
        duration: info.duration,
        width: info.width,
        height: info.height,
        hasAudio: info.hasAudio,
      });
      setTab("transition");
    } catch (err) {
      const msg = err?.message || "Could not insert library recording.";
      setError(msg);
      toast.error(msg);
    } finally {
      setBusyLabel("");
    }
  };

  const handleCancel = () => {
    if (busyLabel) return;
    if (stagedClip?.url) URL.revokeObjectURL(stagedClip.url);
    setStagedClip(null);
    onClose();
  };

  const handleConfirmInsert = () => {
    if (!stagedClip) return;
    const entryTransition = applyTo === "entry" || applyTo === "both" ? transitionType : "none";
    const exitTransition = applyTo === "exit" || applyTo === "both" ? transitionType : "none";
    onInsertClip(insertIndex, {
      ...stagedClip,
      entryTransition,
      exitTransition,
      transitionDirection,
      transitionDuration,
    });
    setStagedClip(null);
    onClose();
  };

  const activePreset = getTransitionPreset(transitionType);

  return (
    <div
      onClick={handleCancel}
      className="fixed inset-0 z-50 grid place-items-center bg-black/75 p-4 backdrop-blur-sm"
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="insert-clip-modal-title"
        onClick={(e) => e.stopPropagation()}
        className="flex max-h-[90vh] w-full max-w-2xl flex-col overflow-hidden rounded-2xl border border-[#262626] bg-[#141414] text-white shadow-2xl shadow-black/80"
      >
        {/* Header */}
        <div className="flex items-center justify-between border-b border-[#262626] px-5 py-3.5">
          <div>
            <h2 id="insert-clip-modal-title" className="text-base font-extrabold text-white">
              Insert Clip & Transition
            </h2>
            <p className="mt-0.5 text-xs text-[#9ca3af]">{insertPositionLabel}</p>
          </div>
          <button
            type="button"
            disabled={Boolean(busyLabel)}
            onClick={handleCancel}
            aria-label="Close insert clip dialog"
            className="rounded-lg p-1.5 text-[#9ca3af] transition hover:bg-[#262626] hover:text-white disabled:opacity-40"
          >
            <X size={18} />
          </button>
        </div>

        {/* Selected Clip Banner */}
        {stagedClip && (
          <div className="flex items-center justify-between gap-3 border-b border-[#262626] bg-[#1C1C1C] px-5 py-2.5 text-xs">
            <div className="flex min-w-0 items-center gap-2">
              <CheckCircle2 size={15} className="shrink-0 text-[#FACC15]" />
              <span className="truncate font-bold text-white">{stagedClip.sourceLabel}</span>
              <span className="shrink-0 rounded bg-[#141414] px-1.5 py-0.5 font-mono text-[10px] text-[#FACC15]">
                {formatTimestamp(stagedClip.duration)}
              </span>
              {stagedClip.width > 0 && (
                <span className="hidden shrink-0 font-mono text-[10px] text-[#9ca3af] sm:inline">
                  {stagedClip.width}×{stagedClip.height}
                </span>
              )}
            </div>
            <button
              type="button"
              onClick={() => setTab("device")}
              className="shrink-0 text-[11px] font-semibold text-[#FACC15] hover:underline"
            >
              Change clip
            </button>
          </div>
        )}

        {/* Navigation Tabs */}
        <div className="grid grid-cols-3 gap-2 border-b border-[#262626] bg-[#101010] p-3">
          <button
            type="button"
            disabled={Boolean(busyLabel)}
            onClick={() => {
              setTab("device");
              setError("");
            }}
            className={`flex items-center justify-center gap-1.5 rounded-xl border px-2.5 py-2 text-xs font-bold transition ${
              tab === "device"
                ? "border-[#FACC15] bg-[#FACC15] text-[#080808]"
                : "border-[#262626] bg-[#1a1a1a] text-[#d1d5db] hover:border-[#FACC15]/40 hover:text-white"
            }`}
          >
            <FolderUp size={14} /> Local Device
          </button>
          <button
            type="button"
            disabled={Boolean(busyLabel)}
            onClick={() => {
              setTab("library");
              setError("");
            }}
            className={`flex items-center justify-center gap-1.5 rounded-xl border px-2.5 py-2 text-xs font-bold transition ${
              tab === "library"
                ? "border-[#FACC15] bg-[#FACC15] text-[#080808]"
                : "border-[#262626] bg-[#1a1a1a] text-[#d1d5db] hover:border-[#FACC15]/40 hover:text-white"
            }`}
          >
            <Library size={14} /> Vertex Library
          </button>
          <button
            type="button"
            disabled={Boolean(busyLabel)}
            onClick={() => {
              setTab("transition");
              setError("");
            }}
            className={`flex items-center justify-center gap-1.5 rounded-xl border px-2.5 py-2 text-xs font-bold transition ${
              tab === "transition"
                ? "border-[#FACC15] bg-[#FACC15] text-[#080808]"
                : "border-[#262626] bg-[#1a1a1a] text-[#d1d5db] hover:border-[#FACC15]/40 hover:text-white"
            }`}
          >
            <Sparkles size={14} /> Transition ({activePreset.shortLabel})
          </button>
        </div>

        {/* Body */}
        <div className="min-h-0 flex-1 overflow-y-auto p-5 [scrollbar-width:thin] [scrollbar-color:#262626_transparent]">
          {error && (
            <div className="mb-4 rounded-xl border border-rose-500/40 bg-rose-500/10 px-3 py-2 text-xs text-rose-200">
              {error}
            </div>
          )}

          {busyLabel && (
            <div className="mb-4 flex items-center gap-2.5 rounded-xl border border-[#FACC15]/40 bg-[#FACC15]/10 px-3.5 py-2.5 text-xs font-semibold text-[#FACC15]">
              <Loader2 size={15} className="animate-spin shrink-0" />
              <span className="truncate">{busyLabel}</span>
            </div>
          )}

          {tab === "device" ? (
            <div className="space-y-3">
              <input
                ref={fileInputRef}
                type="file"
                accept="video/*,.mp4,.webm,.mov"
                onChange={(e) => handleLocalFile(e.target.files?.[0])}
                className="hidden"
              />
              <button
                type="button"
                disabled={Boolean(busyLabel)}
                onClick={() => fileInputRef.current?.click()}
                onDragOver={(e) => {
                  e.preventDefault();
                  e.stopPropagation();
                }}
                onDrop={(e) => {
                  e.preventDefault();
                  e.stopPropagation();
                  const f = e.dataTransfer?.files?.[0];
                  if (f) handleLocalFile(f);
                }}
                className="flex w-full flex-col items-center justify-center gap-3 rounded-2xl border-2 border-dashed border-[#262626] bg-[#1a1a1a] px-6 py-10 text-center transition hover:border-[#FACC15]/70 hover:bg-[#1e1e1e] disabled:opacity-50"
              >
                <div className="grid h-12 w-12 place-items-center rounded-full bg-[#FACC15]/15 text-[#FACC15]">
                  <Upload size={22} />
                </div>
                <div>
                  <div className="text-sm font-bold text-white">Choose or drop a video file</div>
                  <p className="mt-1 text-xs text-[#9ca3af]">
                    Supports MP4, WebM, MOV, and other browser-playable video formats
                  </p>
                </div>
                <span className="rounded-lg bg-[#FACC15] px-4 py-1.5 text-xs font-bold text-[#080808]">
                  Browse Local Video
                </span>
              </button>
            </div>
          ) : tab === "library" ? (
            <div className="space-y-3">
              <div className="relative">
                <Search
                  size={14}
                  className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-[#737373]"
                />
                <input
                  type="search"
                  value={libraryQuery}
                  onChange={(e) => setLibraryQuery(e.target.value)}
                  placeholder="Search saved recordings..."
                  aria-label="Search Vertex library recordings"
                  className="w-full rounded-xl border border-[#262626] bg-[#1a1a1a] py-2 pl-9 pr-3 text-xs text-white outline-none transition placeholder:text-[#737373] focus:border-[#FACC15]"
                />
              </div>

              <div className="max-h-72 overflow-y-auto pr-1 [scrollbar-width:thin] [scrollbar-color:#262626_transparent]">
                {libraryLoading ? (
                  <div className="grid place-items-center py-12">
                    <Loader2 size={24} className="animate-spin text-[#FACC15]" />
                  </div>
                ) : filteredLibrary.length === 0 ? (
                  <div className="rounded-xl border border-[#262626] bg-[#1a1a1a] py-10 text-center text-xs text-[#9ca3af]">
                    {libraryQuery
                      ? "No saved recordings match your search."
                      : "No saved recordings in your Vertex Connect library."}
                  </div>
                ) : (
                  <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
                    {filteredLibrary.map((rec) => {
                      const thumbUrl = rec.storage_path ? thumbUrls[rec.storage_path] : null;
                      return (
                        <button
                          key={rec.id}
                          type="button"
                          disabled={Boolean(busyLabel)}
                          onClick={() => handlePickLibraryItem(rec)}
                          className="group flex flex-col overflow-hidden rounded-xl border border-[#262626] bg-[#1a1a1a] p-2 text-left transition hover:border-[#FACC15]/70 hover:bg-[#202020] disabled:opacity-50"
                        >
                          <div className="relative w-full">
                            <LibraryThumb src={thumbUrl} title={rec.title} />
                            <span className="absolute bottom-1.5 right-1.5 rounded bg-black/80 px-1.5 py-0.5 font-mono text-[10px] font-bold text-[#FACC15]">
                              {fmtDuration(rec.duration_seconds || 0)}
                            </span>
                          </div>
                          <div className="mt-2 truncate text-xs font-bold text-white group-hover:text-[#FACC15]">
                            {rec.title}
                          </div>
                          <div className="mt-0.5 flex items-center justify-between text-[10px] text-[#9ca3af]">
                            <span>{getRecordingFormat(rec)}</span>
                            <span>{formatTimestamp(rec.duration_seconds || 0, false)}</span>
                          </div>
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>
            </div>
          ) : (
            <TransitionPickerGrid
              value={transitionType}
              duration={transitionDuration}
              direction={transitionDirection}
              applyTo={applyTo}
              showApplyTo
              onChangeType={setTransitionType}
              onChangeDuration={setTransitionDuration}
              onChangeDirection={setTransitionDirection}
              onChangeApplyTo={setApplyTo}
            />
          )}
        </div>

        {/* Footer */}
        <div className="flex items-center justify-between gap-2 border-t border-[#262626] bg-[#101010] px-5 py-3">
          <span className="text-[11px] text-[#9ca3af]">
            {stagedClip
              ? `Ready: ${stagedClip.sourceLabel} · ${activePreset.name}${
                  transitionType !== "none" ? ` (${transitionDuration}s)` : ""
                }`
              : "Select a video from Local Device or Vertex Library"}
          </span>
          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={Boolean(busyLabel)}
              onClick={handleCancel}
              className="rounded-xl border border-[#262626] bg-[#1C1C1C] px-3.5 py-2 text-xs font-semibold text-[#d1d5db] transition hover:text-white disabled:opacity-40"
            >
              Cancel
            </button>
            <button
              type="button"
              disabled={!stagedClip || Boolean(busyLabel)}
              onClick={handleConfirmInsert}
              className="rounded-xl bg-[#FACC15] px-4 py-2 text-xs font-bold text-[#080808] transition hover:bg-[#fde047] disabled:cursor-not-allowed disabled:opacity-40"
            >
              Insert Clip
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
