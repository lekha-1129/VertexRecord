import { useCallback, useEffect, useMemo, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import toast from "react-hot-toast";
import {
  AlertCircle,
  ArrowUpDown,
  Clapperboard,
  Download,
  Film,
  Loader2,
  Pencil,
  Play,
  RefreshCw,
  Scissors,
  Search,
  Trash2,
  X,
} from "lucide-react";
import { errMsg } from "../api";
import { useAuth } from "../AuthContext";
import { fmtBytes, fmtDuration } from "../constants";
import {
  deleteRecording,
  fetchRecordingBlob,
  getRecordingFormat,
  getRecordingThumbnailUrls,
  listUserRecordings,
  renameRecording,
  toEditorRecording,
} from "../utils/recordingsApi";
import { Button } from "./ui";

function Modal({ children, onClose }) {
  useEffect(() => {
    const k = (e) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", k);
    return () => window.removeEventListener("keydown", k);
  }, [onClose]);
  return (
    <motion.div
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      onClick={onClose}
      className="fixed inset-0 z-50 grid place-items-center bg-black/70 p-4 backdrop-blur-sm"
    >
      <motion.div
        initial={{ scale: 0.92, y: 20 }}
        animate={{ scale: 1, y: 0 }}
        exit={{ scale: 0.95, opacity: 0 }}
        onClick={(e) => e.stopPropagation()}
        role="dialog"
        aria-modal="true"
        className="glass relative w-full max-w-3xl bg-ink-900 p-5"
      >
        <button
          onClick={onClose}
          aria-label="Close"
          className="absolute right-4 top-4 rounded-lg p-1 text-slate-400 hover:text-white"
        >
          <X size={20} />
        </button>
        {children}
      </motion.div>
    </motion.div>
  );
}

export default function Library({ refreshKey = 0, onEditRecording }) {
  const { user } = useAuth();
  const [items, setItems] = useState(null);
  const [thumbUrls, setThumbUrls] = useState({});
  const [loadError, setLoadError] = useState(null);
  const [search, setSearch] = useState("");
  const [sortBy, setSortBy] = useState("newest"); // newest | oldest | name

  const [player, setPlayer] = useState(null);
  const [confirm, setConfirm] = useState(null);
  const [renameTarget, setRenameTarget] = useState(null);
  const [renameValue, setRenameValue] = useState("");
  const [renameErr, setRenameErr] = useState("");
  const [busy, setBusy] = useState(null);

  const load = useCallback(async () => {
    setLoadError(null);
    setItems(null);
    try {
      const data = await listUserRecordings(user?.id);
      setItems(data);
      const urls = await getRecordingThumbnailUrls(data);
      setThumbUrls(urls);
    } catch (e) {
      const msg = e?.message || errMsg(e);
      setLoadError(msg);
      toast.error(msg);
      setItems([]);
    }
  }, [user?.id]);

  useEffect(() => {
    load();
  }, [load, refreshKey]);

  useEffect(() => () => player && URL.revokeObjectURL(player.url), [player]);

  const filteredItems = useMemo(() => {
    if (!items) return null;
    const q = search.trim().toLowerCase();
    const list = q
      ? items.filter((r) => String(r.title || "").toLowerCase().includes(q))
      : [...items];

    list.sort((a, b) => {
      if (sortBy === "oldest") {
        return new Date(a.created_at) - new Date(b.created_at);
      }
      if (sortBy === "name") {
        return String(a.title || "").localeCompare(String(b.title || ""));
      }
      return new Date(b.created_at) - new Date(a.created_at);
    });
    return list;
  }, [items, search, sortBy]);

  const play = async (rec) => {
    setBusy(rec.id);
    try {
      const blob = await fetchRecordingBlob(rec);
      setPlayer({ rec, url: URL.createObjectURL(blob) });
    } catch (e) {
      toast.error(e?.message || errMsg(e));
    } finally {
      setBusy(null);
    }
  };

  const edit = async (rec) => {
    setBusy(rec.id);
    try {
      const blob = await fetchRecordingBlob(rec);
      onEditRecording?.(toEditorRecording(rec, blob), rec);
    } catch (e) {
      toast.error(e?.message || errMsg(e));
    } finally {
      setBusy(null);
    }
  };

  const download = async (rec) => {
    setBusy(rec.id);
    try {
      const blob = await fetchRecordingBlob(rec);
      const url = URL.createObjectURL(blob);
      const ext =
        rec.format === "mp4" ||
        rec.mime_type?.includes("mp4") ||
        blob.type?.includes("mp4")
          ? "mp4"
          : "webm";
      const a = document.createElement("a");
      a.href = url;
      a.download = `${rec.title.replace(/[^\w\- ]+/g, "") || "recording"}.${ext}`;
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 5000);
      toast.success("Download started");
    } catch (e) {
      toast.error(e?.message || errMsg(e));
    } finally {
      setBusy(null);
    }
  };

  const openRename = (rec) => {
    setRenameTarget(rec);
    setRenameValue(rec.title || "");
    setRenameErr("");
  };

  const submitRename = async (e) => {
    e.preventDefault();
    if (!renameTarget) return;
    const clean = renameValue.trim().replace(/\s+/g, " ");
    if (!clean) {
      setRenameErr("Title cannot be empty");
      return;
    }
    if (clean.length > 100) {
      setRenameErr("Title can be at most 100 characters");
      return;
    }
    setBusy(renameTarget.id);
    try {
      const updated = await renameRecording(renameTarget.id, clean);
      setItems((prev) =>
        prev.map((item) =>
          item.id === renameTarget.id ? { ...item, title: updated?.title || clean } : item
        )
      );
      toast.success("Recording renamed");
      setRenameTarget(null);
    } catch (err) {
      toast.error(err?.message || errMsg(err));
    } finally {
      setBusy(null);
    }
  };

  const remove = async () => {
    const rec = confirm;
    if (!rec) return;
    setBusy(rec.id);
    try {
      await deleteRecording(rec);
      setItems((l) => l.filter((x) => x.id !== rec.id));
      toast.success("Recording deleted");
      setConfirm(null);
    } catch (e) {
      toast.error(e?.message || errMsg(e));
    } finally {
      setBusy(null);
    }
  };

  return (
    <section className="space-y-6">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex items-baseline gap-3">
          <h2 className="text-xl font-extrabold">All recordings</h2>
          {items && (
            <span className="text-sm text-slate-400">
              {items.length} recording{items.length === 1 ? "" : "s"}
            </span>
          )}
        </div>

        <div className="flex flex-col gap-2.5 sm:flex-row sm:items-center">
          <div className="relative">
            <Search size={15} className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400" />
            <input
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search recordings..."
              aria-label="Search recordings"
              className="w-full rounded-xl border border-white/10 bg-white/5 py-2 pl-9 pr-3.5 text-sm text-white outline-none transition placeholder:text-slate-500 focus:border-indigo-400 focus:ring-2 focus:ring-indigo-400/25 sm:w-56"
            />
          </div>

          <div className="relative flex items-center">
            <ArrowUpDown size={14} className="pointer-events-none absolute left-3 text-slate-400" />
            <select
              value={sortBy}
              onChange={(e) => setSortBy(e.target.value)}
              aria-label="Sort recordings"
              className="w-full appearance-none rounded-xl border border-white/10 bg-ink-900 py-2 pl-8 pr-8 text-sm font-medium text-slate-200 outline-none transition focus:border-indigo-400 focus:ring-2 focus:ring-indigo-400/25 sm:w-auto"
            >
              <option value="newest">Newest first</option>
              <option value="oldest">Oldest first</option>
              <option value="name">Name (A–Z)</option>
            </select>
          </div>
        </div>
      </div>

      {items === null && (
        <div className="glass grid place-items-center py-20 text-slate-400">
          <div className="flex flex-col items-center gap-3">
            <Loader2 size={28} className="animate-spin text-indigo-300" />
            <span className="text-sm">Loading your library...</span>
          </div>
        </div>
      )}

      {items !== null && loadError && (
        <div className="glass grid place-items-center gap-3 px-6 py-14 text-center">
          <AlertCircle size={36} className="text-rose-400" />
          <b className="text-base">Unable to load recordings</b>
          <p className="max-w-md text-sm text-slate-400">{loadError}</p>
          <Button variant="ghost" onClick={load} className="mt-1">
            <RefreshCw size={15} /> Retry
          </Button>
        </div>
      )}

      {items !== null && !loadError && items.length === 0 && (
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          className="glass grid place-items-center gap-2 px-6 py-16 text-center"
        >
          <motion.div
            animate={{ y: [0, -6, 0] }}
            transition={{ repeat: Infinity, duration: 2.4 }}
            className="text-indigo-300"
          >
            <Clapperboard size={40} />
          </motion.div>
          <b>No recordings yet</b>
          <p className="max-w-xs text-sm text-slate-400">
            Record your screen on the Home page and choose "Save Original" or export from the editor to keep it here.
          </p>
        </motion.div>
      )}

      {items !== null && !loadError && items.length > 0 && filteredItems?.length === 0 && (
        <div className="glass grid place-items-center gap-2 px-6 py-12 text-center">
          <Search size={30} className="text-slate-500" />
          <b>No matching recordings</b>
          <p className="text-sm text-slate-400">No recordings matched "{search}".</p>
        </div>
      )}

      {filteredItems && filteredItems.length > 0 && (
        <motion.ul layout className="grid gap-5 sm:grid-cols-2 xl:grid-cols-3">
          <AnimatePresence initial={false}>
            {filteredItems.map((r) => {
              const thumbUrl = r.storage_path ? thumbUrls[r.storage_path] : null;
              const format = getRecordingFormat(r);
              const dateLabel = new Date(r.created_at).toLocaleDateString(undefined, {
                day: "numeric",
                month: "short",
                year: "numeric",
              });

              return (
                <motion.li
                  layout
                  key={r.id}
                  initial={{ opacity: 0, scale: 0.94 }}
                  animate={{ opacity: 1, scale: 1 }}
                  exit={{ opacity: 0, scale: 0.92 }}
                  whileHover={{ y: -4 }}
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
                      {r.quality && (
                        <span className="rounded-lg bg-indigo-500/80 px-2 py-0.5 text-[11px] font-bold text-white backdrop-blur-sm">
                          {r.quality.toUpperCase()}
                        </span>
                      )}
                    </div>
                  </div>

                  <div className="flex flex-1 flex-col gap-4 p-5">
                    <div>
                      <h3 className="line-clamp-2 font-bold leading-snug">{r.title}</h3>
                      <p className="mt-1.5 text-xs text-slate-400">
                        {fmtDuration(r.duration_seconds)}
                        {r.size_bytes ? ` · ${fmtBytes(r.size_bytes)}` : ""} · {dateLabel}
                      </p>
                    </div>

                    <div className="mt-auto flex flex-wrap gap-2">
                      <Button
                        className="flex-1 !py-2.5"
                        onClick={() => play(r)}
                        disabled={busy === r.id}
                        loading={busy === r.id}
                      >
                        <Play size={15} /> Play
                      </Button>
                      {onEditRecording && (
                        <Button
                          variant="ghost"
                          className="!px-3 !py-2.5"
                          aria-label="Edit"
                          title="Edit recording"
                          onClick={() => edit(r)}
                          disabled={busy === r.id}
                        >
                          <Scissors size={16} />
                        </Button>
                      )}
                      <Button
                        variant="ghost"
                        className="!px-3 !py-2.5"
                        aria-label="Download"
                        title="Download recording"
                        onClick={() => download(r)}
                        disabled={busy === r.id}
                      >
                        <Download size={16} />
                      </Button>
                      <Button
                        variant="ghost"
                        className="!px-3 !py-2.5"
                        aria-label="Rename"
                        title="Rename recording"
                        onClick={() => openRename(r)}
                        disabled={busy === r.id}
                      >
                        <Pencil size={16} />
                      </Button>
                      <Button
                        variant="ghost"
                        className="!px-3 !py-2.5 hover:!bg-rose-500/20"
                        aria-label="Delete"
                        title="Delete recording"
                        onClick={() => setConfirm(r)}
                        disabled={busy === r.id}
                      >
                        <Trash2 size={16} />
                      </Button>
                    </div>
                  </div>
                </motion.li>
              );
            })}
          </AnimatePresence>
        </motion.ul>
      )}

      <AnimatePresence>
        {player && (
          <Modal onClose={() => setPlayer(null)}>
            <h3 className="mb-3 pr-8 font-bold">{player.rec.title}</h3>
            <video src={player.url} controls autoPlay className="aspect-video w-full rounded-2xl bg-black" />
          </Modal>
        )}

        {renameTarget && (
          <Modal onClose={() => !busy && setRenameTarget(null)}>
            <form onSubmit={submitRename} className="max-w-md">
              <h3 className="text-lg font-extrabold">Rename recording</h3>
              <p className="mt-1 text-sm text-slate-400">Enter a new title for "{renameTarget.title}".</p>
              <div className="mt-4">
                <input
                  type="text"
                  value={renameValue}
                  maxLength={100}
                  autoFocus
                  onChange={(e) => {
                    setRenameValue(e.target.value);
                    setRenameErr("");
                  }}
                  className="w-full rounded-xl border border-white/10 bg-white/5 px-4 py-3 text-sm text-white outline-none focus:border-indigo-400 focus:ring-2 focus:ring-indigo-400/30"
                />
                {renameErr && <p className="pt-1.5 text-xs font-medium text-rose-300">{renameErr}</p>}
              </div>
              <div className="mt-5 flex gap-3">
                <Button type="submit" loading={busy === renameTarget.id}>
                  Save name
                </Button>
                <Button type="button" variant="ghost" onClick={() => setRenameTarget(null)} disabled={!!busy}>
                  Cancel
                </Button>
              </div>
            </form>
          </Modal>
        )}

        {confirm && (
          <Modal onClose={() => !busy && setConfirm(null)}>
            <div className="max-w-md">
              <h3 className="text-lg font-extrabold">Delete this recording?</h3>
              <p className="mt-2 text-sm text-slate-400">
                "{confirm.title}" will be removed permanently. This can't be undone.
              </p>
              <div className="mt-5 flex gap-3">
                <Button variant="danger" onClick={remove} loading={busy === confirm.id}>
                  Delete recording
                </Button>
                <Button variant="ghost" onClick={() => setConfirm(null)} disabled={!!busy}>
                  Keep it
                </Button>
              </div>
            </div>
          </Modal>
        )}
      </AnimatePresence>
    </section>
  );
}
