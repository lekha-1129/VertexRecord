import { useCallback, useEffect, useMemo, useState } from "react";
import { motion, AnimatePresence } from "framer-motion";
import { useNavigate, useOutletContext } from "react-router-dom";
import {
  AlertCircle, ArrowUpDown, Download, Film, Loader2, MoreVertical, Play, RefreshCw, Scissors,
  Search, Trash2, List as ViewList, LayoutGrid as ViewGrid, Heart, Pencil,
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
import { toggleFavorite, fetchUserFavoriteIds } from "../utils/favoritesApi";
import { recordDownload, recordView } from "../utils/recordingStats";
import { Button } from "../components/ui/Button";
import { EmptyState, PageLoading } from "../components/ui/Common";
import toast from "react-hot-toast";

function Modal({ children, onClose }) {
  return (
    <div
      onClick={onClose}
      className="fixed inset-0 z-50 grid place-items-center bg-black/70 p-4 backdrop-blur-sm animate-fadeIn"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="rounded-[16px] border border-[#303030] bg-[#202020] p-6 shadow-2xl w-full max-w-md animate-slideIn"
      >
        {children}
      </div>
    </div>
  );
}

export default function LibraryPage() {
  const { user } = useAuth();
  const navigate = useNavigate();
  const outlet = useOutletContext();
  const refreshKey = outlet?.refreshKey ?? 0;

  const [items, setItems] = useState(null);
  const [thumbUrls, setThumbUrls] = useState({});
  const [loadError, setLoadError] = useState(null);
  const [search, setSearch] = useState("");
  const [sortBy, setSortBy] = useState("newest");
  const [viewMode, setViewMode] = useState("grid");
  const [favoriteIds, setFavoriteIds] = useState(new Set());
  const [busy, setBusy] = useState(null);
  const [confirm, setConfirm] = useState(null);
  const [renameTarget, setRenameTarget] = useState(null);
  const [renameValue, setRenameValue] = useState("");
  const [renameErr, setRenameErr] = useState("");
  const [player, setPlayer] = useState(null);

  const load = useCallback(async () => {
    setLoadError(null);
    setItems(null);
    try {
      const data = await listUserRecordings(user?.id);
      setItems(data);
      const urls = await getRecordingThumbnailUrls(data);
      setThumbUrls(urls);
      const ids = await fetchUserFavoriteIds(user?.id);
      setFavoriteIds(ids);
    } catch (e) {
      const msg = e?.message || errMsg(e);
      setLoadError(msg);
      setItems([]);
    }
  }, [user?.id, refreshKey]);

  useEffect(() => {
    load();
  }, [load]);

  useEffect(() => () => player && URL.revokeObjectURL(player.url), [player]);

  const filteredItems = useMemo(() => {
    if (!items) return null;
    const q = search.trim().toLowerCase();
    let list = q ? items.filter((r) => String(r.title || "").toLowerCase().includes(q)) : [...items];
    list.sort((a, b) => {
      if (sortBy === "oldest") return new Date(a.created_at) - new Date(b.created_at);
      if (sortBy === "name") return String(a.title || "").localeCompare(String(b.title || ""));
      return new Date(b.created_at) - new Date(a.created_at);
    });
    return list;
  }, [items, search, sortBy]);

  const toggleFavoriteRec = async (recId, currentlyFavorited) => {
    setBusy(recId);
    const optimistic = !currentlyFavorited;
    setItems((prev) => prev.map((r) => (r.id === recId ? { ...r, _optimisticFav: optimistic } : r)));
    try {
      const result = await toggleFavorite(user?.id, recId);
      setItems((prev) => prev.map((r) => (r.id === recId ? { ...r, _optimisticFav: undefined, is_favorite: result.favorited } : r)));
      setFavoriteIds((prev) => {
        const next = new Set(prev);
        if (result.favorited) next.add(recId); else next.delete(recId);
        return next;
      });
    } catch (err) {
      setItems((prev) => prev.map((r) => (r.id === recId ? { ...r, _optimisticFav: !optimistic } : r)));
      toast.error(err?.message || "Failed to update favorite");
    } finally {
      setBusy(null);
    }
  };

  const play = async (rec) => {
    setBusy(rec.id);
    try {
      const blob = await fetchRecordingBlob(rec);
      setPlayer({ rec, url: URL.createObjectURL(blob) });
      recordView(user?.id, rec.id);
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
      navigate(`/editor/${rec.id}`, { state: { editorRecording: toEditorRecording(rec, blob) } });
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
      const a = document.createElement("a");
      a.download = `${rec.title.replace(/[^\w\- ]+/g, "") || "recording"}.webm`;
      a.href = url;
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 5000);
      recordDownload(user?.id, rec.id);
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
    if (!clean) { setRenameErr("Title cannot be empty"); return; }
    if (clean.length > 100) { setRenameErr("Title can be at most 100 characters"); return; }
    setBusy(renameTarget.id);
    try {
      const updated = await renameRecording(renameTarget.id, clean);
      setItems((prev) => prev.map((item) => item.id === renameTarget.id ? { ...item, title: updated?.title || clean } : item));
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
      setFavoriteIds((prev) => { const next = new Set(prev); next.delete(rec.id); return next; });
      toast.success("Recording deleted");
      setConfirm(null);
    } catch (e) {
      toast.error(e?.message || errMsg(e));
    } finally {
      setBusy(null);
    }
  };

  const dateLabel = (rec) => new Date(rec.created_at).toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" });
  const visible = filteredItems || [];

  if (items === null) {
    return <PageLoading className="h-full" />;
  }

  if (loadError) {
    return (
      <div className="rounded-[16px] border border-[#303030] bg-[#202020] p-10 text-center">
        <AlertCircle size={36} className="text-rose-400 mx-auto mb-3" />
        <b className="text-base text-white block mb-1">Unable to load library</b>
        <p className="max-w-xs text-sm text-[#737373] mx-auto mb-4">{loadError}</p>
        <Button variant="ghost" onClick={load} className="mt-1">
          <RefreshCw size={15} /> Retry
        </Button>
      </div>
    );
  }

  if (items.length === 0) {
    return (
      <EmptyState
        title="No recordings yet"
        subtitle="Record your screen and save it to build your library."
        actionLabel="Go to Recorder"
        action={() => navigate("/")}
      />
    );
  }

  return (
    <section className="w-full space-y-6">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex items-baseline gap-3">
          <h1 className="text-3xl font-extrabold tracking-tight text-white">Library</h1>
          {items && (
            <span className="text-sm text-[#737373]">{items.length} recording{items.length === 1 ? "" : "s"}</span>
          )}
        </div>

        <div className="flex flex-col gap-2.5 sm:flex-row sm:items-center w-full sm:w-auto">
          <div className="relative w-full sm:w-64">
            <div className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-[#737373]"><Search size={16} /></div>
            <input id="library-search" name="library-search" type="search" value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search recordings..." className="input-field !pl-10" />
          </div>
          <div className="relative flex items-center w-full sm:w-auto">
            <select id="library-sort" name="library-sort" value={sortBy} onChange={(e) => setSortBy(e.target.value)} aria-label="Sort recordings" className="input-field w-full sm:w-44">
              <option value="newest">Newest first</option>
              <option value="oldest">Oldest first</option>
              <option value="name">Name (A–Z)</option>
            </select>
          </div>
          <div className="flex gap-1">
            <button
              onClick={() => setViewMode("grid")}
              className={`rounded-[10px] p-2 transition-all ${
                viewMode === "grid" ? "bg-[#F5D66E] text-[#080808]" : "border border-[#303030] bg-[#292929] text-[#A3A3A3] hover:bg-[#292929]/60"
              }`}
            >
              <ViewGrid size={16} />
            </button>
            <button
              onClick={() => setViewMode("list")}
              className={`rounded-[10px] p-2 transition-all ${
                viewMode === "list" ? "bg-[#F5D66E] text-[#080808]" : "border border-[#303030] bg-[#292929] text-[#A3A3A3] hover:bg-[#292929]/60"
              }`}
            >
              <ViewList size={16} />
            </button>
          </div>
        </div>
      </div>

      {visible.length === 0 && (
        <div className="rounded-[16px] border border-[#303030] bg-[#202020] p-10 text-center">
          <Search size={30} className="text-[#525252] mx-auto mb-3" />
          <b className="text-white block mb-1">No matching recordings</b>
          <p className="text-sm text-[#737373]">No recordings matched "{search}".</p>
        </div>
      )}

      {viewMode === "grid" && (
        <motion.ul layout className="grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
          <AnimatePresence initial={false}>
            {visible.map((rec) => {
              const thumbUrl = rec.storage_path ? thumbUrls[rec.storage_path] : null;
              const format = getRecordingFormat(rec);
              const isFav = favoriteIds.has(String(rec.id)) || Boolean(rec._optimisticFav);
              return (
                <motion.li
                  layout
                  key={rec.id}
                  initial={{ opacity: 0, scale: 0.94 }}
                  animate={{ opacity: 1, scale: 1 }}
                  exit={{ opacity: 0, scale: 0.92 }}
                  whileHover={{ y: -4 }}
                  className="group"
                >
                  <div className="h-full rounded-[12px] border border-[#303030] bg-[#202020] overflow-hidden flex flex-col transition-all duration-200 hover:border-[#F5D66E]/40 hover:shadow-[0_0_24px_rgba(245,214,110,0.12)]">
                    <div className="relative aspect-video w-full overflow-hidden bg-black">
                      {thumbUrl ? (
                        <video src={`${thumbUrl}#t=0.1`} preload="metadata" muted playsInline className="h-full w-full object-cover" />
                      ) : (
                        <div className="h-full w-full flex items-center justify-center bg-[#15191e] text-[#525252]"><Film size={32} /></div>
                      )}
                      <div className="absolute top-2 right-2 flex flex-col gap-1.5">
                        <button
                          type="button"
                          onClick={(e) => { e.stopPropagation(); toggleFavoriteRec(rec.id, isFav); }}
                          disabled={busy === rec.id}
                          aria-label={isFav ? "Remove from favorites" : "Add to favorites"}
                          className={`rounded-[8px] p-1.5 transition-all duration-200 ${
                            isFav
                              ? "bg-[#F5D66E] text-[#080808] shadow-lg shadow-[#F5D66E]/40"
                              : "bg-black/60 text-white hover:bg-[#F5D66E]/20 hover:text-[#F5D66E]"
                          }`}
                        >
                          <Heart size={16} fill={isFav ? "currentColor" : "none"} />
                        </button>
                        <button
                          type="button"
                          onClick={(e) => { e.stopPropagation(); setConfirm(rec); }}
                          disabled={busy === rec.id}
                          className="rounded-[8px] p-1.5 bg-black/60 text-white hover:bg-white/10 transition-colors"
                        >
                          <MoreVertical size={16} />
                        </button>
                      </div>
                      <div className="absolute bottom-2 right-2 rounded-[8px] bg-black/60 px-2.5 py-1">
                        <span className="text-xs font-bold text-white">{fmtDuration(rec.duration_seconds || 0)}</span>
                      </div>
                    </div>
                    <div className="flex flex-1 flex-col p-4">
                      <div>
                        <span className="line-clamp-1 font-bold text-white cursor-pointer" onClick={() => edit(rec)}>
                          {rec.title}
                        </span>
                        <p className="mt-1 text-xs text-[#737373]">
                          {fmtDuration(rec.duration_seconds || 0)}{rec.size_bytes ? ` · ${fmtBytes(rec.size_bytes)}` : ""} · {dateLabel(rec)}
                        </p>
                      </div>
                      <div className="mt-auto pt-3 flex flex-wrap gap-2">
                        <Button variant="ghost" className="flex-1 !py-2.5 text-xs" onClick={(e) => { e.stopPropagation(); play(rec); }} disabled={busy === rec.id} loading={busy === rec.id}>
                          <Play size={14} /> Play
                        </Button>
                        <Button variant="ghost" className="!px-3 !py-2.5 text-xs" onClick={(e) => { e.stopPropagation(); edit(rec); }} disabled={busy === rec.id}>
                          <Scissors size={14} /> Edit
                        </Button>
                        <Button variant="ghost" className="!px-3 !py-2.5 text-xs" onClick={(e) => { e.stopPropagation(); download(rec); }} disabled={busy === rec.id}>
                          <Download size={14} />
                        </Button>
                        <Button variant="danger" className="!px-3 !py-2.5 text-xs" onClick={() => setConfirm(rec)} disabled={busy === rec.id}>
                          <Trash2 size={14} />
                        </Button>
                      </div>
                    </div>
                  </div>
                </motion.li>
              );
            })}
          </AnimatePresence>
        </motion.ul>
      )}

      {viewMode === "list" && (
        <div className="rounded-[12px] border border-[#303030] bg-[#202020] overflow-x-auto">
          <table className="w-full text-left">
            <thead>
              <tr className="border-b border-[#303030] bg-[#292929]">
                <th className="px-4 py-3 text-xs font-semibold text-[#737373]">Title</th>
                <th className="px-4 py-3 text-xs font-semibold text-[#737373]">Duration</th>
                <th className="px-4 py-3 text-xs font-semibold text-[#737373]">Size</th>
                <th className="px-4 py-3 text-xs font-semibold text-[#737373]">Date</th>
                <th className="px-4 py-3 text-xs font-semibold text-[#737373]">Format</th>
                <th className="px-4 py-3 text-xs font-semibold text-[#737373] text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#303030]">
              {visible.map((rec) => {
                const format = getRecordingFormat(rec);
                const isFav = favoriteIds.has(String(rec.id)) || Boolean(rec._optimisticFav);
                return (
                  <tr key={rec.id} className="hover:bg-[#292929]/50 transition-colors">
                    <td className="px-4 py-4">
                      <div className="flex items-center gap-3">
                        <div className="relative h-10 w-12 rounded-[8px] overflow-hidden bg-black">
                          {rec.storage_path ? (
                            <video src={`${thumbUrls[rec.storage_path]}#t=0.1`} preload="metadata" muted playsInline className="h-full w-full object-cover" />
                          ) : (
                            <div className="h-full w-full flex items-center justify-center text-[#525252]"><Film size={14} /></div>
                          )}
                        </div>
                        <span className="line-clamp-1 font-bold text-white cursor-pointer" onClick={() => edit(rec)}>
                          {rec.title}
                        </span>
                      </div>
                    </td>
                    <td className="px-4 py-4 text-sm text-[#A3A3A3] tabular-nums">{fmtDuration(rec.duration_seconds || 0)}</td>
                    <td className="px-4 py-4 text-sm text-[#A3A3A3] tabular-nums">{rec.size_bytes ? fmtBytes(rec.size_bytes) : "—"}</td>
                    <td className="px-4 py-4 text-sm text-[#A3A3A3]">{dateLabel(rec)}</td>
                    <td className="px-4 py-4">
                      <span className="inline-block rounded-[6px] border border-[#303030] bg-[#15191e] px-2 py-0.5 text-xs text-[#737373]">{format}</span>
                    </td>
                    <td className="px-4 py-4 text-right whitespace-nowrap">
                      <button
                        onClick={(e) => { e.stopPropagation(); toggleFavoriteRec(rec.id, isFav); }}
                        className={`p-1.5 transition-colors ${isFav ? "text-[#F5D66E]" : "text-[#737373] hover:text-white"}`}
                      >
                        <Heart size={16} fill={isFav ? "currentColor" : "none"} />
                      </button>
                      <button onClick={() => edit(rec)} className="ml-2 p-1.5 text-[#A3A3A3] hover:text-white transition-colors" title="Edit"><Scissors size={16} /></button>
                      <button onClick={() => download(rec)} className="ml-2 p-1.5 text-[#A3A3A3] hover:text-white transition-colors" title="Download"><Download size={16} /></button>
                      <button onClick={() => setConfirm(rec)} className="ml-2 p-1.5 text-[#A3A3A3] hover:text-rose-400 transition-colors" title="Delete"><Trash2 size={16} /></button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      <AnimatePresence>
        {player && (
          <Modal onClose={() => setPlayer(null)}>
            <h3 className="mb-3 pr-8 font-bold text-white">{player.rec.title}</h3>
            <video src={player.url} controls autoPlay className="aspect-video w-full rounded-[12px] bg-black" />
          </Modal>
        )}
        {renameTarget && (
          <Modal onClose={() => !busy && setRenameTarget(null)}>
            <form onSubmit={submitRename} className="max-w-sm space-y-4">
              <h3 className="text-lg font-extrabold text-white">Rename recording</h3>
              <p className="text-sm text-[#737373]">Enter a new title for "{renameTarget.title}".</p>
              <input type="text" value={renameValue} maxLength={100} autoFocus onChange={(e) => { setRenameValue(e.target.value); setRenameErr(""); }} className="input-field" />
              {renameErr && <p className="text-xs font-medium text-rose-300">{renameErr}</p>}
              <div className="mt-5 flex gap-3">
                <Button type="submit" loading={busy === renameTarget.id}>Save name</Button>
                <Button variant="ghost" type="button" onClick={() => setRenameTarget(null)} disabled={!!busy}>Cancel</Button>
              </div>
            </form>
          </Modal>
        )}
        {confirm && (
          <Modal onClose={() => !busy && setConfirm(null)}>
            <div className="max-w-sm space-y-4">
              <h3 className="text-lg font-extrabold text-white">Delete this recording?</h3>
              <p className="mt-2 text-sm text-[#737373]">"{confirm.title}" will be removed permanently.</p>
              <div className="mt-5 flex gap-3">
                <Button variant="danger" onClick={remove} loading={busy === confirm.id}>Delete recording</Button>
                <Button variant="ghost" onClick={() => setConfirm(null)} disabled={!!busy}>Keep it</Button>
              </div>
            </div>
          </Modal>
        )}
      </AnimatePresence>
    </section>
  );
}
