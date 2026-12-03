import { useState } from "react";
import { motion } from "framer-motion";
import { LogOut } from "lucide-react";
import { Logo } from "../components/ui";
import Recorder from "../components/Recorder";
import Library from "../components/Library";
import VideoEditor from "../components/editor/VideoEditor";
import { useAuth } from "../AuthContext";

export default function Dashboard() {
  const { user, logout } = useAuth();
  const [refreshKey, setRefreshKey] = useState(0);
  const [libraryEditRec, setLibraryEditRec] = useState(null);
  return (
    <div className="relative min-h-screen">
      <div className="pointer-events-none fixed inset-0 overflow-hidden">
        <div className="absolute -top-40 left-1/4 h-96 w-96 animate-blob rounded-full bg-indigo-600/20 blur-3xl" />
        <div className="absolute bottom-0 right-0 h-96 w-96 animate-blob rounded-full bg-violet-600/15 blur-3xl [animation-delay:5s]" />
      </div>
      <header className="sticky top-0 z-30 border-b border-white/10 bg-ink-950/70 backdrop-blur-xl">
        <div className="mx-auto flex max-w-6xl items-center justify-between px-5 py-3">
          <Logo size={32} />
          <div className="flex items-center gap-4">
            <span className="hidden text-sm text-slate-300 sm:block">{user.full_name}</span>
            <button onClick={logout} className="inline-flex items-center gap-2 rounded-xl border border-white/10 px-3.5 py-2 text-sm font-semibold text-slate-300 transition hover:bg-white/10">
              <LogOut size={16} /> Sign out
            </button>
          </div>
        </div>
      </header>
      <motion.main initial={{ opacity: 0, y: 16 }} animate={{ opacity: 1, y: 0 }} className="relative mx-auto max-w-6xl space-y-10 px-5 py-8">
        <div>
          <h1 className="text-3xl font-extrabold tracking-tight">Hi, {user.full_name.split(" ")[0]}</h1>
          <p className="mt-1 text-slate-400">Record in the quality you need. Recordings stay in the app until you download them.</p>
        </div>
        {libraryEditRec ? (
          <VideoEditor
            recording={libraryEditRec}
            onBack={() => setLibraryEditRec(null)}
            onSavedToLibrary={() => setRefreshKey((k) => k + 1)}
          />
        ) : (
          <>
            <Recorder onSaved={() => setRefreshKey((k) => k + 1)} />
            <Library refreshKey={refreshKey} onEditRecording={setLibraryEditRec} />
          </>
        )}
      </motion.main>
    </div>
  );
}
