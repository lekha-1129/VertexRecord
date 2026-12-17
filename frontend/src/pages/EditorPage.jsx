import { useCallback, useEffect, useRef, useState } from "react";
import { Link, useLocation, useNavigate, useOutletContext, useParams } from "react-router-dom";
import { motion } from "framer-motion";
import toast from "react-hot-toast";
import { AlertCircle, Clapperboard, Film, Loader2, RefreshCw, Scissors, Video } from "lucide-react";
import { errMsg } from "../api";
import { useAuth } from "../AuthContext";
import { fmtDuration } from "../constants";
import VideoEditor from "../components/editor/VideoEditor";
import { Button } from "../components/ui/Button";
import {
  fetchRecordingBlob,
  getCachedRecordingBlob,
  getRecordingById,
  getRecordingFormat,
  getRecordingThumbnailUrls,
  listUserRecordings,
  toEditorRecording,
} from "../utils/recordingsApi";

export default function EditorPage() {
  const { id } = useParams();
  const location = useLocation();
  const navigate = useNavigate();
  const { user } = useAuth();
  const outlet = useOutletContext();
  const refreshKey = outlet?.refreshKey ?? 0;
  const immersive = outlet?.editorImmersive ?? false;
  const setImmersive = outlet?.setEditorImmersive;

  const [items, setItems] = useState(null);
  const [previewUrls, setPreviewUrls] = useState({});
  const [hoveredId, setHoveredId] = useState(null);
  const [previewReadyId, setPreviewReadyId] = useState(null);
  const [hoveredBlobUrl, setHoveredBlobUrl] = useState(null);
  const hoveredVideoRef = useRef(null);
  const hoverTimerRef = useRef(null);
  const [listError, setListError] = useState(null);
  const [openingId, setOpeningId] = useState(null);
  const [downloadPct, setDownloadPct] = useState(0);

  const [activeRecording, setActiveRecording] = useState(() => {
    const passed = location.state?.editorRecording;
    if (id && passed && String(passed.id) === String(id)) {
      return passed;
    }
    return null;
  });
  const [restoringEditor, setRestoringEditor] = useState(false);

  const loadRecordings = useCallback(async () => {
    setListError(null);
    setItems(null);
    try {
      const data = await listUserRecordings(user?.id);
      setItems(data);
      getRecordingThumbnailUrls(data)
        .then((urls) => setPreviewUrls(urls || {}))
        .catch(() => {});
    } catch (e) {
      const message = e?.message || errMsg(e);
      setListError(message);
      setItems([]);
    }
  }, [user?.id]);

  useEffect(() => {
    if (!id) {
      setActiveRecording(null);
      loadRecordings();
    }
  }, [id, refreshKey, loadRecordings]);

  useEffect(() => {
    if (!id) return;
    const passed = location.state?.editorRecording;
    if (passed && String(passed.id) === String(id) && passed.blob) {
      setActiveRecording(passed);
      return;
    }
    let cancelled = false;
    setRestoringEditor(true);
    (async () => {
      try {
        const rec = await getRecordingById(id, user?.id);
        if (!rec) {
          throw new Error("Recording not found or you do not have access to it.");
        }
        setDownloadPct(0);
        const blob = await fetchRecordingBlob(rec, (pct) => {
          if (!cancelled) setDownloadPct(pct);
        });
        if (!cancelled) {
          setActiveRecording(toEditorRecording(rec, blob));
        }
      } catch (e) {
        if (!cancelled) {
          toast.error(e?.message || errMsg(e));
          setActiveRecording(null);
          navigate("/editor", { replace: true });
        }
      } finally {
        if (!cancelled) {
          setRestoringEditor(false);
        }
      }
    })();
    return () => { cancelled = true; };
  }, [id, user?.id, location.state, navigate]);

  useEffect(() => {
    return () => {
      if (hoverTimerRef.current) clearTimeout(hoverTimerRef.current);
      if (hoveredBlobUrl) URL.revokeObjectURL(hoveredBlobUrl);
    };
  }, [hoveredBlobUrl]);

  const handleCardMouseEnter = useCallback((rec) => {
    if (hoverTimerRef.current) clearTimeout(hoverTimerRef.current);
    hoverTimerRef.current = setTimeout(() => {
      setHoveredId(rec.id);
      setPreviewReadyId(null);
      const cached = getCachedRecordingBlob(rec);
      if (cached) {
        setHoveredBlobUrl((prev) => {
          if (prev) URL.revokeObjectURL(prev);
          return URL.createObjectURL(cached);
        });
      } else {
        setHoveredBlobUrl((prev) => {
          if (prev) URL.revokeObjectURL(prev);
          return null;
        });
      }
    }, 60);
  }, []);

  const handleCardMouseLeave = useCallback((recId) => {
    if (hoverTimerRef.current) {
      clearTimeout(hoverTimerRef.current);
      hoverTimerRef.current = null;
    }
    const vid = hoveredVideoRef.current;
    if (vid) {
      vid.pause();
      vid.removeAttribute("src");
      vid.load();
    }
    setHoveredId((cur) => (cur === recId ? null : cur));
    setPreviewReadyId((cur) => (cur === recId ? null : cur));
    setHoveredBlobUrl((prev) => {
      if (prev) URL.revokeObjectURL(prev);
      return null;
    });
  }, []);

  const handleOpenEditor = async (rec) => {
    setOpeningId(rec.id);
    setDownloadPct(0);
    try {
      const blob = await fetchRecordingBlob(rec, setDownloadPct);
      const editorRecording = toEditorRecording(rec, blob);
      navigate(`/editor/${rec.id}`, { state: { editorRecording } });
    } catch (e) {
      toast.error(e?.message || errMsg(e));
    } finally {
      setOpeningId(null);
    }
  };

  if (id) {
    if (restoringEditor || !activeRecording) {
      return (
        <div className="bg-[#202020] border border-[#303030] rounded-[16px] grid min-h-[420px] place-items-center p-8 text-center">
          <div className="flex flex-col items-center gap-3">
            <Loader2 size={32} className="animate-spin text-[#F5D66E]" />
            <p className="text-sm font-semibold text-[#A3A3A3]">
              {downloadPct > 0 && downloadPct < 100
                ? `Downloading recording into editor… ${downloadPct}%`
                : "Loading recording into editor…"}
            </p>
          </div>
        </div>
      );
    }
    return (
      <div className="fixed inset-0 z-50 overflow-hidden bg-[#080808]">
        <VideoEditor
          key={activeRecording.id || id}
          recording={activeRecording}
          onBack={() => navigate("/editor")}
          onSavedToLibrary={() => outlet?.bumpRefresh?.()}
          onOpenRecording={handleOpenEditor}
          immersive={immersive}
          setImmersive={setImmersive}
        />
      </div>
    );
  }

  return (
    <motion.section initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} className="w-full space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-3xl font-extrabold tracking-tight text-white">Video Editor</h1>
          <p className="mt-1 text-sm text-[#737373]">Select a saved recording to trim, split, crop, annotate, and export.</p>
        </div>
        {items && items.length > 0 && (
          <span className="text-sm text-[#737373]">
            {items.length} saved recording{items.length === 1 ? "" : "s"}
          </span>
        )}
      </div>

      {items === null && (
        <div className="bg-[#202020] border border-[#303030] rounded-[16px] grid place-items-center py-20 text-center">
          <div className="flex flex-col items-center gap-3">
            <Loader2 size={28} className="animate-spin text-[#F5D66E]" />
            <span className="text-sm text-[#A3A3A3]">Loading your saved recordings…</span>
          </div>
        </div>
      )}

      {items !== null && listError && (
        <div className="bg-[#202020] border border-[#303030] rounded-[16px] grid place-items-center gap-3 px-6 py-14 text-center">
          <AlertCircle size={36} className="text-rose-400" />
          <b className="text-base text-white">Could not load recordings</b>
          <p className="max-w-md text-sm text-[#737373]">{listError}</p>
          <Button variant="ghost" onClick={loadRecordings} className="mt-1">
            <RefreshCw size={15} /> Try Again
          </Button>
        </div>
      )}

      {items !== null && !listError && items.length === 0 && (
        <div className="bg-[#202020] border border-[#303030] rounded-[16px] grid place-items-center gap-2 px-6 py-16 text-center">
          <div className="grid h-14 w-14 place-items-center rounded-[12px] bg-[#F5D66E]/15 text-[#F5D66E]">
            <Clapperboard size={28} />
          </div>
          <b className="text-lg text-white">No saved recordings to edit</b>
          <p className="max-w-md text-sm text-[#737373]">
            Record a video on the Home page and save it to your library first, then come back here to edit it.
          </p>
          <Link to="/" className="mt-2">
            <Button>
              <Video size={16} /> Go to Recorder
            </Button>
          </Link>
        </div>
      )}

      {items !== null && !listError && items.length > 0 && (
        <ul className="grid w-full gap-5 pb-48 sm:grid-cols-2 lg:grid-cols-3">
          {items.map((rec) => {
            const format = getRecordingFormat(rec);
            const dateLabel = new Date(rec.created_at).toLocaleDateString(undefined, {
              day: "numeric",
              month: "short",
              year: "numeric",
            });
            const isHovered = hoveredId === rec.id;
            const previewSrc = isHovered
              ? hoveredBlobUrl || (rec.storage_path ? previewUrls[rec.storage_path] : null)
              : null;
            const isPreviewReady = isHovered && previewReadyId === rec.id && Boolean(previewSrc);
            const showPreview = isHovered && Boolean(previewSrc);
            return (
              <li
                key={rec.id}
                onMouseEnter={() => handleCardMouseEnter(rec)}
                onMouseLeave={() => handleCardMouseLeave(rec.id)}
                className={`relative h-[190px] ${isHovered ? "z-30" : "z-0"}`}
              >
                <div
                  className={`absolute inset-x-0 top-0 flex min-h-[190px] flex-col overflow-hidden rounded-[12px] border bg-[#202020] transition-[border-color,box-shadow] duration-200 ${
                    isHovered
                      ? "border-[#F5D66E]/60 shadow-2xl shadow-black/80"
                      : "border-[#303030]"
                  }`}
                >
                  <div className="flex items-center justify-between border-b border-[#303030] bg-[#181818] px-4 py-2.5">
                    <Film size={16} className="text-[#F5D66E]" />
                    <div className="flex items-center gap-1.5">
                      <span className="rounded-[6px] bg-black/65 px-2 py-0.5 text-[11px] font-bold text-[#A3A3A3]">
                        {format}
                      </span>
                      {rec.quality && (
                        <span className="rounded-[6px] bg-[#303030]/80 px-2 py-0.5 text-[11px] font-bold text-[#A3A3A3] border border-[#303030]">
                          {rec.quality.toUpperCase()}
                        </span>
                      )}
                    </div>
                  </div>

                  {/* Smoothly expanding 16:9 hover preview floating over grid slot (zero layout shift) */}
                  <div
                    className={`grid transition-[grid-template-rows] duration-200 ease-out ${
                      showPreview ? "grid-rows-[1fr]" : "grid-rows-[0fr]"
                    }`}
                  >
                    <div className="overflow-hidden">
                      <div className="relative aspect-video w-full border-b border-[#303030] bg-black">
                        {showPreview && !isPreviewReady && (
                          <div className="absolute inset-0 grid place-items-center bg-[#141414]">
                            <Loader2 size={20} className="animate-spin text-[#F5D66E]" />
                          </div>
                        )}
                        {showPreview && (
                          <video
                            key={rec.id}
                            ref={hoveredVideoRef}
                            src={previewSrc}
                            autoPlay
                            muted
                            loop
                            playsInline
                            preload="auto"
                            onLoadedData={(e) => {
                              setPreviewReadyId(rec.id);
                              e.currentTarget.play().catch(() => {});
                            }}
                            className={`h-full w-full object-contain transition-opacity duration-150 ${
                              isPreviewReady ? "opacity-100" : "opacity-0"
                            }`}
                          />
                        )}
                      </div>
                    </div>
                  </div>

                  <div className="flex flex-1 flex-col gap-3 p-5">
                    <div>
                      <h2 className="line-clamp-2 font-bold leading-snug text-white">{rec.title}</h2>
                      <p className="mt-1 text-xs text-[#737373]">
                        {fmtDuration(rec.duration_seconds)} · {dateLabel}
                      </p>
                    </div>
                    <div className="mt-auto pt-1">
                      <Button
                        className="w-full !py-2.5"
                        onClick={() => handleOpenEditor(rec)}
                        loading={openingId === rec.id}
                        disabled={openingId !== null}
                      >
                        <Scissors size={15} />{" "}
                        {openingId === rec.id && downloadPct > 0 && downloadPct < 100
                          ? `Downloading ${downloadPct}%`
                          : "Edit"}
                      </Button>
                    </div>
                  </div>
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </motion.section>
  );
}
