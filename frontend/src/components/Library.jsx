import { useCallback, useEffect, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import toast from "react-hot-toast";
import { Clapperboard, Download, Loader2, Play, Scissors, Trash2, X } from "lucide-react";
import { api, errMsg } from "../api";
import { supabase } from "../supabase";
import { fmtBytes, fmtDuration } from "../constants";
import { Button } from "./ui";

function Modal({ children, onClose }) {
  useEffect(() => {
    const k = (e) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", k);
    return () => window.removeEventListener("keydown", k);
  }, [onClose]);
  return (
    <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} onClick={onClose}
      className="fixed inset-0 z-50 grid place-items-center bg-black/70 p-4 backdrop-blur-sm">
      <motion.div initial={{ scale: 0.92, y: 20 }} animate={{ scale: 1, y: 0 }} exit={{ scale: 0.95, opacity: 0 }} onClick={(e) => e.stopPropagation()}
        role="dialog" aria-modal="true" className="glass relative w-full max-w-3xl bg-ink-900 p-5">
        <button onClick={onClose} aria-label="Close" className="absolute right-4 top-4 rounded-lg p-1 text-slate-400 hover:text-white"><X size={20} /></button>
        {children}
      </motion.div>
    </motion.div>
  );
}

export default function Library({ refreshKey, onEditRecording }) {
  const [items, setItems] = useState(null);
  const [player, setPlayer] = useState(null);
  const [confirm, setConfirm] = useState(null);
  const [busy, setBusy] = useState(null);

  const load = useCallback(async () => {
    try {
      if (supabase) {
        const { data, error } = await supabase.from("recordings").select("*").order("created_at", { ascending: false });
        if (error) throw error;
        setItems(data || []);
      } else {
        setItems((await api.get("/recordings")).data);
      }
    } catch (e) { toast.error(e.message || errMsg(e)); setItems([]); }
  }, []);
  useEffect(() => { load(); }, [load, refreshKey]);
  useEffect(() => () => player && URL.revokeObjectURL(player.url), [player]);

  const fetchBlob = async (rec) => {
    if (supabase) {
      if (!rec.storage_path) throw new Error("No cloud recording file found for this entry");
      const { data, error } = await supabase.storage.from("recordings").download(rec.storage_path);
      if (error) throw error;
      return data;
    }
    return (await api.get(`/recordings/${rec.id}/file`, { responseType: "blob", timeout: 0 })).data;
  };

  const play = async (rec) => {
    setBusy(rec.id);
    try { setPlayer({ rec, url: URL.createObjectURL(await fetchBlob(rec)) }); }
    catch (e) { toast.error(e.message || errMsg(e)); }
    finally { setBusy(null); }
  };

  const edit = async (rec) => {
    setBusy(rec.id);
    try {
      const blob = await fetchBlob(rec);
      onEditRecording?.({
        blob,
        duration: rec.duration_seconds || 1,
        width: rec.width || 0,
        height: rec.height || 0,
        quality: rec.quality || "720p",
        fps: rec.fps || 30,
        title: rec.title,
      });
    } catch (e) { toast.error(e.message || errMsg(e)); }
    finally { setBusy(null); }
  };

  const download = async (rec) => {
    setBusy(rec.id);
    try {
      const blob = await fetchBlob(rec);
      const url = URL.createObjectURL(blob);
      const ext = rec.format === "mp4" || rec.mime_type?.includes("mp4") || blob.type?.includes("mp4") ? "mp4" : "webm";
      const a = document.createElement("a");
      a.href = url;
      a.download = `${rec.title.replace(/[^\w\- ]+/g, "") || "recording"}.${ext}`;
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 5000);
      toast.success("Download started");
    } catch (e) { toast.error(e.message || errMsg(e)); }
    finally { setBusy(null); }
  };

  const remove = async () => {
    const rec = confirm;
    setBusy(rec.id);
    try {
      if (supabase) {
        if (rec.storage_path) {
          await supabase.storage.from("recordings").remove([rec.storage_path]);
        }
        const { error } = await supabase.from("recordings").delete().eq("id", rec.id);
        if (error) throw error;
      } else {
        await api.delete(`/recordings/${rec.id}`);
      }
      setItems((l) => l.filter((x) => x.id !== rec.id));
      toast.success("Recording deleted");
      setConfirm(null);
    } catch (e) { toast.error(e.message || errMsg(e)); }
    finally { setBusy(null); }
  };

  return (
    <section>
      <div className="mb-4 flex items-end justify-between">
        <h2 className="text-xl font-extrabold">Your library</h2>
        {items && <span className="text-sm text-slate-400">{items.length} recording{items.length === 1 ? "" : "s"}</span>}
      </div>

      {items === null && <div className="grid place-items-center py-16 text-slate-400"><Loader2 className="animate-spin" /></div>}

      {items?.length === 0 && (
        <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} className="glass grid place-items-center gap-2 px-6 py-14 text-center">
          <motion.div animate={{ y: [0, -6, 0] }} transition={{ repeat: Infinity, duration: 2.4 }} className="text-indigo-300"><Clapperboard size={40} /></motion.div>
          <b>No recordings yet</b>
          <p className="max-w-xs text-sm text-slate-400">Record your screen above and choose "Save to library" to keep it here.</p>
        </motion.div>
      )}

      <motion.ul layout className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
        <AnimatePresence initial={false}>
          {items?.map((r) => (
            <motion.li layout key={r.id} initial={{ opacity: 0, scale: 0.92 }} animate={{ opacity: 1, scale: 1 }} exit={{ opacity: 0, scale: 0.9 }}
              whileHover={{ y: -4 }} className="glass flex flex-col gap-4 p-5">
              <div className="flex items-start justify-between gap-3">
                <h3 className="line-clamp-2 font-bold leading-snug">{r.title}</h3>
                <span className="shrink-0 rounded-lg bg-indigo-500/15 px-2 py-1 text-xs font-bold text-indigo-200">{r.quality.toUpperCase()}</span>
              </div>
              <p className="text-xs text-slate-400">
                {fmtDuration(r.duration_seconds)} · {fmtBytes(r.size_bytes)} · {new Date(r.created_at).toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" })}
              </p>
              <div className="mt-auto flex gap-2">
                <Button className="flex-1 !py-2.5" onClick={() => play(r)} disabled={busy === r.id} loading={busy === r.id}><Play size={15} /> Play</Button>
                {onEditRecording && (
                  <Button variant="ghost" className="!px-3.5 !py-2.5" aria-label="Edit" title="Edit recording" onClick={() => edit(r)} disabled={busy === r.id}><Scissors size={16} /></Button>
                )}
                <Button variant="ghost" className="!px-3.5 !py-2.5" aria-label="Download" onClick={() => download(r)} disabled={busy === r.id}><Download size={16} /></Button>
                <Button variant="ghost" className="!px-3.5 !py-2.5 hover:!bg-rose-500/20" aria-label="Delete" onClick={() => setConfirm(r)} disabled={busy === r.id}><Trash2 size={16} /></Button>
              </div>
            </motion.li>
          ))}
        </AnimatePresence>
      </motion.ul>

      <AnimatePresence>
        {player && (
          <Modal onClose={() => setPlayer(null)}>
            <h3 className="mb-3 pr-8 font-bold">{player.rec.title}</h3>
            <video src={player.url} controls autoPlay className="aspect-video w-full rounded-2xl bg-black" />
          </Modal>
        )}
        {confirm && (
          <Modal onClose={() => !busy && setConfirm(null)}>
            <div className="max-w-md">
              <h3 className="text-lg font-extrabold">Delete this recording?</h3>
              <p className="mt-2 text-sm text-slate-400">"{confirm.title}" will be removed permanently. This can't be undone.</p>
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
