import { motion } from "framer-motion";
import { useNavigate, useOutletContext } from "react-router-dom";
import Library from "../components/Library";

export default function LibraryPage() {
  const navigate = useNavigate();
  const outlet = useOutletContext();
  const refreshKey = outlet?.refreshKey ?? 0;

  return (
    <motion.div initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} className="space-y-6">
      <div>
        <h1 className="text-3xl font-extrabold tracking-tight">Library</h1>
        <p className="mt-1 text-slate-400">Preview, edit, download, rename, or manage all your saved recordings.</p>
      </div>
      <Library
        refreshKey={refreshKey}
        onEditRecording={(editorRecording, rawRec) => {
          navigate(`/editor/${rawRec.id}`, { state: { editorRecording } });
        }}
      />
    </motion.div>
  );
}
