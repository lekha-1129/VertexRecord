import { useCallback, useEffect, useState } from "react";
import { Link, useLocation, useNavigate, useOutletContext, useParams } from "react-router-dom";
import { motion } from "framer-motion";
import toast from "react-hot-toast";
import { AlertCircle, Clapperboard, Film, Loader2, RefreshCw, Scissors, Video } from "lucide-react";
import { errMsg } from "../api";
import { useAuth } from "../AuthContext";
import { fmtDuration } from "../constants";
import VideoEditor from "../components/editor/VideoEditor";
import { Button } from "../components/ui";
import {
  fetchRecordingBlob,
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

  // Saved recordings list state
  const [items, setItems] = useState(null);
  const [thumbUrls, setThumbUrls] = useState({});
  const [listError, setListError] = useState(null);
  const [openingId, setOpeningId] = useState(null);

  // Active recording loaded into VideoEditor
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
      const urls = await getRecordingThumbnailUrls(data);
      setThumbUrls(urls);
    } catch (e) {
      const message = e?.message || errMsg(e);
      setListError(message);
      setItems([]);
    }
  }, [user?.id]);

  // Load saved recordings list when on the selection view (/editor)
  useEffect(() => {
    if (!id) {
      setActiveRecording(null);
      loadRecordings();
    }
  }, [id, refreshKey, loadRecordings]);

  // Restore selected recording when navigating directly or refreshing on /editor/:id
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
        const blob = await fetchRecordingBlob(rec);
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

    return () => {
      cancelled = true;
    };
  }, [id, user?.id, location.state, navigate]);

  const handleOpenEditor = async (rec) => {
    setOpeningId(rec.id);
    try {
      const blob = await fetchRecordingBlob(rec);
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
        <div className="glass grid min-h-[420px] place-items-center p-8 text-center">
          <div className="flex flex-col items-center gap-3">
            <Loader2 size={32} className="animate-spin text-indigo-300" />
            <p className="text-sm font-semibold text-slate-300">Loading recording into editor...</p>
          </div>
        </div>
      );
    }

    return (
      <VideoEditor
        key={activeRecording.id || id}
        recording={activeRecording}
        onBack={() => navigate("/editor")}
        onSavedToLibrary={() => outlet?.bumpRefresh?.()}
      />
    );
  }

  return (
    <motion.section initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-3xl font-extrabold tracking-tight">Video Editor</h1>
          <p className="mt-1 text-slate-400">Select a saved recording to trim, split, crop, annotate, and export.</p>
        </div>
        {items && items.length > 0 && (
          <span className="text-sm text-slate-400">
            {items.length} saved recording{items.length === 1 ? "" : "s"}
          </span>
        )}
      </div>

      {items === null && (
        <div className="glass grid place-items-center py-20 text-slate-400">
          <div className="flex flex-col items-center gap-3">
            <Loader2 size={28} className="animate-spin text-indigo-300" />
            <span className="text-sm">Loading your saved recordings...</span>
          </div>
        </div>
      )}

      {items !== null && listError && (
        <div className="glass grid place-items-center gap-3 px-6 py-14 text-center">
          <AlertCircle size={36} className="text-rose-400" />
          <b className="text-base">Could not load recordings</b>
          <p className="max-w-md text-sm text-slate-400">{listError}</p>
          <Button variant="ghost" onClick={loadRecordings} className="mt-1">
            <RefreshCw size={15} /> Try Again
          </Button>
        </div>
      )}

      {items !== null && !listError && items.length === 0 && (
        <div className="glass grid place-items-center gap-3 px-6 py-16 text-center">
          <div className="grid h-14 w-14 place-items-center rounded-2xl bg-indigo-500/15 text-indigo-300">
            <Clapperboard size={28} />
          </div>
          <b className="text-lg">No saved recordings to edit</b>
          <p className="max-w-md text-sm text-slate-400">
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
        <ul className="grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
          {items.map((rec) => {
            const thumbUrl = rec.storage_path ? thumbUrls[rec.storage_path] : null;
            const format = getRecordingFormat(rec);
            const dateLabel = new Date(rec.created_at).toLocaleDateString(undefined, {
              day: "numeric",
              month: "short",
              year: "numeric",
            });

            return (
              <motion.li
                key={rec.id}
                whileHover={{ y: -3 }}
                className="glass flex flex-col overflow-hidden"
              >
                <div className="relative aspect-video w-full overflow-hidden bg-ink-900">
                  {thumbUrl ? (
                    <video
                      src={`${thumbUrl}#t=0.1`}
                      preload="metadata"
                      muted
                      playsInline
                      className="h-full w-full object-cover"
                    />
                  ) : (
                    <div className="grid h-full w-full place-items-center bg-gradient-to-br from-indigo-950/60 to-ink-900 text-slate-500">
                      <Film size={32} />
                    </div>
                  )}
                  <div className="absolute right-2.5 top-2.5 flex items-center gap-1.5">
                    <span className="rounded-lg bg-black/65 px-2 py-0.5 text-[11px] font-bold text-slate-200 backdrop-blur-sm">
                      {format}
                    </span>
                    {rec.quality && (
                      <span className="rounded-lg bg-indigo-500/80 px-2 py-0.5 text-[11px] font-bold text-white backdrop-blur-sm">
                        {rec.quality.toUpperCase()}
                      </span>
                    )}
                  </div>
                </div>

                <div className="flex flex-1 flex-col gap-3 p-5">
                  <div>
                    <h2 className="line-clamp-2 font-bold leading-snug text-white">{rec.title}</h2>
                    <p className="mt-1 text-xs text-slate-400">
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
                      <Scissors size={15} /> Edit
                    </Button>
                  </div>
                </div>
              </motion.li>
            );
          })}
        </ul>
      )}
    </motion.section>
  );
}
