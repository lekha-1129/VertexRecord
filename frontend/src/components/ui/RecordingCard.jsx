import { useState } from "react";
import { motion } from "framer-motion";
import { Play, Download, MoreVertical, Heart } from "lucide-react";
import { fmtDuration, fmtBytes } from "../../constants";
import { Button } from "./Button";
import { toggleFavorite } from "../../utils/favoritesApi";
import toast from "react-hot-toast";

export default function RecordingCard({
  rec,
  thumbUrl,
  isFavorite = false,
  onToggleFavorite,
  onEdit,
  onDelete,
  onPlay,
  onDownload,
  onMore,
  format = "WEBM",
  dateLabel,
}) {
  const [toggling, setToggling] = useState(false);

  const handleFavorite = async (e) => {
    e.stopPropagation();
    setToggling(true);
    try {
      const result = await toggleFavorite(rec.user_id, rec.id);
      onToggleFavorite?.(rec.id, result.favorited);
    } catch (err) {
      toast.error(err?.message || "Failed to update favorite");
    } finally {
      setToggling(false);
    }
  };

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
            <video
              src={`${thumbUrl}#t=0.1`}
              preload="metadata"
              muted
              playsInline
              className="h-full w-full object-cover transition-opacity duration-200 group-hover:opacity-90"
            />
          ) : (
            <div className="h-full w-full flex items-center justify-center bg-[#15191e] text-[#737373]">
              <Play size={32} />
            </div>
          )}
          <div className="absolute top-2 right-2 flex flex-col gap-1.5">
            <button
              type="button"
              onClick={handleFavorite}
              disabled={toggling}
              aria-label={isFavorite ? "Remove from favorites" : "Add to favorites"}
              className={`rounded-[8px] p-1.5 transition-all duration-200 ${
                isFavorite
                  ? "bg-[#F5D66E] text-[#080808] shadow-lg shadow-[#F5D66E]/40"
                  : "bg-black/60 text-white hover:bg-[#F5D66E]/20 hover:text-[#F5D66E]"
              }`}
            >
              <Heart size={16} fill={isFavorite ? "currentColor" : "none"} />
            </button>
            {onMore && (
              <button
                type="button"
                onClick={(e) => { e.stopPropagation(); onMore(rec); }}
                className="rounded-[8px] p-1.5 bg-black/60 text-white hover:bg-white/10 transition-colors"
              >
                <MoreVertical size={16} />
              </button>
            )}
          </div>
          <div className="absolute bottom-2 left-2 flex items-center gap-1.5">
            <span className="rounded-[6px] bg-black/60 px-2 py-0.5 text-[10px] font-bold text-white backdrop-blur-sm">
              {format}
            </span>
            {rec.quality && (
              <span className="rounded-[6px] bg-[#303030]/80 px-2 py-0.5 text-[10px] font-bold text-[#A3A3A3] backdrop-blur-sm border border-[#303030]">
                {rec.quality.toUpperCase()}
              </span>
            )}
          </div>
          <div className="absolute bottom-2 right-2 rounded-[8px] bg-black/60 px-2.5 py-1">
            <span className="text-xs font-bold text-white">{fmtDuration(rec.duration_seconds || 0)}</span>
          </div>
        </div>

        <div className="flex flex-1 flex-col p-4">
          <div>
            <span
              className="line-clamp-1 font-bold text-white transition-colors hover:text-[#F5D66E] cursor-pointer"
              onClick={(e) => { e.stopPropagation(); onEdit?.(rec); }}
            >
              {rec.title}
            </span>
            <p className="mt-1 text-xs text-[#737373]">
              {fmtDuration(rec.duration_seconds || 0)}{rec.size_bytes ? ` · ${fmtBytes(rec.size_bytes)}` : ""}{dateLabel ? ` · ${dateLabel}` : ""}
            </p>
          </div>

          <div className="mt-auto pt-3 flex flex-wrap gap-2">
            <Button
              variant="ghost"
              className="flex-1 !py-2.5 text-xs"
              onClick={(e) => { e.stopPropagation(); onPlay?.(rec); }}
            >
              <Play size={14} /> Play
            </Button>
            {onEdit && (
              <Button
                variant="ghost"
                className="!px-3 !py-2.5 text-xs"
                onClick={(e) => { e.stopPropagation(); onEdit(rec); }}
              >
                Edit
              </Button>
            )}
            <Button
              variant="ghost"
              className="!px-3 !py-2.5 text-xs"
              onClick={(e) => { e.stopPropagation(); onDownload?.(rec); }}
            >
              <Download size={14} />
            </Button>
          </div>
        </div>
      </div>
    </motion.li>
  );
}
