import { Shield } from "lucide-react";
import { useAdminAuth } from "../AdminAuthContext";
import AdminManagementPanel from "../components/AdminManagementPanel";
import { fmtDateTime, Panel, StatusBadge } from "../components/AdminUI";

export default function AdminSettings() {
  const { admin } = useAdminAuth();

  return (
    <div className="space-y-5">
      <div>
        <h2 className="text-2xl font-semibold tracking-tight text-[#F5F5F5]">Settings</h2>
        <p className="mt-1 text-sm text-[#A1A1AA]">Administrator account and access.</p>
      </div>

      <Panel title="Administrator Profile">
        <div className="grid grid-cols-1 gap-5 md:grid-cols-2">
          <div className="flex min-w-0 items-center gap-3">
            <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full border border-[#D4AF37]/40 bg-[#D4AF37]/10 text-[#D4AF37]">
              <Shield size={19} />
            </div>
            <div className="min-w-0">
              <p className="truncate text-base font-semibold text-[#F5F5F5]">{admin?.full_name || "Administrator"}</p>
              <p className="break-all text-sm text-[#A1A1AA]">{admin?.email}</p>
            </div>
          </div>
          <dl className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <dt className="text-sm text-[#A1A1AA]">Role</dt>
              <dd className="mt-1"><StatusBadge status={admin?.role} label={admin?.role?.replace(/_/g, " ")} /></dd>
            </div>
            <div>
              <dt className="text-sm text-[#A1A1AA]">Last sign-in</dt>
              <dd className="mt-1 text-sm font-medium text-[#F5F5F5]">{fmtDateTime(admin?.last_login_at)}</dd>
            </div>
          </dl>
        </div>
      </Panel>

      {admin?.is_primary ? (
        <AdminManagementPanel />
      ) : (
        <Panel title="Administrator Access">
          <div className="flex items-start gap-3">
            <StatusBadge status="managed" label="Managed by primary administrator" />
            <p className="text-sm text-[#A1A1AA]">
              This account can use its permitted admin sections. Contact the primary Super Admin to request an access change.
            </p>
          </div>
        </Panel>
      )}
    </div>
  );
}
