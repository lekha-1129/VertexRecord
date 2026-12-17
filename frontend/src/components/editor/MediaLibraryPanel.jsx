import { memo, useEffect, useMemo, useRef, useState } from "react";
import { Film, Loader2, RefreshCw, Search } from "lucide-react";
import { useAuth } from "../../AuthContext";
import { fmtDuration } from "../../constants";
import {
  getRecordingThumbnailUrls,
  listUserRecordings,
} from "../../utils/recordingsApi";

const LazyThumbnail = memo(function LazyThumbnail({ src, title }) {
  const hostRef = useRef(null);
  const [visible, setVisible] = useState(false);

  useEffect(() => {
    const host = hostRef.current;
    if (!host || !src || typeof IntersectionObserver === "undefined") return;
    const observer = new IntersectionObserver(
      ([entry]) => {
        if (entry.isIntersecting) {
          setVisible(true);
          observer.disconnect();
        }
      },
      { rootMargin: "120px" }
    );
    observer.observe(host);
    return () => observer.disconnect();
  }, [src]);

  return (
    <div ref={hostRef} className="relative aspect-video w-full overflow-hidden rounded-lg bg-[#111]">
      {src && visible ? (
        <video
          src={`${src}#t=0.1`}
          preload="metadata"
          muted
          playsInline
          className="h-full w-full object-cover"
          aria-label={`${title} preview`}
        />
      ) : (
        <div className="grid h-full w-full place-items-center text-[#666]">
          <Film size={20} />
        </div>
      )}
    </div>
  );
});

function MediaLibraryPanel({ currentRecordingId, onOpenRecording }) {
  const { user } = useAuth();
  const [items, setItems] = useState(null);
  const [thumbUrls, setThumbUrls] = useState({});
  const [error, setError] = useState("");
  const [search, setSearch] = useState("");
  const [sort, setSort] = useState("newest");
  const [openingId, setOpeningId] = useState(null);

  const load = async (force = false) => {
    setError("");
    try {
      const recordings = await listUserRecordings(user?.id, { force });
      setItems(recordings);
      const urls = await getRecordingThumbnailUrls(recordings);
      setThumbUrls(urls);
    } catch (e) {
      setError(e?.message || "Could not load your media.");
      setItems([]);
    }
  };

  useEffect(() => {
    load();
  }, [user?.id]);

  const visibleItems = useMemo(() => {
    const query = search.trim().toLowerCase();
    const list = (items || []).filter((item) =>
      !query || String(item.title || "").toLowerCase().includes(query)
    );
    return list.sort((a, b) => {
      if (sort === "oldest") return new Date(a.created_at) - new Date(b.created_at);
      if (sort === "name") return String(a.title || "").localeCompare(String(b.title || ""));
      return new Date(b.created_at) - new Date(a.created_at);
    });
  }, [items, search, sort]);

  const open = async (recording) => {
    if (!onOpenRecording || openingId) return;
    setOpeningId(recording.id);
    try {
      await onOpenRecording(recording);
    } finally {
      setOpeningId(null);
    }
  };

  return (
    <aside
      aria-label="Media library"
      className="flex h-full w-full shrink-0 flex-col overflow-hidden bg-[#171717]"
    >
      <div className="border-b border-[#343434] p-3">
        <div className="mb-3 flex items-center justify-between">
          <div>
            <h2 className="text-sm font-bold text-[#F5F5F5]">Media</h2>
            <p className="mt-0.5 text-[11px] text-[#777]">Your saved recordings</p>
          </div>
          <button
            type="button"
            onClick={() => load(true)}
            className="rounded-lg p-1.5 text-[#A1A1AA] transition hover:bg-[#292929] hover:text-white"
            title="Refresh media"
            aria-label="Refresh media"
          >
            <RefreshCw size={14} />
          </button>
        </div>
        <div className="relative">
          <Search size={14} className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-[#777]" />
          <input
            type="search"
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            placeholder="Search media"
            aria-label="Search editor media"
            className="w-full rounded-lg border border-[#343434] bg-[#202020] py-2 pl-8 pr-2 text-xs text-white outline-none transition placeholder:text-[#666] focus:border-[#F5D66E]/70"
          />
        </div>
        <select
          value={sort}
          onChange={(event) => setSort(event.target.value)}
          aria-label="Sort editor media"
          className="mt-2 w-full rounded-lg border border-[#343434] bg-[#202020] px-2 py-1.5 text-[11px] text-[#A1A1AA] outline-none focus:border-[#F5D66E]/70"
        >
          <option value="newest">Newest first</option>
          <option value="oldest">Oldest first</option>
          <option value="name">Name (A–Z)</option>
        </select>
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto p-2.5 [scrollbar-width:thin] [scrollbar-color:#343434_transparent]">
        {items === null && !error && (
          <div className="grid place-items-center py-10 text-[#A1A1AA]">
            <Loader2 size={20} className="animate-spin text-[#F5D66E]" />
          </div>
        )}
        {error && <p className="rounded-lg bg-red-500/10 p-2 text-xs text-red-300">{error}</p>}
        {items !== null && !error && visibleItems.length === 0 && (
          <p className="px-2 py-8 text-center text-xs leading-5 text-[#777]">
            {search ? "No media matches your search." : "Save a recording to make it available here."}
          </p>
        )}
        <div className="grid grid-cols-2 gap-2">
          {visibleItems.map((recording) => {
            const active = String(recording.id) === String(currentRecordingId);
            return (
              <button
                key={recording.id}
                type="button"
                onClick={() => open(recording)}
                disabled={!onOpenRecording || openingId !== null || active}
                className={`w-full rounded-lg border p-1.5 text-left transition ${
                  active
                    ? "border-[#F5D66E]/70 bg-[#F5D66E]/10"
                    : "border-transparent bg-[#202020] hover:border-[#454545] hover:bg-[#292929]"
                } disabled:cursor-default disabled:opacity-80`}
              >
                <LazyThumbnail
                  src={recording.storage_path ? thumbUrls[recording.storage_path] : null}
                  title={recording.title}
                />
                <div className="mt-1.5 flex items-center justify-between gap-1">
                  <span className={`truncate text-[11px] font-semibold ${active ? "text-[#F5D66E]" : "text-[#F5F5F5]"}`}>
                    {recording.title}
                  </span>
                  {openingId === recording.id && <Loader2 size={12} className="shrink-0 animate-spin text-[#F5D66E]" />}
                </div>
                <span className="mt-0.5 block text-[10px] text-[#888]">
                  {fmtDuration(recording.duration_seconds || 0)} · {recording.quality?.toUpperCase() || "VIDEO"}
                </span>
              </button>
            );
          })}
        </div>
      </div>
    </aside>
  );
}

export default memo(MediaLibraryPanel);
