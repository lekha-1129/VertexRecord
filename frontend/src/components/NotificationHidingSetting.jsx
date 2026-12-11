import { useEffect, useState } from "react";
import { ShieldCheck } from "lucide-react";
import { supabase } from "../supabase";
import { isMissingSchemaError } from "../utils/supabaseErrors";

const STORAGE_KEY = "vc_notification_filter_enabled";
let profilesFilterColumnUnavailable = false;

export default function NotificationHidingSetting({ onChange }) {
  const [enabled, setEnabled] = useState(false);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    let active = true;
    const load = async () => {
      try {
        if (supabase && !profilesFilterColumnUnavailable) {
          const { data: { user } } = await supabase.auth.getUser();
          if (user) {
            const { data, error } = await supabase
              .from("profiles")
              .select("hide_notifications_during_recording")
              .eq("id", user.id)
              .single();
            if (error) {
              if (isMissingSchemaError(error)) {
                profilesFilterColumnUnavailable = true;
              }
            } else if (active && data) {
              const val = Boolean(data.hide_notifications_during_recording);
              setEnabled(val);
              onChange?.(val);
              return;
            }
          }
        }
        const cached = localStorage.getItem(STORAGE_KEY);
        if (active && cached !== null) {
          const val = cached === "true";
          setEnabled(val);
          onChange?.(val);
        }
      } catch {
        // Default to false
      }
    };
    load();
    return () => { active = false; };
  }, []);

  const toggle = async () => {
    const next = !enabled;
    setEnabled(next);
    setSaving(true);
    localStorage.setItem(STORAGE_KEY, String(next));
    onChange?.(next);
    try {
      if (supabase && !profilesFilterColumnUnavailable) {
        const { data: { user } } = await supabase.auth.getUser();
        if (user) {
          const { error } = await supabase
            .from("profiles")
            .update({ hide_notifications_during_recording: next })
            .eq("id", user.id);
          if (error && isMissingSchemaError(error)) {
            profilesFilterColumnUnavailable = true;
          }
        }
      }
    } catch {
      // Fall back silently to localStorage persistence
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="mt-6 rounded-2xl border border-white/10 bg-white/[0.03] p-4">
      <div className="flex items-start justify-between gap-3">
        <div className="flex items-start gap-3">
          <div className="mt-0.5 rounded-xl bg-[#F5D66E]/15 p-2 text-[#F5D66E]">
            <ShieldCheck size={18} />
          </div>
          <div>
            <h3 className="text-sm font-bold text-white">Hide Notifications in Recording</h3>
            <p className="mt-1 text-xs text-slate-400">
              Automatically detect and mask supported desktop notification overlays in your recorded video. Notifications may still appear on your computer screen.
            </p>
          </div>
        </div>

        <button
          type="button"
          role="switch"
          aria-checked={enabled}
          aria-label="Hide Notifications in Recording"
          disabled={saving}
          onClick={toggle}
          className={`relative inline-flex h-6 w-11 shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors ${
            enabled ? "bg-[#F5D66E]" : "bg-white/15"
          }`}
        >
          <span
            className={`pointer-events-none inline-block h-5 w-5 transform rounded-full bg-white shadow transition ${
              enabled ? "translate-x-5" : "translate-x-0"
            }`}
          />
        </button>
      </div>
    </div>
  );
}
