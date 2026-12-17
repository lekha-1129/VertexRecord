import { useEffect, useState } from "react";
import { Sparkles, X } from "lucide-react";
import { DEFAULT_TRANSITION_DIRECTION, DEFAULT_TRANSITION_DURATION } from "../../editor/transitionCatalog";
import TransitionPickerGrid from "./TransitionPickerGrid";

export default function TransitionModal({
  open,
  seamIndex,
  initialTransition,
  onClose,
  onApply,
}) {
  const [type, setType] = useState(initialTransition?.type || "none");
  const [duration, setDuration] = useState(initialTransition?.duration || DEFAULT_TRANSITION_DURATION);
  const [direction, setDirection] = useState(initialTransition?.direction || DEFAULT_TRANSITION_DIRECTION);

  useEffect(() => {
    if (!open) return;
    setType(initialTransition?.type || "none");
    setDuration(initialTransition?.duration || DEFAULT_TRANSITION_DURATION);
    setDirection(initialTransition?.direction || DEFAULT_TRANSITION_DIRECTION);
  }, [open, initialTransition]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onClose]);

  if (!open) return null;

  return (
    <div
      onClick={onClose}
      className="fixed inset-0 z-50 grid place-items-center bg-black/75 p-4 backdrop-blur-sm"
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="seam-transition-modal-title"
        onClick={(e) => e.stopPropagation()}
        className="flex max-h-[90vh] w-full max-w-lg flex-col overflow-hidden rounded-2xl border border-[#262626] bg-[#141414] text-white shadow-2xl shadow-black/80"
      >
        <div className="flex items-center justify-between border-b border-[#262626] px-5 py-3.5">
          <div className="flex items-center gap-2">
            <Sparkles size={16} className="text-[#FACC15]" />
            <div>
              <h2 id="seam-transition-modal-title" className="text-sm font-extrabold text-white">
                Cut Transition
              </h2>
              <p className="text-[11px] text-[#9ca3af]">
                Between Clip {seamIndex + 1} & Clip {seamIndex + 2}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close transition dialog"
            className="rounded-lg p-1.5 text-[#9ca3af] transition hover:bg-[#262626] hover:text-white"
          >
            <X size={18} />
          </button>
        </div>

        <div className="min-h-0 flex-1 overflow-y-auto p-4 [scrollbar-width:thin] [scrollbar-color:#262626_transparent]">
          <TransitionPickerGrid
            value={type}
            duration={duration}
            direction={direction}
            onChangeType={setType}
            onChangeDuration={setDuration}
            onChangeDirection={setDirection}
          />
        </div>

        <div className="flex items-center justify-between gap-2 border-t border-[#262626] bg-[#101010] px-5 py-3">
          <button
            type="button"
            onClick={() => {
              onApply(seamIndex, { type: "none", duration, direction });
              onClose();
            }}
            className="rounded-xl border border-[#262626] bg-[#1C1C1C] px-3 py-2 text-xs font-semibold text-[#d1d5db] transition hover:border-rose-400/50 hover:text-rose-200"
          >
            Remove (Hard Cut)
          </button>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              className="rounded-xl border border-[#262626] bg-[#1C1C1C] px-3.5 py-2 text-xs font-semibold text-[#d1d5db] transition hover:text-white"
            >
              Cancel
            </button>
            <button
              type="button"
              onClick={() => {
                onApply(seamIndex, { type, duration, direction });
                onClose();
              }}
              className="rounded-xl bg-[#FACC15] px-4 py-2 text-xs font-bold text-[#080808] transition hover:bg-[#fde047]"
            >
              Apply Transition
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
