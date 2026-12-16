import { useEffect, useState } from "react";
import { Shield } from "lucide-react";
import { adminApi, adminErrMsg } from "../adminApi";
import { ErrorState, fmtDateTime, Panel, StatusBadge } from "../components/AdminUI";

export default function AdminSettings() {
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  useEffect(() => {
    adminApi
      .get("/admin/settings")
      .then((res) => setData(res.data))
      .catch((err) => setError(adminErrMsg(err)))
      .finally(() => setLoading(false));
  }, []);

  if (error) return <ErrorState message={error} />;

  const admin = data?.admin || {};
  const platform = data?.platform || {};

  return (
    <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
      <Panel title="Administrator Profile" subtitle="Active authenticated admin session">
        {loading ? (
          <div className="h-36 animate-pulse rounded bg-neutral-900" />
        ) : (
          <div className="space-y-3 text-xs">
            <div className="flex items-center gap-3 rounded-md border border-neutral-800 bg-[#101010] p-4">
              <div className="flex h-10 w-10 items-center justify-center rounded-full border border-[#D4AF37]/40 bg-[#D4AF37]/10 text-[#D4AF37]">
                <Shield size={18} />
              </div>
              <div>
                <div className="text-sm font-semibold text-[#F5F5F5]">{admin.full_name}</div>
                <div className="text-[#A1A1AA]">{admin.email}</div>
              </div>
            </div>
            <div className="flex justify-between border-b border-neutral-800/70 py-2">
              <span className="text-[#A1A1AA]">Role</span>
              <StatusBadge status={admin.role} />
            </div>
            <div className="flex justify-between py-2">
              <span className="text-[#A1A1AA]">Last Sign In</span>
              <span className="text-[#F5F5F5]">{fmtDateTime(admin.last_login_at)}</span>
            </div>
          </div>
        )}
      </Panel>

      <Panel title="Platform Analytics Configuration" subtitle="Server-side operational parameters">
        {loading ? (
          <div className="h-36 animate-pulse rounded bg-neutral-900" />
        ) : (
          <div className="space-y-3 text-xs">
            <div className="flex justify-between border-b border-neutral-800/70 py-2">
              <span className="text-[#A1A1AA]">Currently Active User Window</span>
              <span className="font-semibold text-[#D4AF37]">{platform.active_user_window_minutes} minutes</span>
            </div>
            <div className="flex justify-between border-b border-neutral-800/70 py-2">
              <span className="text-[#A1A1AA]">Max Recording Upload Size</span>
              <span className="text-[#F5F5F5]">{platform.max_upload_mb} MB</span>
            </div>
            <div className="flex justify-between border-b border-neutral-800/70 py-2">
              <span className="text-[#A1A1AA]">Admin Session TTL</span>
              <span className="text-[#F5F5F5]">{platform.admin_token_expire_minutes} minutes</span>
            </div>
            <div className="flex justify-between py-2">
              <span className="text-[#A1A1AA]">Supabase Integration</span>
              <StatusBadge status={platform.supabase_configured ? "configured" : "local"} />
            </div>
          </div>
        )}
      </Panel>
    </div>
  );
}
