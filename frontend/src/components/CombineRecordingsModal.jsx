import { useEffect, useState } from "react";
import { ArrowDown, ArrowUp, Film, GripVertical, X } from "lucide-react";
import { fmtDuration } from "../constants";
import { Button } from "./ui";

export default function CombineRecordingsModal({
  open,
  recordings,
  thumbUrls,
  onClose,
  onRemove,
  onReorder,
  onMove,
  onSave,
}) {
  const [draggedId, setDraggedId] = useState(null);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (event) => {
      if (event.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [open, onClose]);

  if (!open) return null;

  const totalDuration = recordings.reduce((sum, rec) => sum + (Number(rec.duration_seconds) || 0), 0);

  const dropOn = (targetId) => {
    if (draggedId && draggedId !== targetId) onReorder(draggedId, targetId);
    setDraggedId(null);
  };

  return (
    <div
      className="fixed inset-0 z-50 grid place-items-center bg-black/75 p-4 backdrop-blur-sm"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <section
        role="dialog"
        aria-modal="true"
        aria-labelledby="combine-recordings-title"
        className="flex max-h-[90vh] w-full max-w-2xl flex-col overflow-hidden rounded-2xl border border-[#343434] bg-[#171717] shadow-2xl"
      >
        <header className="flex items-start justify-between gap-4 border-b border-[#343434] px-5 py-4">
          <div>
            <h2 id="combine-recordings-title" className="text-lg font-bold text-white">Arrange combined project</h2>
            <p className="mt-1 text-xs text-[#A1A1AA]">
              Drag recordings into playback order. Originals stay unchanged.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close combined project ordering"
            className="rounded-lg p-1.5 text-[#A1A1AA] transition hover:bg-[#292929] hover:text-white"
          >
            <X size={18} />
          </button>
        </header>

        <div className="min-h-0 flex-1 overflow-y-auto p-4">
          <ol className="space-y-2">
            {recordings.map((rec, index) => {
              const thumbUrl = rec.storage_path ? thumbUrls[rec.storage_path] : null;
              return (
                <li
                  key={rec.id}
                  draggable
                  onDragStart={(event) => {
                    setDraggedId(rec.id);
                    event.dataTransfer.effectAllowed = "move";
                    event.dataTransfer.setData("text/plain", rec.id);
                  }}
                  onDragEnd={() => setDraggedId(null)}
                  onDragOver={(event) => {
                    event.preventDefault();
                    event.dataTransfer.dropEffect = "move";
                  }}
                  onDrop={(event) => {
                    event.preventDefault();
                    dropOn(rec.id);
                  }}
                  className={`flex items-center gap-3 rounded-xl border bg-[#202020] p-3 transition ${
                    draggedId === rec.id ? "border-[#F5D66E] opacity-60" : "border-[#343434] hover:border-[#525252]"
                  }`}
                >
                  <span className="w-5 text-center font-mono text-xs font-bold text-[#F5D66E]">{index + 1}</span>
                  <GripVertical size={17} className="shrink-0 cursor-grab text-[#737373] active:cursor-grabbing" aria-hidden="true" />
                  <div className="h-14 w-24 shrink-0 overflow-hidden rounded-lg bg-black">
                    {thumbUrl ? (
                      <video src={`${thumbUrl}#t=0.1`} preload="metadata" muted playsInline className="h-full w-full object-cover" />
                    ) : (
                      <div className="grid h-full w-full place-items-center text-[#666]"><Film size={20} /></div>
                    )}
                  </div>
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-semibold text-white" title={rec.title}>{rec.title}</p>
                    <p className="mt-1 text-xs text-[#888]">
                      {fmtDuration(rec.duration_seconds || 0)}
                      {rec.width && rec.height ? ` · ${rec.width}×${rec.height}` : ""}
                      {rec.fps ? ` · ${rec.fps} fps` : ""}
                    </p>
                  </div>
                  <div className="flex shrink-0 items-center gap-1">
                    <button
                      type="button"
                      onClick={() => onMove(rec.id, -1)}
                      disabled={index === 0}
                      aria-label={`Move ${rec.title} earlier`}
                      title="Move earlier"
                      className="rounded-lg p-1.5 text-[#A1A1AA] hover:bg-[#292929] hover:text-white disabled:opacity-25"
                    >
                      <ArrowUp size={15} />
                    </button>
                    <button
                      type="button"
                      onClick={() => onMove(rec.id, 1)}
                      disabled={index === recordings.length - 1}
                      aria-label={`Move ${rec.title} later`}
                      title="Move later"
                      className="rounded-lg p-1.5 text-[#A1A1AA] hover:bg-[#292929] hover:text-white disabled:opacity-25"
                    >
                      <ArrowDown size={15} />
                    </button>
                    <button
                      type="button"
                      onClick={() => onRemove(rec.id)}
                      aria-label={`Remove ${rec.title} from combined project`}
                      title="Remove from project"
                      className="rounded-lg p-1.5 text-[#A1A1AA] hover:bg-red-500/10 hover:text-red-300"
                    >
                      <X size={15} />
                    </button>
                  </div>
                </li>
              );
            })}
          </ol>
          {recordings.length < 2 && (
            <p className="mt-4 rounded-xl border border-amber-400/20 bg-amber-500/10 p-3 text-xs text-amber-200">
              Select at least one more recording from the Library to create a combined project.
            </p>
          )}
        </div>

        <footer className="flex flex-wrap items-center justify-between gap-3 border-t border-[#343434] px-5 py-4">
          <div className="text-xs text-[#A1A1AA]">
            <span className="font-semibold text-white">{recordings.length}</span> recordings · Total{" "}
            <span className="font-mono font-semibold text-[#F5D66E]">{fmtDuration(totalDuration)}</span>
          </div>
          <div className="flex gap-2">
            <Button variant="ghost" onClick={onClose} className="!px-4 !py-2 text-xs">Cancel</Button>
            <Button onClick={onSave} disabled={recordings.length < 2} className="!px-4 !py-2 text-xs">
              Save order
            </Button>
          </div>
        </footer>
      </section>
    </div>
  );
}
