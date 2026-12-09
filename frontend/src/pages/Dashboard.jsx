import { motion } from "framer-motion";
import { useOutletContext } from "react-router-dom";
import Recorder from "../components/Recorder";
import { useAuth } from "../AuthContext";

export default function Dashboard() {
  const { user } = useAuth();
  const outlet = useOutletContext();

  return (
    <motion.div initial={{ opacity: 0, y: 16 }} animate={{ opacity: 1, y: 0 }} className="space-y-8">
      <div>
        <h1 className="text-3xl font-extrabold tracking-tight">Hi, {user.full_name.split(" ")[0]}</h1>
        <p className="mt-1 text-slate-400">Record in the quality you need. Recordings stay in the app until you download them.</p>
      </div>
      <Recorder onSaved={() => outlet?.bumpRefresh?.()} />
    </motion.div>
  );
}
