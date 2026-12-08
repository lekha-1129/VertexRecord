import { useEffect, useRef, useState } from "react";
import { RotateCcw, Video, VideoOff } from "lucide-react";

const CAM_CFG_KEY = "vc_camera_config";

const DEFAULT_CFG = {
  visible: true,
  shape: "circle",
  xRatio: 0.8,
  yRatio: 0.74,
  sizeRatio: 0.16,
  borderWidth: 3,
  borderColor: "#6366f1",
  shadow: true,
};

const PRESETS = [
  { id: "tl", label: "Top Left", xRatio: 0.03, yRatio: 0.04 },
  { id: "tr", label: "Top Right", xRatio: 0.8, yRatio: 0.04 },
  { id: "bl", label: "Bottom Left", xRatio: 0.03, yRatio: 0.74 },
  { id: "br", label: "Bottom Right", xRatio: 0.8, yRatio: 0.74 },
  { id: "c", label: "Center", xRatio: 0.42, yRatio: 0.38 },
];

export default function WebcamSettings({
  enabled,
  onToggleEnabled,
  stream,
  onStreamChange,
  config,
  onConfigChange,
}) {
  const [devices, setDevices] = useState([]);
  const [deviceId, setDeviceId] = useState("");
  const [error, setError] = useState("");
  const previewRef = useRef(null);
  const stageRef = useRef(null);

  useEffect(() => {
    try {
      const saved = JSON.parse(localStorage.getItem(CAM_CFG_KEY) || "null");
      if (saved) onConfigChange({ ...DEFAULT_CFG, ...saved });
    } catch {}
  }, []);

  useEffect(() => {
    localStorage.setItem(CAM_CFG_KEY, JSON.stringify(config));
  }, [config]);

  useEffect(() => {
    if (previewRef.current) {
      previewRef.current.srcObject = stream || null;
    }
  }, [stream, enabled]);

  const startCamera = async (targetDeviceId = deviceId) => {
    setError("");
    try {
      if (!navigator.mediaDevices?.getUserMedia) {
        throw new Error("Camera capture is not supported in this browser.");
      }
      const nextStream = await navigator.mediaDevices.getUserMedia({
        video: targetDeviceId ? { deviceId: { exact: targetDeviceId } } : true,
        audio: false,
      });
      const track = nextStream.getVideoTracks()[0];
      track?.addEventListener("ended", () => {
        onStreamChange(null);
        setError("Camera was disconnected.");
      });
      onStreamChange(nextStream);

      const all = await navigator.mediaDevices.enumerateDevices();
      const cams = all.filter((d) => d.kind === "videoinput");
      setDevices(cams);
      if (!targetDeviceId && cams[0]) setDeviceId(cams[0].deviceId);
    } catch (e) {
      onToggleEnabled(false);
      onStreamChange(null);
      setError(e?.message || "Camera permission denied or unavailable.");
    }
  };

  const handleToggle = () => {
    if (enabled) {
      stream?.getTracks().forEach((t) => t.stop());
      onStreamChange(null);
      onToggleEnabled(false);
      setError("");
    } else {
      onToggleEnabled(true);
      startCamera();
    }
  };

  const startDragCam = (e) => {
    e.stopPropagation();
    const stage = stageRef.current;
    if (!stage) return;
    const rect = stage.getBoundingClientRect();
    const onMove = (ev) => {
      const xRatio = Math.max(0, Math.min(0.84, (ev.clientX - rect.left) / rect.width - config.sizeRatio / 2));
      const yRatio = Math.max(0, Math.min(0.84, (ev.clientY - rect.top) / rect.height - config.sizeRatio / 2));
      onConfigChange({ ...config, xRatio, yRatio });
    };
    const onUp = () => {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
    };
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
  };

  return (
    <div className="mt-4 rounded-2xl border border-white/10 bg-white/[0.03] p-4">
      <div className="flex items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <div className="rounded-xl bg-indigo-500/15 p-2 text-indigo-300">
            {enabled ? <Video size={18} /> : <VideoOff size={18} />}
          </div>
          <div>
            <h3 className="text-sm font-bold text-white">Webcam Overlay</h3>
            <p className="text-xs text-slate-400">
              Add a movable, resizable camera overlay to your recording.
            </p>
          </div>
        </div>

        <button
          type="button"
          role="switch"
          aria-checked={enabled}
          onClick={handleToggle}
          className={`relative inline-flex h-6 w-11 shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors ${
            enabled ? "bg-indigo-500" : "bg-white/15"
          }`}
        >
          <span
            className={`pointer-events-none inline-block h-5 w-5 transform rounded-full bg-white shadow transition ${
              enabled ? "translate-x-5" : "translate-x-0"
            }`}
          />
        </button>
      </div>

      {error && <p className="mt-2 text-xs text-rose-400">{error}</p>}

      {enabled && (
        <div className="mt-4 space-y-4">
          {devices.length > 1 && (
            <select
              value={deviceId}
              onChange={(e) => {
                setDeviceId(e.target.value);
                stream?.getTracks().forEach((t) => t.stop());
                startCamera(e.target.value);
              }}
              className="w-full rounded-xl border border-white/10 bg-slate-900 px-3 py-2 text-xs text-white"
            >
              {devices.map((d, i) => (
                <option key={d.deviceId} value={d.deviceId}>
                  {d.label || `Camera ${i + 1}`}
                </option>
              ))}
            </select>
          )}

          {/* Compact live camera preview */}
          <div className="flex items-center gap-4">
            <div
              style={{
                width: 72,
                height: config.shape === "rectangle" ? 50 : 72,
                borderRadius: config.shape === "circle" ? "9999px" : config.shape === "rounded" ? "12px" : "0px",
                borderWidth: `${config.borderWidth}px`,
                borderColor: config.borderColor,
              }}
              className="shrink-0 overflow-hidden border-solid bg-black shadow-lg"
            >
              <video ref={previewRef} autoPlay muted playsInline className="h-full w-full object-cover" />
            </div>
            <div className="flex-1 text-xs text-slate-400">
              Live camera preview. You can also move or resize the camera while recording.
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {["circle", "rounded", "square", "rectangle"].map((s) => (
              <button
                key={s}
                type="button"
                onClick={() => onConfigChange({ ...config, shape: s })}
                className={`rounded-lg px-2.5 py-1 text-xs font-semibold capitalize ${
                  config.shape === s ? "bg-indigo-500 text-white" : "bg-white/5 text-slate-300 hover:bg-white/10"
                }`}
              >
                {s}
              </button>
            ))}

            <button
              type="button"
              onClick={() => onConfigChange(DEFAULT_CFG)}
              className="ml-auto inline-flex items-center gap-1 rounded-lg bg-white/5 px-2.5 py-1 text-xs text-slate-300 hover:bg-white/10"
            >
              <RotateCcw size={12} /> Reset
            </button>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {PRESETS.map((p) => (
              <button
                key={p.id}
                type="button"
                onClick={() => onConfigChange({ ...config, xRatio: p.xRatio, yRatio: p.yRatio })}
                className="rounded-lg border border-white/10 px-2 py-1 text-[11px] text-slate-300 hover:bg-white/5"
              >
                {p.label}
              </button>
            ))}
          </div>

          <div className="flex items-center gap-3 text-xs text-slate-300">
            <span>Size</span>
            <input
              type="range"
              min="0.1"
              max="0.32"
              step="0.01"
              value={config.sizeRatio}
              onChange={(e) => onConfigChange({ ...config, sizeRatio: Number(e.target.value) })}
              className="flex-1 accent-indigo-500"
            />
            <label className="inline-flex items-center gap-1.5">
              <input
                type="checkbox"
                checked={config.borderWidth > 0}
                onChange={(e) => onConfigChange({ ...config, borderWidth: e.target.checked ? 3 : 0 })}
              />
              Border
            </label>
          </div>
        </div>
      )}
    </div>
  );
}
