import { useEffect, useRef, useState } from "react";
import { nextId } from "../../editor/edl";

const ASPECT_MAP = {
  "16:9": 16 / 9,
  "4:3": 4 / 3,
  "1:1": 1,
};

export default function PreviewOverlays({
  activeTool,
  showCropBox,
  srcWidth,
  srcHeight,
  edl,
  editedTime,
  selectedTextId,
  onSelectText,
  onUpdateTextDraft,
  onCommitText,
  selectedBlurId,
  onSelectBlur,
  onUpdateBlurDraft,
  onCommitBlur,
  onAddBlurRegion,
  onUpdateCropDraft,
  onCommitCrop,
}) {
  const overlayRef = useRef(null);
  const [drag, setDrag] = useState(null);

  const getNormPos = (clientX, clientY) => {
    const el = overlayRef.current;
    if (!el) return { nx: 0.5, ny: 0.5 };
    const rect = el.getBoundingClientRect();
    return {
      nx: Math.max(0, Math.min(1, (clientX - rect.left) / Math.max(1, rect.width))),
      ny: Math.max(0, Math.min(1, (clientY - rect.top) / Math.max(1, rect.height))),
    };
  };

  useEffect(() => {
    if (!drag) return;

    const onMove = (e) => {
      const { nx, ny } = getNormPos(e.clientX, e.clientY);

      if (drag.kind === "crop-move") {
        const dx = nx - drag.startX;
        const dy = ny - drag.startY;
        const nextX = Math.max(0, Math.min(1 - drag.orig.width, drag.orig.x + dx));
        const nextY = Math.max(0, Math.min(1 - drag.orig.height, drag.orig.y + dy));
        onUpdateCropDraft({
          ...edl.crop,
          enabled: true,
          x: Number(nextX.toFixed(4)),
          y: Number(nextY.toFixed(4)),
        });
      } else if (drag.kind === "crop-resize") {
        let newW = Math.max(0.08, Math.min(1 - drag.orig.x, nx - drag.orig.x));
        let newH = Math.max(0.08, Math.min(1 - drag.orig.y, ny - drag.orig.y));
        const targetRatio = ASPECT_MAP[edl.crop.aspect];
        if (targetRatio && srcWidth && srcHeight) {
          // Normalized width/height ratio relative to source aspect
          const srcRatio = srcWidth / srcHeight;
          const normRatio = targetRatio / srcRatio;
          newH = newW / normRatio;
          if (drag.orig.y + newH > 1) {
            newH = 1 - drag.orig.y;
            newW = newH * normRatio;
          }
          if (drag.orig.x + newW > 1) {
            newW = 1 - drag.orig.x;
            newH = newW / normRatio;
          }
        }
        onUpdateCropDraft({
          ...edl.crop,
          enabled: true,
          width: Number(Math.max(0.08, newW).toFixed(4)),
          height: Number(Math.max(0.08, newH).toFixed(4)),
        });
      } else if (drag.kind === "text-move") {
        onUpdateTextDraft(drag.id, {
          x: Number(Math.max(0.05, Math.min(0.95, nx)).toFixed(3)),
          y: Number(Math.max(0.06, Math.min(0.94, ny)).toFixed(3)),
        });
      } else if (drag.kind === "blur-move") {
        const dx = nx - drag.startX;
        const dy = ny - drag.startY;
        const nextX = Math.max(0, Math.min(1 - drag.orig.width, drag.orig.x + dx));
        const nextY = Math.max(0, Math.min(1 - drag.orig.height, drag.orig.y + dy));
        onUpdateBlurDraft(drag.id, {
          x: Number(nextX.toFixed(4)),
          y: Number(nextY.toFixed(4)),
        });
      } else if (drag.kind === "blur-resize") {
        const w = Math.max(0.04, Math.min(1 - drag.orig.x, nx - drag.orig.x));
        const h = Math.max(0.04, Math.min(1 - drag.orig.y, ny - drag.orig.y));
        onUpdateBlurDraft(drag.id, {
          width: Number(w.toFixed(4)),
          height: Number(h.toFixed(4)),
        });
      } else if (drag.kind === "blur-draw") {
        setDrag((prev) => (prev ? { ...prev, curX: nx, curY: ny } : null));
      }
    };

    const onUp = () => {
      if (drag.kind === "crop-move" || drag.kind === "crop-resize") {
        onCommitCrop();
      } else if (drag.kind === "text-move") {
        onCommitText();
      } else if (drag.kind === "blur-move" || drag.kind === "blur-resize") {
        onCommitBlur();
      } else if (drag.kind === "blur-draw") {
        const x = Math.min(drag.startX, drag.curX);
        const y = Math.min(drag.startY, drag.curY);
        const w = Math.abs(drag.curX - drag.startX);
        const h = Math.abs(drag.curY - drag.startY);
        if (w >= 0.03 && h >= 0.03) {
          onAddBlurRegion({
            id: nextId("blur"),
            mode: "blur",
            x: Number(x.toFixed(4)),
            y: Number(y.toFixed(4)),
            width: Number(w.toFixed(4)),
            height: Number(h.toFixed(4)),
            intensity: 14,
            startTime: 0,
            endTime: drag.defaultEndTime,
          });
        }
      }
      setDrag(null);
    };

    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
    window.addEventListener("pointercancel", onUp);
    return () => {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
      window.removeEventListener("pointercancel", onUp);
    };
  }, [
    drag,
    edl.crop,
    srcWidth,
    srcHeight,
    onUpdateCropDraft,
    onCommitCrop,
    onUpdateTextDraft,
    onCommitText,
    onUpdateBlurDraft,
    onCommitBlur,
    onAddBlurRegion,
  ]);

  const activeTexts = (edl.textOverlays || []).filter(
    (t) => editedTime >= t.startTime - 0.001 && editedTime <= t.endTime + 0.001
  );
  const activeBlurs = (edl.blurRegions || []).filter(
    (b) => editedTime >= b.startTime - 0.001 && editedTime <= b.endTime + 0.001
  );

  // Interactive crop box mode
  if (activeTool === "crop" && showCropBox) {
    const c = edl.crop;
    return (
      <div ref={overlayRef} className="absolute inset-0 z-20 select-none">
        {/* Outer dimmed backdrop */}
        <div
          style={{
            left: `${c.x * 100}%`,
            top: `${c.y * 100}%`,
            width: `${c.width * 100}%`,
            height: `${c.height * 100}%`,
            boxShadow: "0 0 0 9999px rgba(0, 0, 0, 0.55)",
          }}
          onPointerDown={(e) => {
            e.stopPropagation();
            const { nx, ny } = getNormPos(e.clientX, e.clientY);
            setDrag({ kind: "crop-move", startX: nx, startY: ny, orig: { ...c } });
          }}
          className="absolute cursor-move border-2 border-indigo-400"
        >
          <span className="pointer-events-none absolute left-1.5 top-1.5 rounded bg-indigo-600/90 px-1.5 py-0.5 font-mono text-[10px] font-bold text-white">
            {Math.round(c.width * (srcWidth || 1280))}×{Math.round(c.height * (srcHeight || 720))}
          </span>
          {/* Bottom-right resize handle */}
          <button
            type="button"
            aria-label="Resize crop area"
            onPointerDown={(e) => {
              e.stopPropagation();
              const { nx, ny } = getNormPos(e.clientX, e.clientY);
              setDrag({ kind: "crop-resize", startX: nx, startY: ny, orig: { ...c } });
            }}
            className="absolute -bottom-2 -right-2 h-4 w-4 cursor-nwse-resize rounded-full border-2 border-white bg-indigo-500 shadow"
          />
        </div>
      </div>
    );
  }

  // Interactive blur drawing & resizing mode
  if (activeTool === "blur") {
    const totalDuration = edl.segments.reduce((s, seg) => s + (seg.sourceEnd - seg.sourceStart), 0);
    return (
      <div
        ref={overlayRef}
        onPointerDown={(e) => {
          const { nx, ny } = getNormPos(e.clientX, e.clientY);
          setDrag({
            kind: "blur-draw",
            startX: nx,
            startY: ny,
            curX: nx,
            curY: ny,
            defaultEndTime: Number(Math.max(0.2, totalDuration).toFixed(2)),
          });
        }}
        className="absolute inset-0 z-20 cursor-crosshair select-none"
      >
        {activeBlurs.map((b, i) => {
          const selected = b.id === selectedBlurId;
          return (
            <div
              key={b.id}
              style={{
                left: `${b.x * 100}%`,
                top: `${b.y * 100}%`,
                width: `${b.width * 100}%`,
                height: `${b.height * 100}%`,
              }}
              onPointerDown={(e) => {
                e.stopPropagation();
                onSelectBlur(b.id);
                const { nx, ny } = getNormPos(e.clientX, e.clientY);
                setDrag({ kind: "blur-move", id: b.id, startX: nx, startY: ny, orig: { ...b } });
              }}
              className={`absolute cursor-move border-2 ${
                selected ? "border-indigo-400 bg-indigo-500/10" : "border-white/60 border-dashed"
              }`}
            >
              <span className="pointer-events-none absolute left-1 top-1 rounded bg-ink-950/85 px-1.5 py-0.5 text-[10px] font-bold text-white">
                {b.mode === "pixelate" ? "Pixel" : "Blur"} #{i + 1}
              </span>
              <button
                type="button"
                aria-label="Resize blur region"
                onPointerDown={(e) => {
                  e.stopPropagation();
                  onSelectBlur(b.id);
                  const { nx, ny } = getNormPos(e.clientX, e.clientY);
                  setDrag({ kind: "blur-resize", id: b.id, startX: nx, startY: ny, orig: { ...b } });
                }}
                className="absolute -bottom-1.5 -right-1.5 h-3.5 w-3.5 cursor-nwse-resize rounded-full border-2 border-white bg-indigo-500"
              />
            </div>
          );
        })}

        {drag?.kind === "blur-draw" && (
          <div
            style={{
              left: `${Math.min(drag.startX, drag.curX) * 100}%`,
              top: `${Math.min(drag.startY, drag.curY) * 100}%`,
              width: `${Math.abs(drag.curX - drag.startX) * 100}%`,
              height: `${Math.abs(drag.curY - drag.startY) * 100}%`,
            }}
            className="pointer-events-none absolute border-2 border-dashed border-indigo-400 bg-indigo-500/20"
          />
        )}
      </div>
    );
  }

  // Interactive text drag mode
  if (activeTool === "text" && activeTexts.length > 0) {
    return (
      <div ref={overlayRef} className="pointer-events-none absolute inset-0 z-20 select-none">
        {activeTexts.map((t) => {
          const selected = t.id === selectedTextId;
          return (
            <button
              key={t.id}
              type="button"
              style={{ left: `${t.x * 100}%`, top: `${t.y * 100}%` }}
              onPointerDown={(e) => {
                e.stopPropagation();
                onSelectText(t.id);
                setDrag({ kind: "text-move", id: t.id });
              }}
              className={`pointer-events-auto absolute -translate-x-1/2 -translate-y-1/2 cursor-move rounded-lg border px-2 py-1 text-[10px] font-bold backdrop-blur-xs ${
                selected
                  ? "border-indigo-400 bg-indigo-600/80 text-white shadow-lg"
                  : "border-white/40 bg-black/50 text-slate-200"
              }`}
            >
              Drag: {t.text.slice(0, 18) || "Text"}
            </button>
          );
        })}
      </div>
    );
  }

  return null;
}
