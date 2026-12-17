import { useEffect, useRef, useState } from "react";
import { nextId } from "../../editor/edl";

const ASPECT_MAP = {
  "16:9": 16 / 9,
  "4:3": 4 / 3,
  "1:1": 1,
  "9:16": 9 / 16,
  "4:5": 4 / 5,
  "21:9": 21 / 9,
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
        let nextX = Math.max(0.05, Math.min(0.95, nx - (drag.offsetX || 0)));
        let nextY = Math.max(0.06, Math.min(0.94, ny - (drag.offsetY || 0)));
        let snapX = null;
        let snapY = null;
        if (!e.altKey) {
          for (const gx of [0.08, 0.5, 0.92]) {
            if (Math.abs(nextX - gx) <= 0.02) {
              nextX = gx;
              snapX = gx;
              break;
            }
          }
          for (const gy of [0.08, 0.5, 0.92]) {
            if (Math.abs(nextY - gy) <= 0.02) {
              nextY = gy;
              snapY = gy;
              break;
            }
          }
        }
        setDrag((prev) => (prev ? { ...prev, snapX, snapY } : null));
        onUpdateTextDraft(drag.id, {
          x: Number(nextX.toFixed(3)),
          y: Number(nextY.toFixed(3)),
        });
      } else if (drag.kind === "text-scale") {
        const dist = Math.hypot(nx - drag.centerX, ny - drag.centerY);
        const ratio = dist / Math.max(0.03, drag.initialDist);
        const nextSize = Math.max(12, Math.min(140, Math.round(drag.initialFontSize * ratio)));
        onUpdateTextDraft(drag.id, { fontSize: nextSize });
      } else if (drag.kind === "text-width") {
        const halfW = Math.max(0.08, Math.min(0.475, Math.abs(nx - drag.centerX)));
        const nextBoxW = Number(Math.max(0.16, Math.min(0.95, halfW * 2)).toFixed(3));
        onUpdateTextDraft(drag.id, { boxWidth: nextBoxW });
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
      } else if (drag.kind === "text-move" || drag.kind === "text-scale" || drag.kind === "text-width") {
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
          className="absolute cursor-move border-2 border-[#F5D66E]"
        >
          <span className="pointer-events-none absolute left-1.5 top-1.5 rounded bg-[#F5D66E]/90 px-1.5 py-0.5 font-mono text-[10px] font-bold text-[#080808]">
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
            className="absolute -bottom-2 -right-2 h-4 w-4 cursor-nwse-resize rounded-full border-2 border-white bg-[#F5D66E] shadow"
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
                selected ? "border-[#F5D66E] bg-[#F5D66E]/10" : "border-white/60 border-dashed"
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
                className="absolute -bottom-1.5 -right-1.5 h-3.5 w-3.5 cursor-nwse-resize rounded-full border-2 border-white bg-[#F5D66E]"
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
            className="pointer-events-none absolute border-2 border-dashed border-[#F5D66E] bg-[#F5D66E]/20"
          />
        )}
      </div>
    );
  }

  // Interactive text drag & Canva-style resize mode
  const hasSelectedActiveText = activeTexts.some((t) => t.id === selectedTextId);
  if ((activeTool === "text" || hasSelectedActiveText) && activeTexts.length > 0) {
    return (
      <div ref={overlayRef} className="pointer-events-none absolute inset-0 z-20 select-none">
        {drag?.kind === "text-move" && drag.snapX != null && (
          <div
            style={{ left: `${drag.snapX * 100}%` }}
            className="pointer-events-none absolute inset-y-0 w-px bg-[#FACC15]/80"
          />
        )}
        {drag?.kind === "text-move" && drag.snapY != null && (
          <div
            style={{ top: `${drag.snapY * 100}%` }}
            className="pointer-events-none absolute inset-x-0 h-px bg-[#FACC15]/80"
          />
        )}
        {activeTexts.map((t) => {
          const selected = t.id === selectedTextId;
          const fontSize = Number(t.fontSize) || 32;
          const approxWidthPct = t.boxWidth
            ? t.boxWidth * 100
            : Math.min(88, Math.max(18, ((t.text || "Text").length * fontSize * 0.55) / 12.8));
          const approxHeightPct = Math.min(55, Math.max(9, (fontSize * 1.9) / 7.2));

          return (
            <div
              key={t.id}
              style={{
                left: `${t.x * 100}%`,
                top: `${t.y * 100}%`,
                width: `${approxWidthPct}%`,
                minHeight: `${approxHeightPct}%`,
              }}
              onPointerDown={(e) => {
                e.stopPropagation();
                onSelectText(t.id);
                const { nx, ny } = getNormPos(e.clientX, e.clientY);
                setDrag({
                  kind: "text-move",
                  id: t.id,
                  offsetX: nx - t.x,
                  offsetY: ny - t.y,
                  snapX: null,
                  snapY: null,
                });
              }}
              className={`pointer-events-auto absolute -translate-x-1/2 -translate-y-1/2 cursor-move rounded border transition-colors ${
                selected
                  ? "border-[#FACC15] bg-[#FACC15]/10 shadow-[0_0_0_1px_rgba(250,204,21,0.35)]"
                  : "border-white/35 bg-black/20 hover:border-[#FACC15]/70"
              }`}
              title="Drag to move · Corner handles scale font · Side handles adjust width"
            >
              {selected && (
                <>
                  {/* 4 Corner scale handles */}
                  {[
                    { id: "nw", cls: "-left-1.5 -top-1.5 cursor-nwse-resize" },
                    { id: "ne", cls: "-right-1.5 -top-1.5 cursor-nesw-resize" },
                    { id: "sw", cls: "-bottom-1.5 -left-1.5 cursor-nesw-resize" },
                    { id: "se", cls: "-bottom-1.5 -right-1.5 cursor-nwse-resize" },
                  ].map((corner) => (
                    <button
                      key={corner.id}
                      type="button"
                      aria-label={`Scale text (${corner.id})`}
                      onPointerDown={(e) => {
                        e.stopPropagation();
                        const { nx, ny } = getNormPos(e.clientX, e.clientY);
                        setDrag({
                          kind: "text-scale",
                          id: t.id,
                          centerX: t.x,
                          centerY: t.y,
                          initialDist: Math.max(0.03, Math.hypot(nx - t.x, ny - t.y)),
                          initialFontSize: fontSize,
                        });
                      }}
                      className={`absolute h-3 w-3 rounded-full border border-[#141414] bg-[#FACC15] shadow ${corner.cls}`}
                    />
                  ))}

                  {/* Left & Right width handles */}
                  {[
                    { id: "w", cls: "-left-1 top-1/2 -translate-y-1/2" },
                    { id: "e", cls: "-right-1 top-1/2 -translate-y-1/2" },
                  ].map((side) => (
                    <button
                      key={side.id}
                      type="button"
                      aria-label={`Resize text width (${side.id})`}
                      onPointerDown={(e) => {
                        e.stopPropagation();
                        setDrag({
                          kind: "text-width",
                          id: t.id,
                          centerX: t.x,
                        });
                      }}
                      className={`absolute h-5 w-2 cursor-ew-resize rounded-full border border-[#141414] bg-[#FACC15] shadow ${side.cls}`}
                    />
                  ))}
                </>
              )}
            </div>
          );
        })}
      </div>
    );
  }

  return null;
}
