import { useCallback, useEffect, useState } from "react";
import { Link, useNavigate, useOutletContext } from "react-router-dom";
import {
  Mail,
  User,
  Monitor,
  Video,
  Mic,
  Film,
  Database,
  Settings as SettingsIcon,
  Bell,
  Save,
  LogOut,
  ChevronRight,
} from "lucide-react";
import { useAuth } from "../AuthContext";
import { QUALITIES, FPS_OPTIONS, fmtBytes } from "../constants";
import { supabase } from "../supabase";
import { Button } from "../components/ui/Button";
import toast from "react-hot-toast";

function ToggleSwitch({ id, checked, onChange, label }) {
  return (
    <label htmlFor={id} className="flex items-center justify-between gap-3 cursor-pointer select-none text-sm">
      <span className="text-[#A3A3A3]">{label}</span>
      <button
        type="button"
        role="switch"
        id={id}
        aria-checked={checked}
        onClick={() => onChange(!checked)}
        className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full border transition-colors duration-200 ${
          checked ? "border-[#F5D66E] bg-[#F5D66E]" : "border-[#303030] bg-[#292929]"
        }`}
      >
        <span
          className={`inline-block h-4 w-4 transform rounded-full transition-transform duration-200 ${
            checked ? "translate-x-6 bg-[#080808]" : "translate-x-1 bg-[#737373]"
          }`}
        />
      </button>
    </label>
  );
}

export default function SettingsPage() {
  const { user, logout } = useAuth();
  const navigate = useNavigate();
  const outlet = useOutletContext();
  const refreshKey = outlet?.refreshKey ?? 0;

  const [fullName, setFullName] = useState(user?.full_name || "");
  const [email, setEmail] = useState(user?.email || "");
  const [savingProfile, setSavingProfile] = useState(false);
  const [qualityId, setQualityId] = useState(localStorage.getItem("vc_rec_quality") || "720p");
  const [fpsId, setFpsId] = useState(localStorage.getItem("vc_rec_fps") || "30");
  const [audioEnabled, setAudioEnabled] = useState(localStorage.getItem("vc_rec_audio") !== "false");
  const [cameraEnabled, setCameraEnabled] = useState(localStorage.getItem("vc_rec_camera") === "true");
  const [notificationFilter, setNotificationFilter] = useState(false);
  const [savingPrefs, setSavingPrefs] = useState(false);
  const [stats, setStats] = useState(null);

  useEffect(() => {
    setFullName(user?.full_name || "");
    setEmail(user?.email || "");
  }, [user]);

  useEffect(() => {
    let active = true;
    (async () => {
      if (!supabase) return;
      try {
        const { data: { user: sbUser } } = await supabase.auth.getUser();
        if (!sbUser || !active) return;
        const { data } = await supabase
          .from("recordings")
          .select("size_bytes, duration_seconds")
          .eq("user_id", sbUser.id);
        if (!active) return;
        const list = data || [];
        setStats({
          count: list.length,
          totalSize: list.reduce((s, r) => s + (r.size_bytes || 0), 0),
          totalDuration: list.reduce((s, r) => s + (r.duration_seconds || 0), 0),
        });
      } catch {}
    })();
    return () => { active = false; };
  }, [supabase, refreshKey]);

  const saveProfile = async () => {
    setSavingProfile(true);
    try {
      if (supabase) {
        const { error } = await supabase.auth.updateUser({
          data: { full_name: fullName.trim() },
        });
        if (error) throw error;
      }
      toast.success("Profile updated");
    } catch (e) {
      toast.error(e?.message || "Failed to update profile");
    } finally {
      setSavingProfile(false);
    }
  };

  const savePrefs = async () => {
    setSavingPrefs(true);
    try {
      localStorage.setItem("vc_rec_quality", qualityId);
      localStorage.setItem("vc_rec_fps", fpsId);
      localStorage.setItem("vc_rec_audio", String(audioEnabled));
      localStorage.setItem("vc_rec_camera", String(cameraEnabled));
      if (supabase) {
        const { data: { user: sbUser } } = await supabase.auth.getUser();
        if (sbUser) {
          await supabase.from("profiles").upsert({ id: sbUser.id, full_name: fullName.trim() });
        }
      }
      toast.success("Preferences saved");
    } catch (e) {
      toast.error(e?.message || "Failed to save preferences");
    } finally {
      setSavingPrefs(false);
    }
  };

  const handleSignOut = async () => {
    await logout();
    navigate("/login", { replace: true });
  };

  const quality = QUALITIES.find((q) => q.id === qualityId);
  const fpsOption = FPS_OPTIONS.find((f) => f.id === fpsId);
  const h = Math.floor((stats?.totalDuration || 0) / 3600);
  const m = Math.floor(((stats?.totalDuration || 0) % 3600) / 60);
  const s = (stats?.totalDuration || 0) % 60;
  const durationStr = h ? `${h}:${String(m).padStart(2,"0")}:${String(s).padStart(2,"0")}` : `${String(m).padStart(2,"0")}:${String(s).padStart(2,"0")}`;

  return (
    <section className="space-y-6">
      <div>
        <h1 className="text-3xl font-extrabold tracking-tight text-white">Settings</h1>
        <p className="mt-1 text-sm text-[#737373]">Manage your account, recording preferences, and storage.</p>
      </div>

      {/* Profile */}
      <section className="rounded-[16px] border border-[#303030] bg-[#202020] p-6">
        <div className="flex items-center gap-3 mb-6">
          <div className="rounded-full bg-[#F5D66E]/10 p-2 text-[#F5D66E]">
            <User size={20} />
          </div>
          <h2 className="text-lg font-bold text-white">Profile & account</h2>
        </div>
        <div className="grid gap-4 sm:grid-cols-2">
          <div>
            <label htmlFor="settings-full-name" className="mb-2 block text-xs font-semibold text-[#737373] uppercase tracking-wider">Full name</label>
            <input
              id="settings-full-name"
              name="full_name"
              value={fullName}
              onChange={(e) => setFullName(e.target.value)}
              className="input-field"
            />
          </div>
          <div>
            <label htmlFor="settings-email" className="mb-2 block text-xs font-semibold text-[#737373] uppercase tracking-wider">Email</label>
            <input
              id="settings-email"
              name="email"
              type="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              disabled
              className="input-field bg-[#15191e]/50 text-[#525252]"
            />
          </div>
        </div>
        <div className="mt-6 flex flex-wrap gap-3">
          <Button variant="primary" onClick={saveProfile} loading={savingProfile} className="!py-2.5">
            <Save size={16} /> Save changes
          </Button>
          <Button variant="danger" onClick={handleSignOut} className="!py-2.5">
            <LogOut size={16} /> Sign out
          </Button>
        </div>
      </section>

      {/* Recording preferences */}
      <section className="rounded-[16px] border border-[#303030] bg-[#202020] p-6">
        <div className="flex items-center gap-3 mb-6">
          <div className="rounded-full bg-[#F5D66E]/10 p-2 text-[#F5D66E]">
            <Monitor size={20} />
          </div>
          <h2 className="text-lg font-bold text-white">Recording preferences</h2>
        </div>
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          <div>
            <label className="mb-2 block text-xs font-semibold text-[#737373] uppercase tracking-wider">Default quality</label>
            <div className="space-y-2">
              {QUALITIES.map((q) => {
                const on = q.id === qualityId;
                return (
                  <button
                    type="button"
                    key={q.id}
                    onClick={() => setQualityId(q.id)}
                    className={`w-full rounded-[10px] border px-3 py-2 text-left text-sm transition ${
                      on
                        ? "border-[#F5D66E] bg-[#F5D66E]/10 text-[#F5D66E] shadow-[0_0_12px_rgba(245,214,110,0.15)]"
                        : "border-[#303030] bg-[#292929] text-[#A3A3A3] hover:border-[#F5D66E]/40 hover:text-white"
                    }`}
                  >
                    <div className="flex flex-col gap-1">
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-semibold">{q.label}</span>
                        <span className="text-xs text-[#737373] shrink-0">{q.tag}</span>
                      </div>
                      <span className="text-xs text-[#737373]">{q.w}×{q.h}</span>
                    </div>
                  </button>
                );
              })}
            </div>
          </div>
          <div>
            <label className="mb-2 block text-xs font-semibold text-[#737373] uppercase tracking-wider">Frame rate</label>
            <div className="space-y-2">
              {FPS_OPTIONS.map((f) => {
                const on = fpsId === f.id;
                return (
                  <button
                    type="button"
                    key={f.id}
                    onClick={() => setFpsId(f.id)}
                    className={`w-full rounded-[10px] border px-3 py-2 text-left text-sm transition ${
                      on
                        ? "border-[#F5D66E] bg-[#F5D66E]/10 text-[#F5D66E]"
                        : "border-[#303030] bg-[#292929] text-[#A3A3A3] hover:border-[#F5D66E]/40 hover:text-white"
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2 mb-1">
                      <span className="font-semibold">{f.label} fps</span>
                      {f.experimental && <span className="rounded-full border border-[#303030] bg-[#202020] px-2 py-0.5 text-[11px] text-[#737373] shrink-0">experimental</span>}
                    </div>
                    <span className="text-xs text-[#737373]">{f.tag}</span>
                  </button>
                );
              })}
            </div>
          </div>
          <div className="flex flex-col justify-end gap-4">
            <ToggleSwitch
              id="toggle-system-audio"
              checked={audioEnabled}
              onChange={setAudioEnabled}
              label="Capture system audio"
            />
            <ToggleSwitch
              id="toggle-webcam-overlay"
              checked={cameraEnabled}
              onChange={setCameraEnabled}
              label="Enable webcam overlay by default"
            />
          </div>
        </div>
      </section>

      {/* Camera preferences */}
      <section className="rounded-[16px] border border-[#303030] bg-[#202020] p-6">
        <div className="flex items-center gap-3 mb-6">
          <div className="rounded-full bg-[#F5D66E]/10 p-2 text-[#F5D66E]">
            <Video size={20} />
          </div>
          <h2 className="text-lg font-bold text-white">Camera preferences</h2>
        </div>
        <p className="text-sm text-[#737373] mb-4">Configure the webcam overlay position, shape, size, and border used during recordings.</p>
        <Link to="/" className="inline-flex items-center gap-2 text-sm font-semibold text-[#F5D66E] hover:text-[#d9b54a]">
          <ChevronRight size={14} /> Open recorder settings
        </Link>
      </section>

      {/* Audio preferences */}
      <section className="rounded-[16px] border border-[#303030] bg-[#202020] p-6">
        <div className="flex items-center gap-3 mb-6">
          <div className="rounded-full bg-[#F5D66E]/10 p-2 text-[#F5D66E]">
            <Mic size={20} />
          </div>
          <h2 className="text-lg font-bold text-white">Audio preferences</h2>
        </div>
        <ToggleSwitch
          id="toggle-tab-audio"
          checked={audioEnabled}
          onChange={setAudioEnabled}
          label="Record tab/system audio with screen capture"
        />
      </section>

      {/* Video quality & export */}
      <section className="rounded-[16px] border border-[#303030] bg-[#202020] p-6">
        <div className="flex items-center gap-3 mb-6">
          <div className="rounded-full bg-[#F5D66E]/10 p-2 text-[#F5D66E]">
            <Film size={20} />
          </div>
          <h2 className="text-lg font-bold text-white">Video quality & export</h2>
        </div>
        <p className="text-sm text-[#737373] mb-4">Exports are processed locally in your browser using WebM (VP9/VP8 + Opus) or MP4 (H.264 + AAC) depending on browser support.</p>
        <div className="rounded-[12px] border border-[#303030] bg-[#292929] p-4">
          <div className="flex justify-between items-center mb-2">
            <span className="text-xs font-semibold text-[#737373]">Default export format</span>
            <span className="text-xs text-[#A3A3A3]">WebM (VP9)</span>
          </div>
          <div className="flex gap-2">
            <button type="button" className="flex-1 rounded-[10px] border border-[#303030] bg-[#202020] px-3 py-2 text-sm text-[#A3A3A3] hover:text-white hover:border-[#F5D66E]/40">WebM</button>
            <button type="button" className="flex-1 rounded-[10px] border border-[#303030] bg-[#202020] px-3 py-2 text-sm text-[#A3A3A3] hover:text-white hover:border-[#F5D66E]/40">MP4</button>
          </div>
        </div>
      </section>

      {/* Storage & upload */}
      <section className="rounded-[16px] border border-[#303030] bg-[#202020] p-6">
        <div className="flex items-center gap-3 mb-6">
          <div className="rounded-full bg-[#F5D66E]/10 p-2 text-[#F5D66E]">
            <Database size={20} />
          </div>
          <h2 className="text-lg font-bold text-white">Storage & uploads</h2>
        </div>
        <div className="grid gap-4 sm:grid-cols-3">
          <div className="rounded-[12px] border border-[#303030] bg-[#292929] p-4 text-center">
            <div className="text-2xl font-extrabold text-white">{stats?.count ?? 0}</div>
            <div className="text-xs text-[#737373] mt-1">Recordings stored</div>
          </div>
          <div className="rounded-[12px] border border-[#303030] bg-[#292929] p-4 text-center">
            <div className="text-2xl font-extrabold text-white">{stats?.totalSize ? fmtBytes(stats.totalSize) : "0 B"}</div>
            <div className="text-xs text-[#737373] mt-1">Total storage used</div>
          </div>
          <div className="rounded-[12px] border border-[#303030] bg-[#292929] p-4 text-center">
            <div className="text-2xl font-extrabold text-white">{durationStr}</div>
            <div className="text-xs text-[#737373] mt-1">Total duration</div>
          </div>
        </div>
        <p className="mt-4 text-xs text-[#737373]">Recordings are uploaded to Supabase Storage under your private user folder.</p>
      </section>

      {/* Application preferences */}
      <section className="rounded-[16px] border border-[#303030] bg-[#202020] p-6">
        <div className="flex items-center gap-3 mb-6">
          <div className="rounded-full bg-[#F5D66E]/10 p-2 text-[#F5D66E]">
            <Bell size={20} />
          </div>
          <h2 className="text-lg font-bold text-white">Application preferences</h2>
        </div>
        <ToggleSwitch
          id="toggle-hide-notifications"
          checked={notificationFilter}
          onChange={setNotificationFilter}
          label="Hide desktop notifications during recording"
        />
        <p className="mt-2 text-xs text-[#525252]">Automatically detects and masks supported desktop notification overlays in your recorded video.</p>
      </section>

      <div className="mt-8 flex gap-3">
        <Button variant="primary" onClick={savePrefs} loading={savingPrefs} className="!py-3">
          <Save size={16} /> Save all preferences
        </Button>
      </div>
    </section>
  );
}
