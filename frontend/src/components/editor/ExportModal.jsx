import { useEffect, useMemo, useRef, useState } from "react";
import toast from "react-hot-toast";
import { AlertCircle, CheckCircle2, CloudUpload, Download, Film, Loader2, X } from "lucide-react";
import { fmtBytes } from "../../constants";
import { formatTimestamp, getEditedDuration } from "../../editor/edl";
import {
  QUALITY_PRESETS,
  RESOLUTION_PRESETS,
  computeExportDimensions,
  exportEditedVideo,
} from "../../editor/exportEngine";
import { probeExportCapabilities } from "../../editor/mediaProbe";
import { saveRecordingToCloud } from "../../utils/saveRecording";
import { recordDownload } from "../../utils/recordingStats";
import { useAuth } from "../../AuthContext";
import { Button } from "../ui";

export default function ExportModal({
  open,
  onClose,
  sourceBlob,
  mediaSources,
  mediaInfo,
  edl,
  title,
  onSavedToLibrary,
}) {
  const { user } = useAuth();
  const [caps, setCaps] = useState(null);
  const [format, setFormat] = useState("webm");
  const [resolutionId, setResolutionId] = useState("original");
  const [qualityId, setQualityId] = useState("balanced");

  const [exporting, setExporting] = useState(false);
  const [progress, setProgress] = useState({ percent: 0, stage: "" });
  const [exportErr, setExportErr] = useState("");
  const [exported, setExported] = useState(null); // { blob, url, format, width, height, duration, fps, hasAudio }

  const [uploading, setUploading] = useState(false);
  const [uploadPct, setUploadPct] = useState(0);
  const [uploadDone, setUploadDone] = useState(false);
  const [uploadErr, setUploadErr] = useState("");

  const abortRef = useRef(null);

  const dims = useMemo(
    () => computeExportDimensions(mediaInfo?.width, mediaInfo?.height, edl?.crop, resolutionId),
    [mediaInfo?.width, mediaInfo?.height, edl?.crop, resolutionId]
  );

  useEffect(() => {
    if (!open) return;
    let active = true;
    probeExportCapabilities(dims.width, dims.height, mediaInfo?.fps || 30).then((res) => {
      if (!active) return;
      setCaps(res);
      if (format === "mp4" && !res.mp4.supported && res.webm.supported) setFormat("webm");
      if (format === "webm" && !res.webm.supported && res.mp4.supported) setFormat("mp4");
    });
    return () => { active = false; };
  }, [open, dims.width, dims.height, mediaInfo?.fps]);

  useEffect(() => {
    return () => {
      if (exported?.url) URL.revokeObjectURL(exported.url);
    };
  }, [exported]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e) => {
      if (e.key === "Escape" && !exporting && !uploading) onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, exporting, uploading, onClose]);

  if (!open) return null;

  const startExport = async () => {
    setExportErr("");
    setUploadErr("");
    setUploadDone(false);
    if (exported?.url) {
      URL.revokeObjectURL(exported.url);
      setExported(null);
    }

    const ctrl = new AbortController();
    abortRef.current = ctrl;
    setExporting(true);
    setProgress({ percent: 1, stage: "Initializing encoder..." });

    try {
      const res = await exportEditedVideo({
        sourceBlob,
        mediaSources,
        mediaInfo,
        edl,
        format,
        resolutionId,
        qualityId,
        onProgress: (p) => setProgress(p),
        signal: ctrl.signal,
      });
      const url = URL.createObjectURL(res.blob);
      setExported({ ...res, url });
      toast.success(`Exported ${res.format.toUpperCase()} (${fmtBytes(res.blob.size)})`);
    } catch (err) {
      if (err?.name === "AbortError") {
        toast("Export cancelled");
      } else {
        setExportErr(err?.message || "Export failed. Try WebM or a lower resolution.");
      }
    } finally {
      abortRef.current = null;
      setExporting(false);
    }
  };

  const cancelExport = () => {
    abortRef.current?.abort();
  };

  const downloadExport = () => {
    if (!exported) return;
    const safeName = (title || "recording").trim().replace(/[^\w\- ]+/g, "") || "recording";
    const a = document.createElement("a");
    a.href = exported.url;
    a.download = `${safeName}-edited.${exported.format}`;
    a.click();
    recordDownload(user?.id);
    toast.success("Download started");
  };

  const saveToSupabase = async () => {
    if (!exported) return;
    setUploading(true);
    setUploadErr("");
    setUploadPct(0);
    try {
      await saveRecordingToCloud({
        blob: exported.blob,
        title: `${(title || "Edited Recording").trim()} (Edited)`.slice(0, 100),
        quality: resolutionId === "original" ? undefined : resolutionId,
        duration: exported.duration,
        width: exported.width,
        height: exported.height,
        fps: exported.fps,
        format: exported.format,
        onProgress: setUploadPct,
      });
      setUploadDone(true);
      toast.success("Edited video saved to your library");
      onSavedToLibrary?.();
    } catch (err) {
      const msg = err?.message || err?.response?.data?.detail || "Upload failed. You can safely retry.";
      setUploadErr(msg);
      toast.error(msg);
    } finally {
      setUploading(false);
    }
  };

  const editedDuration = getEditedDuration(edl.segments);

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Export video"
      className="fixed inset-0 z-50 grid place-items-center bg-black/75 p-4 backdrop-blur-sm"
    >
      <div className="relative max-h-[92vh] w-full max-w-2xl overflow-y-auto rounded-2xl border border-[#343434] bg-[#171717] p-5 text-[#F5F5F5] shadow-2xl sm:p-6">
        <button
          type="button"
          onClick={() => !exporting && !uploading && onClose()}
          disabled={exporting || uploading}
          aria-label="Close export dialog"
          className="absolute right-4 top-4 rounded-lg p-1.5 text-slate-400 hover:bg-white/10 hover:text-white disabled:opacity-40"
        >
          <X size={18} />
        </button>

        <div className="flex items-center gap-2.5 pr-8">
          <span className="grid h-9 w-9 place-items-center rounded-xl bg-[#F5D66E]/15 text-[#F5D66E]">
            <Film size={18} />
          </span>
          <div>
            <h2 className="text-lg font-extrabold text-white">Export Edited Video</h2>
            <p className="text-xs text-slate-400">
              Processed locally in your browser · Duration {formatTimestamp(editedDuration)} · Output {dims.width}×{dims.height}
            </p>
          </div>
        </div>

        {!exported ? (
          <div className="mt-5 space-y-5">
            {/* Format Selection */}
            <div>
              <label className="mb-2 block text-xs font-bold uppercase tracking-wider text-slate-300">
                Container Format
              </label>
              <div className="grid grid-cols-2 gap-3">
                {[
                  { id: "webm", label: "WebM (VP9 / VP8 + Opus)", cap: caps?.webm },
                  { id: "mp4", label: "MP4 (H.264 + AAC)", cap: caps?.mp4 },
                ].map((opt) => {
                  const supported = opt.cap ? opt.cap.supported : true;
                  const active = format === opt.id;
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      disabled={!supported || exporting}
                      onClick={() => setFormat(opt.id)}
                      className={`rounded-2xl border p-3 text-left transition ${
                        active
                          ? "border-[#F5D66E] bg-[#F5D66E]/15 text-[#F5D66E]"
                          : "border-[#343434] bg-[#202020] text-[#A1A1AA] hover:bg-[#292929]"
                      } disabled:cursor-not-allowed disabled:opacity-40`}
                    >
                      <div className="flex items-center justify-between">
                        <span className="text-sm font-extrabold uppercase">{opt.id}</span>
                        {opt.cap && (
                          <span className="rounded-full bg-white/10 px-2 py-0.5 text-[10px] font-semibold">
                            {supported ? opt.cap.engine : "Unsupported"}
                          </span>
                        )}
                      </div>
                      <div className="mt-1 text-[11px] text-slate-400">{opt.label}</div>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Resolution Selection */}
            <div>
              <label className="mb-2 block text-xs font-bold uppercase tracking-wider text-slate-300">
                Resolution (no upscaling)
              </label>
              <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
                {RESOLUTION_PRESETS.map((res) => {
                  const active = resolutionId === res.id;
                  const out = computeExportDimensions(mediaInfo?.width, mediaInfo?.height, edl?.crop, res.id);
                  return (
                    <button
                      key={res.id}
                      type="button"
                      disabled={exporting}
                      onClick={() => setResolutionId(res.id)}
                      className={`rounded-xl border px-3 py-2.5 text-left transition ${
                        active
                          ? "border-[#F5D66E] bg-[#F5D66E]/15 text-[#F5D66E]"
                          : "border-[#343434] bg-[#202020] text-[#A1A1AA] hover:bg-[#292929]"
                      }`}
                    >
                      <div className="text-xs font-extrabold">{res.label}</div>
                      <div className="font-mono text-[10px] text-slate-400">{out.width}×{out.height}</div>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Quality Selection */}
            <div>
              <label className="mb-2 block text-xs font-bold uppercase tracking-wider text-slate-300">
                Quality & Compression
              </label>
              <div className="grid grid-cols-3 gap-2.5">
                {QUALITY_PRESETS.map((q) => {
                  const active = qualityId === q.id;
                  return (
                    <button
                      key={q.id}
                      type="button"
                      disabled={exporting}
                      onClick={() => setQualityId(q.id)}
                      className={`rounded-xl border px-3 py-2.5 text-left transition ${
                        active
                          ? "border-[#F5D66E] bg-[#F5D66E]/15 text-[#F5D66E]"
                          : "border-[#343434] bg-[#202020] text-[#A1A1AA] hover:bg-[#292929]"
                      }`}
                    >
                      <div className="text-xs font-extrabold">{q.label}</div>
                      <div className="text-[10px] text-slate-400">{q.tag}</div>
                    </button>
                  );
                })}
              </div>
            </div>

            {exportErr && (
              <div role="alert" className="flex items-start gap-2 rounded-xl border border-rose-400/30 bg-rose-500/10 p-3 text-xs text-rose-200">
                <AlertCircle size={16} className="mt-0.5 shrink-0" />
                <span>{exportErr}</span>
              </div>
            )}

            {exporting && (
              <div className="space-y-2 rounded-2xl border border-[#343434] bg-[#202020] p-4">
                <div className="flex items-center justify-between text-xs">
                  <span className="flex items-center gap-2 font-semibold text-[#F5D66E]">
                    <Loader2 size={14} className="animate-spin" />
                    {progress.stage || "Encoding..."}
                  </span>
                  <span className="font-mono font-bold text-white">{progress.percent}%</span>
                </div>
                <div className="h-2 overflow-hidden rounded-full bg-white/10">
                  <div
                    style={{ width: `${progress.percent}%` }}
                    className="h-full bg-[#F5D66E] transition-all duration-200"
                  />
                </div>
              </div>
            )}

            <div className="flex flex-wrap items-center justify-end gap-3 pt-1">
              {exporting ? (
                <Button type="button" variant="danger" onClick={cancelExport}>
                  Cancel Export
                </Button>
              ) : (
                <>
                  <Button type="button" variant="ghost" onClick={onClose}>
                    Back to Editor
                  </Button>
                  <Button type="button" onClick={startExport}>
                    <Film size={16} /> Start Export
                  </Button>
                </>
              )}
            </div>
          </div>
        ) : (
          <div className="mt-5 space-y-4">
            <video src={exported.url} controls className="aspect-video w-full rounded-2xl bg-black" />

            <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-emerald-400/25 bg-emerald-500/10 px-3.5 py-2.5 text-xs text-emerald-200">
              <span className="flex items-center gap-1.5 font-bold">
                <CheckCircle2 size={15} /> Export ready
              </span>
              <span className="font-mono">
                {exported.format.toUpperCase()} · {exported.width}×{exported.height} · {formatTimestamp(exported.duration)} · {fmtBytes(exported.blob.size)}
                {exported.hasAudio ? " · Audio preserved" : " · No audio"}
              </span>
            </div>

            {uploading && (
              <div className="space-y-1.5 rounded-xl border border-[#343434] bg-[#202020] p-3">
                <div className="flex justify-between text-xs text-slate-300">
                  <span>Uploading edited video...</span>
                  <span className="font-mono">{uploadPct}%</span>
                </div>
                <div className="h-2 overflow-hidden rounded-full bg-white/10">
                  <div style={{ width: `${uploadPct}%` }} className="h-full bg-[#F5D66E] transition-all" />
                </div>
              </div>
            )}

            {uploadErr && (
              <div role="alert" className="flex items-start gap-2 rounded-xl border border-rose-400/30 bg-rose-500/10 p-3 text-xs text-rose-200">
                <AlertCircle size={15} className="mt-0.5 shrink-0" />
                <span>{uploadErr}</span>
              </div>
            )}

            <div className="flex flex-wrap items-center gap-3">
              <Button type="button" onClick={downloadExport} disabled={uploading}>
                <Download size={16} /> Download Edited ({exported.format.toUpperCase()})
              </Button>
              <Button
                type="button"
                variant="ghost"
                onClick={saveToSupabase}
                loading={uploading}
                disabled={uploadDone}
              >
                <CloudUpload size={16} /> {uploadDone ? "Saved to Library" : uploadErr ? "Retry Upload" : "Save to Supabase / Library"}
              </Button>
              <Button
                type="button"
                variant="ghost"
                disabled={uploading}
                onClick={() => {
                  if (exported?.url) URL.revokeObjectURL(exported.url);
                  setExported(null);
                  setUploadDone(false);
                  setUploadErr("");
                }}
              >
                Export Another
              </Button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
