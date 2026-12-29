import { useEffect, useRef, useState } from "react";
import {
  AlertTriangle,
  CheckCircle2,
  Download,
  Film,
  FolderOpen,
  Image as ImageIcon,
  Loader2,
  RefreshCw,
  Save,
  SlidersHorizontal,
  Sparkles,
  Square,
  Upload,
  XCircle,
} from "lucide-react";
import toast from "react-hot-toast";
import { api, errMsg } from "../api";
import { useSubscription } from "../SubscriptionContext";

const PRESETS = [
  { id: "balanced", label: "Balanced", desc: "Good visual quality & smaller file" },
  { id: "high_quality", label: "High Quality", desc: "Preserve maximum detail" },
  { id: "max_compression", label: "Maximum Compression", desc: "Prioritize file-size reduction" },
  { id: "custom", label: "Custom", desc: "Configure advanced settings" },
];

const ACTIVE_STATUSES = new Set(["queued", "uploading", "processing", "enhancing", "upscaling", "compressing"]);

function formatBytes(bytes) {
  if (!bytes) return "0 B";
  const units = ["B", "KB", "MB", "GB"];
  let idx = 0;
  let val = bytes;
  while (val >= 1024 && idx < units.length - 1) {
    val /= 1024;
    idx += 1;
  }
  return `${val.toFixed(idx === 0 ? 0 : 2)} ${units[idx]}`;
}

function ImageCompareSlider({ beforeUrl, afterUrl }) {
  const [pos, setPos] = useState(50);
  return (
    <div className="relative w-full overflow-hidden rounded-2xl border border-white/10 bg-black/40 select-none">
      <div className="relative aspect-video w-full">
        <img src={afterUrl} alt="Enhanced" className="absolute inset-0 h-full w-full object-contain" />
        <div
          className="absolute inset-0 overflow-hidden"
          style={{ clipPath: `inset(0 ${100 - pos}% 0 0)` }}
        >
          <img src={beforeUrl} alt="Original" className="h-full w-full object-contain" />
        </div>
        <div
          className="pointer-events-none absolute inset-y-0 w-0.5 bg-[#FACC15] shadow-[0_0_12px_rgba(250,204,21,0.9)]"
          style={{ left: `${pos}%` }}
        />
        <span className="absolute left-3 top-3 rounded-lg bg-black/75 px-2.5 py-1 text-xs font-semibold text-slate-200">
          Original
        </span>
        <span className="absolute right-3 top-3 rounded-lg bg-[#FACC15] px-2.5 py-1 text-xs font-semibold text-[#141414]">
          Enhanced
        </span>
      </div>
      <div className="flex items-center gap-3 border-t border-white/10 bg-ink-900/80 px-4 py-2.5">
        <span className="text-xs text-slate-400">Before</span>
        <input
          type="range"
          min={0}
          max={100}
          value={pos}
          onChange={(e) => setPos(Number(e.target.value))}
          aria-label="Before and after comparison slider"
          className="w-full accent-[#FACC15]"
        />
        <span className="text-xs text-slate-400">After</span>
      </div>
    </div>
  );
}

function VideoComparePreview({ beforeUrl, afterUrl }) {
  return (
    <div className="grid gap-3 sm:grid-cols-2">
      <div className="overflow-hidden rounded-2xl border border-white/10 bg-black/40">
        <div className="border-b border-white/10 px-3 py-1.5 text-xs font-semibold text-slate-300">Original</div>
        <video src={beforeUrl} controls className="aspect-video w-full bg-black object-contain" />
      </div>
      <div className="overflow-hidden rounded-2xl border border-[#FACC15]/30 bg-black/40">
        <div className="border-b border-[#FACC15]/20 bg-[#FACC15]/10 px-3 py-1.5 text-xs font-semibold text-[#FACC15]">
          Enhanced
        </div>
        <video src={afterUrl} controls className="aspect-video w-full bg-black object-contain" />
      </div>
    </div>
  );
}

export default function UpscalerPage() {
  const { isPremium, openUpgradeModal } = useSubscription();
  const [mediaType, setMediaType] = useState("image");
  const [sourceMode, setSourceMode] = useState("upload");
  const [file, setFile] = useState(null);
  const [localInfo, setLocalInfo] = useState(null);
  const [libraryItems, setLibraryItems] = useState([]);
  const [selectedRecordingId, setSelectedRecordingId] = useState("");
  const [capabilities, setCapabilities] = useState(null);

  const [preset, setPreset] = useState("balanced");
  const [scaleMode, setScaleMode] = useState("2x");
  const [customWidth, setCustomWidth] = useState("");
  const [customHeight, setCustomHeight] = useState("");
  const [preserveAspect, setPreserveAspect] = useState(true);
  const [targetResolution, setTargetResolution] = useState("1080p");

  const [outputFormat, setOutputFormat] = useState("webp");
  const [videoCodec, setVideoCodec] = useState("h265");
  const [enhancementStrength, setEnhancementStrength] = useState(0.5);
  const [noiseReduction, setNoiseReduction] = useState(0.25);
  const [sharpening, setSharpening] = useState(0.35);
  const [faceEnhancement, setFaceEnhancement] = useState(false);
  const [compressionQuality, setCompressionQuality] = useState(82);
  const [crf, setCrf] = useState(24);
  const [targetSizeMb, setTargetSizeMb] = useState("");

  const [submitting, setSubmitting] = useState(false);
  const [activeJob, setActiveJob] = useState(null);
  const [recentJobs, setRecentJobs] = useState([]);
  const [savingToLib, setSavingToLib] = useState(false);
  const [previewUrls, setPreviewUrls] = useState({ before: null, after: null, loading: false });
  const fileInputRef = useRef(null);

  useEffect(() => {
    api.get("/upscaler/capabilities").then((r) => setCapabilities(r.data)).catch(() => {});
    api.get("/upscaler/jobs").then((r) => {
      const jobs = r.data?.jobs || [];
      setRecentJobs(jobs);
      if (jobs.length > 0) setActiveJob(jobs[0]);
    }).catch(() => {});
  }, []);

  useEffect(() => {
    if (sourceMode === "library" && libraryItems.length === 0) {
      api.get("/recordings").then((r) => {
        setLibraryItems(r.data?.recordings || r.data || []);
      }).catch(() => {});
    }
  }, [sourceMode, libraryItems.length]);

  useEffect(() => {
    setOutputFormat(mediaType === "image" ? "webp" : "mp4");
    setFile(null);
    setLocalInfo(null);
  }, [mediaType]);

  // Inspect selected local file dimensions in browser
  useEffect(() => {
    if (!file) {
      setLocalInfo(null);
      return;
    }
    const objUrl = URL.createObjectURL(file);
    if (file.type.startsWith("image/")) {
      const img = new window.Image();
      img.onload = () => setLocalInfo({ width: img.naturalWidth, height: img.naturalHeight });
      img.src = objUrl;
    } else if (file.type.startsWith("video/")) {
      const vid = document.createElement("video");
      vid.onloadedmetadata = () =>
        setLocalInfo({ width: vid.videoWidth, height: vid.videoHeight, duration: vid.duration });
      vid.src = objUrl;
    }
    return () => URL.revokeObjectURL(objUrl);
  }, [file]);

  // Poll active job while running
  useEffect(() => {
    if (!activeJob || !ACTIVE_STATUSES.has(activeJob.status)) return;
    const timer = setInterval(async () => {
      try {
        const res = await api.get(`/upscaler/jobs/${activeJob.id}`);
        setActiveJob(res.data);
        setRecentJobs((prev) => prev.map((j) => (j.id === res.data.id ? res.data : j)));
        if (res.data.status === "completed") toast.success("Upscaling completed!");
        if (res.data.status === "failed") toast.error(res.data.error_message || "Upscaling failed");
      } catch {
        // ignore transient poll error
      }
    }, 1500);
    return () => clearInterval(timer);
  }, [activeJob]);

  // Fetch authenticated before/after blobs for completed jobs
  useEffect(() => {
    let cancelled = false;
    let beforeObj = null;
    let afterObj = null;

    if (!activeJob || activeJob.status !== "completed") {
      setPreviewUrls({ before: null, after: null, loading: false });
      return;
    }

    setPreviewUrls({ before: null, after: null, loading: true });
    Promise.all([
      api.get(`/upscaler/jobs/${activeJob.id}/source`, { responseType: "blob" }),
      api.get(`/upscaler/jobs/${activeJob.id}/output`, { responseType: "blob" }),
    ])
      .then(([srcRes, outRes]) => {
        if (cancelled) return;
        beforeObj = URL.createObjectURL(srcRes.data);
        afterObj = URL.createObjectURL(outRes.data);
        setPreviewUrls({ before: beforeObj, after: afterObj, loading: false });
      })
      .catch(() => {
        if (!cancelled) setPreviewUrls({ before: null, after: null, loading: false });
      });

    return () => {
      cancelled = true;
      if (beforeObj) URL.revokeObjectURL(beforeObj);
      if (afterObj) URL.revokeObjectURL(afterObj);
    };
  }, [activeJob?.id, activeJob?.status]);

  const handleStart = async () => {
    if (sourceMode === "upload" && !file) {
      toast.error("Please select a file to upscale.");
      return;
    }
    if (sourceMode === "library" && !selectedRecordingId) {
      toast.error("Please select a recording from your Media Library.");
      return;
    }

    setSubmitting(true);
    try {
      const fd = new FormData();
      fd.append("media_type", mediaType);
      fd.append("preset", preset);
      fd.append("scale_mode", scaleMode);
      if (customWidth) fd.append("custom_width", customWidth);
      if (customHeight) fd.append("custom_height", customHeight);
      fd.append("preserve_aspect", String(preserveAspect));
      fd.append("target_resolution", targetResolution);
      fd.append("face_enhancement", String(faceEnhancement));
      if (targetSizeMb) fd.append("target_size_mb", targetSizeMb);

      if (preset === "custom") {
        fd.append("output_format", outputFormat);
        fd.append("video_codec", videoCodec);
        fd.append("enhancement_strength", String(enhancementStrength));
        fd.append("noise_reduction", String(noiseReduction));
        fd.append("sharpening", String(sharpening));
        fd.append("compression_quality", String(compressionQuality));
        fd.append("crf", String(crf));
      }

      if (sourceMode === "upload") {
        fd.append("file", file);
      } else {
        fd.append("source_recording_id", selectedRecordingId);
      }

      const res = await api.post("/upscaler/jobs", fd, {
        headers: { "Idempotency-Key": `${Date.now()}-${Math.random().toString(36).slice(2, 8)}` },
      });
      setActiveJob(res.data);
      setRecentJobs((prev) => [res.data, ...prev]);
      toast.success("Upscaling job started.");
    } catch (err) {
      toast.error(errMsg(err));
    } finally {
      setSubmitting(false);
    }
  };

  const handleCancel = async () => {
    if (!activeJob) return;
    try {
      const res = await api.post(`/upscaler/jobs/${activeJob.id}/cancel`);
      setActiveJob(res.data);
      setRecentJobs((prev) => prev.map((j) => (j.id === res.data.id ? res.data : j)));
      toast.success("Job cancelled.");
    } catch (err) {
      toast.error(errMsg(err));
    }
  };

  const handleSaveToLibrary = async () => {
    if (!activeJob) return;
    setSavingToLib(true);
    try {
      const res = await api.post(`/upscaler/jobs/${activeJob.id}/save-to-library`);
      toast.success(res.data.already_saved ? "Already saved to Media Library." : "Saved to Media Library!");
      setActiveJob((prev) => (prev ? { ...prev, saved_recording_id: res.data.recording_id } : prev));
    } catch (err) {
      toast.error(errMsg(err));
    } finally {
      setSavingToLib(false);
    }
  };

  const handleDownload = async () => {
    if (!activeJob) return;
    try {
      const res = await api.get(`/upscaler/jobs/${activeJob.id}/output`, { responseType: "blob" });
      const url = URL.createObjectURL(res.data);
      const a = document.createElement("a");
      a.href = url;
      a.download = activeJob.output_filename || `upscaled.${activeJob.output_format || "webp"}`;
      a.click();
      URL.revokeObjectURL(url);
    } catch (err) {
      toast.error(errMsg(err));
    }
  };

  return (
    <div className="mx-auto max-w-6xl space-y-6 px-5 py-8">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <div className="inline-flex items-center gap-2 rounded-full border border-[#FACC15]/30 bg-[#FACC15]/10 px-3 py-1 text-xs font-semibold text-[#FACC15]">
            <Sparkles size={14} />
            AI Upscaler & Smart Compression
          </div>
          <h1 className="mt-2 text-2xl font-bold text-white">AI Image & Video Upscaler</h1>
          <p className="text-sm text-slate-400">
            Enhance resolution, reduce noise, and optimize file size without overwriting your original media.
          </p>
        </div>

        {capabilities && (
          <div className="flex flex-wrap gap-2 text-xs text-slate-400">
            <span className="rounded-lg border border-white/10 bg-white/5 px-2.5 py-1">
              FFmpeg: {capabilities.ffmpeg_available ? "Ready" : "Missing"}
            </span>
            <span className="rounded-lg border border-white/10 bg-white/5 px-2.5 py-1">
              GPU: {capabilities.gpu_enabled ? "Enabled" : "CPU Fallback"}
            </span>
            <span className="rounded-lg border border-white/10 bg-white/5 px-2.5 py-1">
              AVIF: {capabilities.avif_supported ? "Supported" : "WebP Fallback"}
            </span>
          </div>
        )}
      </div>

      <div className="grid gap-6 lg:grid-cols-[420px_1fr]">
        {/* Left: Configuration Panel */}
        <div className="space-y-5 rounded-2xl border border-white/10 bg-ink-900/70 p-5">
          {/* Mode */}
          <div>
            <label
              className="mb-2 block text-xs font-semibold uppercase tracking-wider"
              style={{ color: "var(--secondary-text)" }}
            >
              Media Mode
            </label>
            <div className="grid grid-cols-2 gap-2">
              {[
                { id: "image", label: "Image", icon: ImageIcon },
                { id: "video", label: "Video", icon: Film },
              ].map(({ id, label, icon: Icon }) => {
                const selected = mediaType === id;
                return (
                  <button
                    key={id}
                    type="button"
                    aria-pressed={selected}
                    onClick={() => setMediaType(id)}
                    style={{
                      backgroundColor: selected ? "var(--accent-color)" : "var(--surface-background)",
                      borderColor: selected ? "var(--accent-color)" : "var(--border-color)",
                      color: selected ? "var(--accent-foreground)" : "var(--primary-text)",
                    }}
                    className="flex items-center justify-center gap-2 rounded-xl border px-3 py-2.5 text-sm font-semibold transition hover:brightness-105"
                  >
                    <Icon size={16} />
                    {label}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Source */}
          <div>
            <label
              className="mb-2 block text-xs font-semibold uppercase tracking-wider"
              style={{ color: "var(--secondary-text)" }}
            >
              Source
            </label>
            <div className="mb-3 grid grid-cols-2 gap-2">
              {[
                { id: "upload", label: "Upload File", icon: Upload },
                { id: "library", label: "Media Library", icon: FolderOpen },
              ].map(({ id, label, icon: Icon }) => {
                const selected = sourceMode === id;
                return (
                  <button
                    key={id}
                    type="button"
                    aria-pressed={selected}
                    onClick={() => setSourceMode(id)}
                    style={{
                      backgroundColor: selected ? "var(--accent-muted)" : "var(--surface-background)",
                      borderColor: selected ? "var(--accent-color)" : "var(--border-color)",
                      color: selected ? "var(--accent-text)" : "var(--primary-text)",
                    }}
                    className="flex items-center justify-center gap-2 rounded-xl border px-3 py-2 text-xs font-semibold transition hover:brightness-105"
                  >
                    <Icon size={14} /> {label}
                  </button>
                );
              })}
            </div>

            {sourceMode === "upload" ? (
              <div
                onClick={() => fileInputRef.current?.click()}
                style={{
                  backgroundColor: "var(--input-background)",
                  borderColor: "var(--border-color)",
                  color: "var(--primary-text)",
                }}
                className="cursor-pointer rounded-xl border border-dashed p-4 text-center transition hover:border-[#FACC15]"
              >
                <input
                  ref={fileInputRef}
                  type="file"
                  accept={mediaType === "image" ? "image/*" : "video/*"}
                  className="hidden"
                  onChange={(e) => setFile(e.target.files?.[0] || null)}
                />
                <p className="text-sm font-medium" style={{ color: "var(--primary-text)" }}>
                  {file ? file.name : `Click to choose a ${mediaType} file`}
                </p>
                {file && (
                  <p className="mt-1 text-xs" style={{ color: "var(--muted-text)" }}>
                    {formatBytes(file.size)}
                    {localInfo?.width ? ` · ${localInfo.width}×${localInfo.height}` : ""}
                    {localInfo?.duration ? ` · ${localInfo.duration.toFixed(1)}s` : ""}
                  </p>
                )}
              </div>
            ) : (
              <select
                value={selectedRecordingId}
                onChange={(e) => setSelectedRecordingId(e.target.value)}
                style={{
                  backgroundColor: "var(--input-background)",
                  borderColor: "var(--border-color)",
                  color: "var(--input-text)",
                }}
                className="w-full rounded-xl border px-3 py-2.5 text-sm outline-none"
              >
                <option value="">Select from Media Library...</option>
                {libraryItems.map((rec) => (
                  <option key={rec.id} value={rec.id}>
                    {rec.title || rec.filename} ({rec.selected_width}×{rec.selected_height})
                  </option>
                ))}
              </select>
            )}
          </div>

          {/* Resolution */}
          <div>
            <label
              className="mb-2 block text-xs font-semibold uppercase tracking-wider"
              style={{ color: "var(--secondary-text)" }}
            >
              Output Resolution
            </label>
            {mediaType === "image" ? (
              <div className="space-y-2">
                <div className="grid grid-cols-3 gap-2">
                  {["2x", "4x", "custom"].map((m) => {
                    const selected = scaleMode === m;
                    const locked = m === "4x" && !isPremium;
                    return (
                      <button
                        key={m}
                        type="button"
                        aria-pressed={selected}
                        onClick={() => (locked ? openUpgradeModal("4K AI Image Upscaling") : setScaleMode(m))}
                        style={{
                          backgroundColor: selected ? "var(--accent-muted)" : "var(--surface-background)",
                          borderColor: selected ? "var(--accent-color)" : "var(--border-color)",
                          color: selected ? "var(--accent-text)" : "var(--primary-text)",
                        }}
                        className="rounded-xl border px-3 py-2 text-xs font-semibold transition hover:brightness-105"
                      >
                        {m === "custom" ? "Custom" : `${m.toUpperCase()} Upscale`}
                        {locked ? " · PRO" : ""}
                      </button>
                    );
                  })}
                </div>
                {scaleMode === "custom" && (
                  <div className="grid grid-cols-2 gap-2 pt-1">
                    <input
                      type="number"
                      placeholder="Width (px)"
                      value={customWidth}
                      onChange={(e) => setCustomWidth(e.target.value)}
                      style={{
                        backgroundColor: "var(--input-background)",
                        borderColor: "var(--border-color)",
                        color: "var(--input-text)",
                      }}
                      className="rounded-xl border px-3 py-2 text-xs outline-none"
                    />
                    <input
                      type="number"
                      placeholder="Height (px)"
                      value={customHeight}
                      onChange={(e) => setCustomHeight(e.target.value)}
                      style={{
                        backgroundColor: "var(--input-background)",
                        borderColor: "var(--border-color)",
                        color: "var(--input-text)",
                      }}
                      className="rounded-xl border px-3 py-2 text-xs outline-none"
                    />
                  </div>
                )}
              </div>
            ) : (
              <div className="grid grid-cols-4 gap-2">
                {["720p", "1080p", "1440p", "4k"].map((res) => {
                  const selected = targetResolution === res;
                  const locked = res === "4k" && !isPremium;
                  return (
                    <button
                      key={res}
                      type="button"
                      aria-pressed={selected}
                      onClick={() => (locked ? openUpgradeModal("4K AI Video Upscaling") : setTargetResolution(res))}
                      style={{
                        backgroundColor: selected ? "var(--accent-muted)" : "var(--surface-background)",
                        borderColor: selected ? "var(--accent-color)" : "var(--border-color)",
                        color: selected ? "var(--accent-text)" : "var(--primary-text)",
                      }}
                      className="rounded-xl border px-2 py-2 text-xs font-semibold uppercase transition hover:brightness-105"
                    >
                      {res}{locked ? " · PRO" : ""}
                    </button>
                  );
                })}
              </div>
            )}
          </div>

          {/* Quality Presets */}
          <div>
            <label
              className="mb-2 block text-xs font-semibold uppercase tracking-wider"
              style={{ color: "var(--secondary-text)" }}
            >
              Quality & Compression Preset
            </label>
            <div className="grid grid-cols-2 gap-2">
              {PRESETS.map((p) => {
                const selected = preset === p.id;
                return (
                  <button
                    key={p.id}
                    type="button"
                    aria-pressed={selected}
                    onClick={() => setPreset(p.id)}
                    style={{
                      backgroundColor: selected ? "var(--accent-muted)" : "var(--surface-background)",
                      borderColor: selected ? "var(--accent-color)" : "var(--border-color)",
                      color: "var(--primary-text)",
                    }}
                    className="rounded-xl border p-2.5 text-left transition hover:brightness-105"
                  >
                    <div
                      className="text-xs font-bold"
                      style={{ color: selected ? "var(--accent-text)" : "var(--primary-text)" }}
                    >
                      {p.label}
                    </div>
                    <div className="mt-0.5 text-[11px]" style={{ color: "var(--muted-text)" }}>
                      {p.desc}
                    </div>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Face Enhancement */}
          <label
            style={{
              backgroundColor: "var(--surface-background)",
              borderColor: "var(--border-color)",
            }}
            className="flex items-start gap-2.5 rounded-xl border p-3 text-xs cursor-pointer"
          >
            <input
              type="checkbox"
              checked={faceEnhancement}
              onChange={(e) => setFaceEnhancement(e.target.checked)}
              className="mt-0.5 accent-[#FACC15]"
            />
            <div>
              <span className="font-semibold" style={{ color: "var(--primary-text)" }}>
                Face Enhancement (Optional)
              </span>
              <p className="mt-0.5 text-[11px] font-medium" style={{ color: "var(--warning-color)" }}>
                Warning: AI face enhancement may generate inaccurate facial details.
              </p>
            </div>
          </label>

          {/* Custom Advanced Settings */}
          {preset === "custom" && (
            <div className="space-y-3 rounded-xl border border-white/10 bg-ink-950/70 p-3.5 text-xs">
              <div className="flex items-center gap-1.5 font-semibold text-[#FACC15]">
                <SlidersHorizontal size={14} /> Advanced Settings
              </div>
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="mb-1 block text-slate-400">Output Format</label>
                  <select
                    value={outputFormat}
                    onChange={(e) => setOutputFormat(e.target.value)}
                    className="w-full rounded-lg border border-white/10 bg-ink-900 px-2.5 py-1.5 text-white"
                  >
                    {mediaType === "image" ? (
                      <>
                        <option value="webp">WebP</option>
                        <option value="avif">AVIF</option>
                        <option value="png">PNG</option>
                        <option value="jpeg">JPEG</option>
                      </>
                    ) : (
                      <>
                        <option value="mp4">MP4</option>
                        <option value="mkv">MKV</option>
                        <option value="webm">WebM</option>
                      </>
                    )}
                  </select>
                </div>
                {mediaType === "video" ? (
                  <div>
                    <label className="mb-1 block text-slate-400">Codec</label>
                    <select
                      value={videoCodec}
                      onChange={(e) => setVideoCodec(e.target.value)}
                      className="w-full rounded-lg border border-white/10 bg-ink-900 px-2.5 py-1.5 text-white"
                    >
                      <option value="av1">AV1 (Smallest)</option>
                      <option value="h265">H.265 / HEVC</option>
                      <option value="h264">H.264 (Fallback)</option>
                    </select>
                  </div>
                ) : (
                  <div>
                    <label className="mb-1 block text-slate-400">Quality ({compressionQuality}%)</label>
                    <input
                      type="range"
                      min={20}
                      max={98}
                      value={compressionQuality}
                      onChange={(e) => setCompressionQuality(Number(e.target.value))}
                      className="w-full accent-[#FACC15]"
                    />
                  </div>
                )}
              </div>

              <div className="space-y-2 pt-1">
                <div>
                  <label className="flex justify-between text-slate-400">
                    <span>Enhancement Strength</span>
                    <span>{Math.round(enhancementStrength * 100)}%</span>
                  </label>
                  <input
                    type="range"
                    min={0}
                    max={1}
                    step={0.05}
                    value={enhancementStrength}
                    onChange={(e) => setEnhancementStrength(Number(e.target.value))}
                    className="w-full accent-[#FACC15]"
                  />
                </div>
                <div>
                  <label className="flex justify-between text-slate-400">
                    <span>Noise Reduction</span>
                    <span>{Math.round(noiseReduction * 100)}%</span>
                  </label>
                  <input
                    type="range"
                    min={0}
                    max={1}
                    step={0.05}
                    value={noiseReduction}
                    onChange={(e) => setNoiseReduction(Number(e.target.value))}
                    className="w-full accent-[#FACC15]"
                  />
                </div>
                <div>
                  <label className="flex justify-between text-slate-400">
                    <span>Sharpening</span>
                    <span>{Math.round(sharpening * 100)}%</span>
                  </label>
                  <input
                    type="range"
                    min={0}
                    max={1}
                    step={0.05}
                    value={sharpening}
                    onChange={(e) => setSharpening(Number(e.target.value))}
                    className="w-full accent-[#FACC15]"
                  />
                </div>
              </div>

              {mediaType === "video" && (
                <div>
                  <label className="mb-1 block text-slate-400">Target File Size (MB, optional)</label>
                  <input
                    type="number"
                    step="0.5"
                    placeholder="e.g. 15"
                    value={targetSizeMb}
                    onChange={(e) => setTargetSizeMb(e.target.value)}
                    className="w-full rounded-lg border border-white/10 bg-ink-900 px-2.5 py-1.5 text-white"
                  />
                </div>
              )}
            </div>
          )}

          <button
            type="button"
            disabled={submitting}
            onClick={handleStart}
            style={{
              backgroundColor: submitting ? "var(--disabled-background)" : "var(--button-background)",
              color: submitting ? "var(--disabled-text)" : "var(--button-text)",
              boxShadow: submitting ? "none" : "0 8px 24px rgba(var(--accent-rgb), 0.25)",
            }}
            className="flex w-full items-center justify-center gap-2 rounded-xl px-4 py-3 text-sm font-bold transition hover:brightness-95"
          >
            {submitting ? <Loader2 size={16} className="animate-spin" /> : <Sparkles size={16} />}
            {submitting ? "Starting..." : "Start Upscaling"}
          </button>
        </div>

        {/* Right: Progress & Before/After Comparison */}
        <div className="space-y-5">
          {!activeJob ? (
            <div className="flex min-h-[420px] flex-col items-center justify-center rounded-2xl border border-white/10 bg-ink-900/40 p-8 text-center">
              <Sparkles size={36} className="text-[#FACC15]/80" />
              <h2 className="mt-3 text-lg font-semibold text-white">Ready to Upscale</h2>
              <p className="mt-1 max-w-md text-sm text-slate-400">
                Upload an image or video, or pick one from your Media Library, then click Start Upscaling.
              </p>
            </div>
          ) : (
            <div className="space-y-5 rounded-2xl border border-white/10 bg-ink-900/70 p-5">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h2 className="text-base font-semibold text-white">{activeJob.source_filename}</h2>
                  <p className="text-xs text-slate-400">{activeJob.stage_message}</p>
                </div>
                <div className="flex items-center gap-2">
                  <span className="inline-flex items-center gap-1.5 rounded-full border border-white/10 bg-white/5 px-3 py-1 text-xs font-semibold capitalize text-[#FACC15]">
                    {ACTIVE_STATUSES.has(activeJob.status) && <Loader2 size={12} className="animate-spin" />}
                    {activeJob.status === "completed" && <CheckCircle2 size={12} className="text-emerald-400" />}
                    {activeJob.status === "failed" && <XCircle size={12} className="text-rose-400" />}
                    {activeJob.status} ({activeJob.progress}%)
                  </span>
                  {ACTIVE_STATUSES.has(activeJob.status) && (
                    <button
                      type="button"
                      onClick={handleCancel}
                      className="inline-flex items-center gap-1 rounded-full border border-rose-500/30 bg-rose-500/10 px-2.5 py-1 text-xs font-semibold text-rose-300 hover:bg-rose-500/20"
                    >
                      <Square size={10} /> Cancel
                    </button>
                  )}
                </div>
              </div>

              {ACTIVE_STATUSES.has(activeJob.status) && (
                <div className="h-2 w-full overflow-hidden rounded-full bg-white/10">
                  <div
                    className="h-full bg-[#FACC15] transition-all duration-300"
                    style={{ width: `${activeJob.progress}%` }}
                  />
                </div>
              )}

              {activeJob.error_message && (
                <div className="rounded-xl border border-rose-500/30 bg-rose-500/10 p-3 text-xs text-rose-200">
                  {activeJob.error_message}
                </div>
              )}

              {activeJob.warnings?.length > 0 && (
                <div className="space-y-1 rounded-xl border border-amber-500/30 bg-amber-500/10 p-3 text-xs text-amber-200">
                  {activeJob.warnings.map((w, i) => (
                    <div key={i} className="flex items-start gap-2">
                      <AlertTriangle size={14} className="mt-0.5 shrink-0" />
                      <span>{w}</span>
                    </div>
                  ))}
                </div>
              )}

              {activeJob.status === "completed" && (
                <>
                  {previewUrls.loading && (
                    <div className="flex h-48 items-center justify-center rounded-2xl border border-white/10 bg-black/30 text-xs text-slate-400">
                      <Loader2 size={16} className="mr-2 animate-spin" /> Loading before/after preview...
                    </div>
                  )}

                  {!previewUrls.loading && activeJob.media_type === "image" && previewUrls.before && previewUrls.after && (
                    <ImageCompareSlider beforeUrl={previewUrls.before} afterUrl={previewUrls.after} />
                  )}

                  {!previewUrls.loading && activeJob.media_type === "video" && previewUrls.before && previewUrls.after && (
                    <VideoComparePreview beforeUrl={previewUrls.before} afterUrl={previewUrls.after} />
                  )}

                  <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                    <div className="rounded-xl border border-white/10 bg-white/5 p-3">
                      <div className="text-[11px] text-slate-400">Resolution</div>
                      <div className="mt-1 text-xs font-semibold text-white">
                        {activeJob.source_width}×{activeJob.source_height} → {activeJob.output_width}×{activeJob.output_height}
                      </div>
                    </div>
                    <div className="rounded-xl border border-white/10 bg-white/5 p-3">
                      <div className="text-[11px] text-slate-400">File Size</div>
                      <div className="mt-1 text-xs font-semibold text-white">
                        {formatBytes(activeJob.source_size_bytes)} → {formatBytes(activeJob.output_size_bytes)}
                      </div>
                    </div>
                    <div className="rounded-xl border border-white/10 bg-white/5 p-3">
                      <div className="text-[11px] text-slate-400">Size Change</div>
                      <div className="mt-1 text-xs font-semibold text-[#FACC15]">
                        {activeJob.size_diff_percent > 0 ? `+${activeJob.size_diff_percent}%` : `${activeJob.size_diff_percent}%`}
                      </div>
                    </div>
                    <div className="rounded-xl border border-white/10 bg-white/5 p-3">
                      <div className="text-[11px] text-slate-400">Time / Format</div>
                      <div className="mt-1 text-xs font-semibold text-white">
                        {activeJob.processing_duration_sec}s · {activeJob.output_format?.toUpperCase()}
                      </div>
                    </div>
                  </div>

                  <div className="flex flex-wrap gap-2.5">
                    <button
                      type="button"
                      onClick={handleDownload}
                      className="inline-flex items-center gap-2 rounded-xl bg-[#FACC15] px-4 py-2 text-xs font-semibold text-[#141414] hover:bg-[#F5D66E]"
                    >
                      <Download size={14} /> Download
                    </button>
                    <button
                      type="button"
                      disabled={savingToLib || Boolean(activeJob.saved_recording_id)}
                      onClick={handleSaveToLibrary}
                      className="inline-flex items-center gap-2 rounded-xl border border-white/15 bg-white/5 px-4 py-2 text-xs font-semibold text-white hover:bg-white/10 disabled:opacity-50"
                    >
                      <Save size={14} /> {activeJob.saved_recording_id ? "Saved to Library" : savingToLib ? "Saving..." : "Save to Media Library"}
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setActiveJob(null);
                        setFile(null);
                      }}
                      className="inline-flex items-center gap-2 rounded-xl border border-white/15 px-4 py-2 text-xs font-semibold text-slate-300 hover:bg-white/10"
                    >
                      <RefreshCw size={14} /> Process Another
                    </button>
                  </div>
                </>
              )}
            </div>
          )}

          {recentJobs.length > 0 && (
            <div className="rounded-2xl border border-white/10 bg-ink-900/50 p-4">
              <h3 className="mb-3 text-xs font-semibold uppercase tracking-wider text-slate-400">Recent Upscale Jobs</h3>
              <div className="space-y-2">
                {recentJobs.slice(0, 5).map((j) => (
                  <button
                    key={j.id}
                    type="button"
                    onClick={() => setActiveJob(j)}
                    className={`flex w-full items-center justify-between rounded-xl border px-3 py-2 text-left text-xs transition ${
                      activeJob?.id === j.id ? "border-[#FACC15]/60 bg-[#FACC15]/15 text-white" : "border-white/10 bg-white/5 text-slate-300 hover:bg-white/10"
                    }`}
                  >
                    <span className="truncate font-medium">{j.source_filename}</span>
                    <span className="ml-3 shrink-0 capitalize text-slate-400">{j.status}</span>
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
