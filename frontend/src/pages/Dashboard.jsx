import { useCallback, useEffect, useMemo, useState } from "react";
import { motion, AnimatePresence } from "framer-motion";
import { useLocation, useNavigate, useOutletContext } from "react-router-dom";
import {
  Search as SearchIcon,
  Bell,
  User,
  Play,
  Clock,
  Download,
  Eye,
  Plus,
  Monitor,
  Video,
  Film,
  MoreVertical,
  Heart,
  Scissors,
  Crown,
  HardDrive,
} from "lucide-react";
import { useAuth } from "../AuthContext";
import { useSubscription } from "../SubscriptionContext";
import { supabase } from "../supabase";
import { fmtBytes, fmtDuration } from "../constants";
import Recorder from "../components/Recorder";
import {
  STATS_UPDATED_EVENT,
  getRecordingStats,
  recordDownload,
  recordView,
} from "../utils/recordingStats";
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

export default function Dashboard() {
  const navigate = useNavigate();
  const location = useLocation();

  useEffect(() => {
    if (location.state?.scrollTo === "recorder-section" || location.hash === "#recorder-section") {
      setTimeout(() => {
        document.getElementById("recorder-section")?.scrollIntoView({ behavior: "smooth" });
      }, 120);
    }
  }, [location.state, location.hash]);
  const { user } = useAuth();
  const { isPremium, storageLimitBytes, openUpgradeModal } = useSubscription();
  const outlet = useOutletContext();
  const refreshKey = outlet?.refreshKey ?? 0;
  const [items, setItems] = useState(null);
  const [thumbUrls, setThumbUrls] = useState({});
  const [loadError, setLoadError] = useState(null);
  const [favoriteIds, setFavoriteIds] = useState(new Set());
  const [statsVersion, setStatsVersion] = useState(0);
  const [search, setSearch] = useState("");
  const [sortBy, setSortBy] = useState("newest");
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
      setLoadError(e?.message || "Failed to load recordings");
      setItems([]);
    }
  }, [user?.id]);

  useEffect(() => {
    load();
  }, [load, refreshKey]);

  useEffect(() => {
    const bumpStats = () => setStatsVersion((v) => v + 1);
    window.addEventListener(STATS_UPDATED_EVENT, bumpStats);
    window.addEventListener("storage", bumpStats);
    return () => {
      window.removeEventListener(STATS_UPDATED_EVENT, bumpStats);
      window.removeEventListener("storage", bumpStats);
    };
  }, []);

  useEffect(() => {
    if (!supabase || !user?.id) return;
    const channel = supabase
      .channel(`dashboard-recordings-${user.id}`)
      .on(
        "postgres_changes",
        {
          event: "*",
          schema: "public",
          table: "recordings",
          filter: `user_id=eq.${user.id}`,
        },
        () => {
          load();
        }
      )
      .subscribe();

    return () => {
      supabase.removeChannel(channel);
    };
  }, [user?.id, load]);

  useEffect(() => () => player && URL.revokeObjectURL(player.url), [player]);

  const totalDuration = useMemo(() => {
    if (!items) return 0;
    return items.reduce((sum, r) => sum + (r.duration_seconds || 0), 0);
  }, [items]);

  const liveStats = useMemo(
    () => getRecordingStats(user?.id, items || []),
    [user?.id, items, statsVersion]
  );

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
      toast.error(e?.message || "Failed to load recording");
    } finally {
      setBusy(null);
    }
  };

  const edit = async (rec) => {
    setBusy(rec.id);
    try {
      const blob = await fetchRecordingBlob(rec);
      outlet?.bumpRefresh?.();
      window.dispatchEvent(new CustomEvent("vertex-edit-recording", { detail: { rec, blob } }));
    } catch (e) {
      toast.error(e?.message || "Failed to open editor");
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
      a.href = url;
      a.download = `${rec.title.replace(/[^\w\- ]+/g, "") || "recording"}.webm`;
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 5000);
      recordDownload(user?.id, rec.id);
      toast.success("Download started");
    } catch (e) {
      toast.error(e?.message || "Download failed");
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
      toast.error(err?.message || "Rename failed");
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
      toast.error(e?.message || "Delete failed");
    } finally {
      setBusy(null);
    }
  };

  const h = Math.floor(totalDuration / 3600);
  const m = Math.floor((totalDuration % 3600) / 60);
  const s = totalDuration % 60;
  const durationStr = h ? `${h}:${String(m).padStart(2,"0")}:${String(s).padStart(2,"0")}` : `${String(m).padStart(2,"0")}:${String(s).padStart(2,"0")}`;

  const dateLabel = (rec) => new Date(rec.created_at).toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" });

  if (items === null) {
    return <PageLoading className="h-full" />;
  }

  const allFiltered = filteredItems || [];
  const visible = allFiltered.slice(0, 3);

  return (
    <motion.div initial={{ opacity: 0, y: 16 }} animate={{ opacity: 1, y: 0 }} className="space-y-8">
      <div className="flex flex-col gap-4 md:flex-row md:items-center md:justify-between">
        <div>
          <h1 className="text-3xl font-extrabold tracking-tight text-white">Hi, {user?.full_name?.split(" ")[0] || "there"}</h1>
          <p className="mt-1 text-sm text-[#737373]">Record in the quality you need. Recordings stay in your library until you download them.</p>
        </div>
        <div className="relative w-full md:w-64">
          <div className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-[#737373]"><SearchIcon size={16} /></div>
          <input id="dashboard-search" name="dashboard-search" type="search" value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search recordings..." className="input-field !pl-10" />
        </div>
      </div>

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <div className="rounded-[12px] border border-[#303030] bg-[#202020] p-5 hover:border-[#F5D66E]/40 transition-colors">
          <div className="flex items-center justify-between mb-2"><div className="rounded-[8px] p-2 bg-[#F5D66E]/10 text-[#F5D66E]"><Play size={16} /></div></div>
          <p className="text-xs font-semibold text-[#737373] uppercase tracking-wider">Total Recordings</p>
          <p className="mt-1 text-2xl font-extrabold text-white tabular-nums">{items?.length || 0}</p>
        </div>
        <div className="rounded-[12px] border border-[#303030] bg-[#202020] p-5 hover:border-[#F5D66E]/40 transition-colors">
          <div className="flex items-center justify-between mb-2"><div className="rounded-[8px] p-2 bg-[#A3A3A3]/10 text-[#A3A3A3]"><Clock size={16} /></div></div>
          <p className="text-xs font-semibold text-[#737373] uppercase tracking-wider">Total Duration</p>
          <p className="mt-1 text-2xl font-extrabold text-white tabular-nums">{durationStr}</p>
        </div>
        <div className="rounded-[12px] border border-[#303030] bg-[#202020] p-5 hover:border-[#F5D66E]/40 transition-colors">
          <div className="flex items-center justify-between mb-2"><div className="rounded-[8px] p-2 bg-[#A3A3A3]/10 text-[#A3A3A3]"><Eye size={16} /></div></div>
          <p className="text-xs font-semibold text-[#737373] uppercase tracking-wider">Total Views</p>
          <p className="mt-1 text-2xl font-extrabold text-white tabular-nums">{liveStats.totalViews}</p>
        </div>
        <div className="rounded-[12px] border border-[#303030] bg-[#202020] p-5 hover:border-[#F5D66E]/40 transition-colors">
          <div className="flex items-center justify-between mb-2"><div className="rounded-[8px] p-2 bg-[#A3A3A3]/10 text-[#A3A3A3]"><Download size={16} /></div></div>
          <p className="text-xs font-semibold text-[#737373] uppercase tracking-wider">Total Downloads</p>
          <p className="mt-1 text-2xl font-extrabold text-white tabular-nums">{liveStats.totalDownloads}</p>
        </div>
      </div>

      <div className="flex flex-col gap-4 rounded-[14px] border border-[#F5D66E]/30 bg-gradient-to-r from-[#202020] via-[#1c1b16] to-[#202020] p-5 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex items-center gap-3.5">
          <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[#F5D66E]/15 text-[#F5D66E]">
            {isPremium ? <Crown size={20} /> : <HardDrive size={20} />}
          </div>
          <div>
            <div className="flex items-center gap-2">
              <span className="text-sm font-bold text-white">
                {isPremium ? "Vertex Pro Plan Active" : "Free Plan Storage"}
              </span>
              <span className={`rounded-full px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider ${
                isPremium ? "bg-[#F5D66E] text-[#080808]" : "border border-[#F5D66E]/40 text-[#F5D66E]"
              }`}>
                {isPremium ? "PRO" : "FREE"}
              </span>
            </div>
            <p className="mt-0.5 text-xs text-[#A3A3A3]">
              Using {fmtBytes((items || []).reduce((acc, r) => acc + (Number(r.size_bytes) || 0), 0))} of {fmtBytes(storageLimitBytes)}
              {!isPremium && " · Upgrade for 10 GB storage, 4K upscaling, 120 FPS & notification hiding"}
            </p>
          </div>
        </div>
        {!isPremium && (
          <Button variant="primary" onClick={() => openUpgradeModal("Vertex Pro Features")} className="!px-4 !py-2.5 shrink-0">
            <Crown size={15} /> Upgrade to Pro
          </Button>
        )}
      </div>

      <section className="rounded-[16px] border border-[#303030] bg-[#202020] p-6">
        <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between mb-6">
          <div>
            <h2 className="text-lg font-bold text-white">Quick recording</h2>
            <p className="mt-1 text-sm text-[#737373]">Start capturing your screen instantly.</p>
          </div>
          <Button variant="primary" onClick={() => window.dispatchEvent(new CustomEvent("vertex-start-recording"))} className="!py-3 shrink-0">
            <Plus size={16} /> Start New Recording
          </Button>
        </div>
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <button
            type="button"
            onClick={() => window.dispatchEvent(new CustomEvent("vertex-start-recording"))}
            className="rounded-[12px] border border-[#303030] bg-[#292929] p-4 text-left hover:border-[#F5D66E]/40 hover:bg-[#F5D66E]/10 transition-colors"
          >
            <div className="inline-flex rounded-full bg-[#F5D66E]/10 p-2.5 text-[#F5D66E] mb-3"><Monitor size={20} /></div>
            <h3 className="text-sm font-semibold text-white">Screen Recording</h3>
            <p className="mt-1 text-xs text-[#737373]">Capture your screen with audio</p>
          </button>
          <button
            type="button"
            onClick={() => {
              document.getElementById("recorder-section")?.scrollIntoView({ behavior: "smooth" });
              toast("Enable Webcam Overlay below to record from your camera.");
            }}
            className="rounded-[12px] border border-[#303030] bg-[#292929] p-4 text-left hover:border-[#F5D66E]/40 hover:bg-[#F5D66E]/10 transition-colors"
          >
            <div className="inline-flex rounded-full bg-[#A3A3A3]/10 p-2.5 text-[#A3A3A3] mb-3"><Video size={20} /></div>
            <h3 className="text-sm font-semibold text-white">Camera Recording</h3>
            <p className="mt-1 text-xs text-[#737373]">Record from your webcam</p>
          </button>
          <button
            type="button"
            onClick={() => window.dispatchEvent(new CustomEvent("vertex-start-recording"))}
            className="rounded-[12px] border border-[#303030] bg-[#292929] p-4 text-left hover:border-[#F5D66E]/40 hover:bg-[#F5D66E]/10 transition-colors"
          >
            <div className="inline-flex rounded-full bg-[#A3A3A3]/10 p-2.5 text-[#A3A3A3] mb-3"><Film size={20} /></div>
            <h3 className="text-sm font-semibold text-white">Screen + Camera</h3>
            <p className="mt-1 text-xs text-[#737373]">Record both simultaneously</p>
          </button>
          <button
            type="button"
            onClick={() => navigate("/favorites")}
            className="rounded-[12px] border border-[#303030] bg-[#292929] p-4 text-left hover:border-[#F5D66E]/40 hover:bg-[#F5D66E]/10 transition-colors"
          >
            <div className="inline-flex rounded-full bg-[#A3A3A3]/10 p-2.5 text-[#A3A3A3] mb-3"><Heart size={20} /></div>
            <h3 className="text-sm font-semibold text-white">Favorites</h3>
            <p className="mt-1 text-xs text-[#737373]">View your favorited recordings</p>
          </button>
        </div>
      </section>

      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <h2 className="text-lg font-bold text-white">Recent recordings</h2>
          {allFiltered.length > 3 && (
            <button
              type="button"
              onClick={() => navigate("/library")}
              className="text-xs font-semibold text-[#F5D66E] hover:underline"
            >
              View all ({allFiltered.length})
            </button>
          )}
        </div>
        <select id="dashboard-sort" name="dashboard-sort" aria-label="Sort recent recordings" value={sortBy} onChange={(e) => setSortBy(e.target.value)} className="input-field w-auto sm:w-44 text-sm">
          <option value="newest">Newest first</option>
          <option value="oldest">Oldest first</option>
          <option value="name">Name (A–Z)</option>
        </select>
      </div>

      {items?.length === 0 ? (
        <EmptyState
          title="No recordings yet"
          subtitle="Record your screen to get started. Your recordings will appear here."
          actionLabel="Start Recording"
          action={() => window.dispatchEvent(new CustomEvent("vertex-start-recording"))}
        />
      ) : visible.length === 0 ? (
        <div className="rounded-[16px] border border-[#303030] bg-[#202020] p-10 text-center">
          <SearchIcon size={30} className="text-[#525252] mx-auto mb-3" />
          <b className="text-white block mb-1">No matching recordings</b>
          <p className="text-sm text-[#737373]">No recordings matched "{search}".</p>
        </div>
      ) : (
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
                          <MoreVertical size={14} />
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

      <Recorder onSaved={() => { load(); outlet?.bumpRefresh?.(); }} />
    </motion.div>
  );
}
