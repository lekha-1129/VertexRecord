import { useCallback, useEffect, useRef, useState } from "react";
import { Copy, UserPlus, X } from "lucide-react";
import toast from "react-hot-toast";
import { adminApi, adminErrMsg } from "../adminApi";
import {
  ConfirmModal,
  EmptyState,
  fmtDateTime,
  Panel,
  RefreshControl,
  StatusBadge,
} from "./AdminUI";

export default function AdminManagementPanel() {
  const inviteDialogRef = useRef(null);
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [errorKind, setErrorKind] = useState("");
  const [refreshVersion, setRefreshVersion] = useState(0);
  const [lastUpdated, setLastUpdated] = useState(null);
  const [invite, setInvite] = useState({ full_name: "", email: "", role: "analyst" });
  const [inviteOpen, setInviteOpen] = useState(false);
  const [inviteError, setInviteError] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [activationUrl, setActivationUrl] = useState("");
  const [deliveryResult, setDeliveryResult] = useState(null);
  const [confirmAction, setConfirmAction] = useState(null);
  const [actionLoading, setActionLoading] = useState(false);

  const fetchAdministrators = useCallback(async (signal) => {
    setLoading(true);
    setError("");
    setErrorKind("");
    try {
      const response = await adminApi.get("/admin/administrators", { signal });
      setData(response.data);
      setLastUpdated(new Date().toISOString());
    } catch (err) {
      if (!signal?.aborted) {
        setError(adminErrMsg(err));
        setErrorKind(err.response?.status === 403 ? "unauthorized" : !err.response ? "connection" : "request");
      }
    } finally {
      if (!signal?.aborted) setLoading(false);
    }
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    fetchAdministrators(controller.signal);
    return () => controller.abort();
  }, [fetchAdministrators, refreshVersion]);

  useEffect(() => {
    const dialog = inviteDialogRef.current;
    if (!dialog) return;
    if (inviteOpen && !dialog.open) dialog.showModal();
    else if (!inviteOpen && dialog.open) dialog.close();
  }, [inviteOpen]);

  const createInvitation = async (event) => {
    event.preventDefault();
    setSubmitting(true);
    setError("");
    setErrorKind("");
    setInviteError("");
    setActivationUrl("");
    setDeliveryResult(null);
    try {
      const response = await adminApi.post("/admin/administrators/invitations", invite);
      setActivationUrl(response.data.activation_url || "");
      setDeliveryResult(response.data);
      setInvite({ full_name: "", email: "", role: "analyst" });
      if (response.data.email_sent) {
        toast.success("Invitation email sent. The one-time link is shown for this session.");
      } else {
        toast.error(response.data.email_delivery_error || "Invitation created, but no email was sent.");
      }
      setInviteOpen(false);
      setRefreshVersion((version) => version + 1);
    } catch (err) {
      const message = adminErrMsg(err);
      setInviteError(message);
      setError(message);
      setErrorKind(err.response?.status === 403 ? "unauthorized" : !err.response ? "connection" : "request");
      toast.error(message);
    } finally {
      setSubmitting(false);
    }
  };

  const copyActivationUrl = async () => {
    try {
      await navigator.clipboard.writeText(activationUrl);
      toast.success("Activation link copied");
    } catch {
      toast.error("Clipboard access is unavailable. Select and copy the activation link manually.");
    }
  };

  const runConfirmedAction = async () => {
    if (!confirmAction) return;
    setActionLoading(true);
    setError("");
    setErrorKind("");
    try {
      const result = await confirmAction.run();
      setConfirmAction(null);
      if (result?.email_delivery_status) {
        setActivationUrl(result.activation_url || "");
        setDeliveryResult(result);
        if (result.email_sent) toast.success("Invitation email sent; the previous activation link is invalid.");
        else toast.error(result.email_delivery_error || "The invitation was not emailed.");
      } else {
        toast.success(confirmAction.success);
      }
      setRefreshVersion((version) => version + 1);
    } catch (err) {
      const message = adminErrMsg(err);
      setError(message);
      setErrorKind(err.response?.status === 403 ? "unauthorized" : !err.response ? "connection" : "request");
      toast.error(message);
    } finally {
      setActionLoading(false);
    }
  };

  const administrators = data?.administrators || [];
  const invitations = data?.invitations || [];
  const emailDeliveryConfigured = Boolean(data?.email_delivery_configured);
  const retryAdministratorList = () => setRefreshVersion((version) => version + 1);

  return (
    <Panel
      title="Administrator access"
      subtitle="Manage administrator accounts and invitations."
      action={(
        <div className="flex flex-wrap items-center justify-end gap-2">
          <button
            type="button"
            onClick={() => {
              setInviteError("");
              setInviteOpen(true);
            }}
            disabled={loading || !data}
            className="inline-flex min-h-10 items-center gap-2 rounded-md bg-[#D4AF37] px-4 text-sm font-semibold text-[#090909] hover:bg-[#B89645] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white disabled:cursor-not-allowed disabled:opacity-50"
          >
            <UserPlus size={16} />
            Add Administrator
          </button>
          <RefreshControl onRefresh={retryAdministratorList} loading={loading} lastUpdated={lastUpdated} />
        </div>
      )}
    >
      {error && (
        <div role="alert" className="mb-4 rounded-md border border-rose-500/30 bg-rose-950/15 p-4">
          <p className="font-medium text-[#F5F5F5]">
            {errorKind === "unauthorized" ? "Administrator access is restricted" : "Unable to load administrator access"}
          </p>
          <p className="mt-1 text-sm text-[#A1A1AA]">{error}</p>
          {errorKind !== "unauthorized" && (
            <button
              type="button"
              onClick={retryAdministratorList}
              className="mt-3 min-h-10 rounded-md border border-[#D4AF37]/40 px-4 text-sm font-medium text-[#D4AF37] hover:bg-[#D4AF37]/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#D4AF37]"
            >
              Retry
            </button>
          )}
        </div>
      )}
      {loading && !data ? (
        <div className="h-48 animate-pulse rounded bg-neutral-900" />
      ) : !data && error ? (
        null
      ) : (
        <div className="space-y-6">
          <div
            role={emailDeliveryConfigured ? "status" : "alert"}
            className={`rounded-md border px-4 py-3 text-sm ${
              emailDeliveryConfigured
                ? "border-[#D4AF37]/30 bg-[#D4AF37]/5 text-[#F5F5F5]"
                : "border-amber-500/30 bg-amber-500/5 text-amber-200"
            }`}
          >
            {emailDeliveryConfigured
              ? "Invitation emails are configured. Delivery status is recorded for each send."
              : "Invitation email is not configured. You can create a secure activation link, but no email will be sent."}
          </div>

          {deliveryResult && (
            <div
              role={deliveryResult.email_sent ? "status" : "alert"}
              className={`rounded-md border px-4 py-3 text-sm ${
                deliveryResult.email_sent
                  ? "border-emerald-500/30 bg-emerald-500/5 text-emerald-200"
                  : "border-amber-500/30 bg-amber-500/5 text-amber-200"
              }`}
            >
              {deliveryResult.email_sent
                ? "Invitation email sent successfully."
                : deliveryResult.email_delivery_error || "Invitation created, but the email was not sent."}
            </div>
          )}

          {activationUrl && (
            <div className="rounded-md border border-[#D4AF37]/40 bg-[#D4AF37]/5 p-4">
              <p className="text-sm font-semibold text-[#F5F5F5]">
                {deliveryResult?.email_sent ? "One-time activation link · emailed" : "One-time activation link · not emailed"}
              </p>
              <p className="mt-1 text-xs text-[#A1A1AA]">
                Expires in 48 hours and is invalidated when resent. Keep it secure; the raw link will not be available after leaving this view.
              </p>
              <div className="mt-3 flex flex-col gap-2 sm:flex-row">
                <input
                  type="text"
                  readOnly
                  aria-label="One-time administrator activation link"
                  value={activationUrl}
                  onFocus={(event) => event.target.select()}
                  className="min-h-10 min-w-0 flex-1 rounded-md border border-neutral-800 bg-[#101010] px-3 text-xs text-[#F5F5F5]"
                />
                <button
                  type="button"
                  onClick={copyActivationUrl}
                  className="inline-flex min-h-10 items-center justify-center gap-2 rounded-md border border-[#D4AF37]/40 px-3 text-xs font-medium text-[#D4AF37] hover:bg-[#D4AF37]/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#D4AF37]"
                >
                  <Copy size={14} />
                  Copy link
                </button>
              </div>
            </div>
          )}

          <section aria-labelledby="admin-directory-heading">
            <h3 id="admin-directory-heading" className="mb-3 text-sm font-semibold text-[#F5F5F5]">Administrator directory</h3>
            {administrators.length === 0 ? (
              <EmptyState title="No administrator accounts" />
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full min-w-[760px] text-left text-xs">
                  <thead>
                    <tr className="border-b border-neutral-800 text-[#A1A1AA]">
                      <th scope="col" className="pb-3 pr-4 font-medium">Administrator</th>
                      <th scope="col" className="pb-3 pr-4 font-medium">Role</th>
                      <th scope="col" className="pb-3 pr-4 font-medium">Status</th>
                      <th scope="col" className="pb-3 pr-4 font-medium">Last sign-in</th>
                      <th scope="col" className="pb-3 text-right font-medium">Access</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-neutral-800/60">
                    {administrators.map((item) => (
                      <tr key={item.id}>
                        <td className="py-3 pr-4">
                          <div className="font-medium text-[#F5F5F5]">{item.full_name}</div>
                          <div className="mt-1 text-[#A1A1AA]">{item.email}</div>
                          {item.is_primary && <span className="mt-1 inline-block text-[10px] font-semibold uppercase tracking-wide text-[#D4AF37]">Primary Super Admin · immutable</span>}
                        </td>
                        <td className="py-3 pr-4"><StatusBadge status={item.role} /></td>
                        <td className="py-3 pr-4"><StatusBadge status={item.is_active ? "active" : "disabled"} /></td>
                        <td className="py-3 pr-4 text-[#A1A1AA]">{fmtDateTime(item.last_login_at)}</td>
                        <td className="py-3 text-right">
                          {item.is_primary ? (
                            <span className="text-[#A1A1AA]">Protected</span>
                          ) : (
                            <div className="flex justify-end gap-2">
                              <label className="sr-only" htmlFor={`role-${item.id}`}>Change role for {item.email}</label>
                              <select
                                id={`role-${item.id}`}
                                value={item.role}
                                onChange={(event) => {
                                  const role = event.target.value;
                                  if (role === item.role) return;
                                  setConfirmAction({
                                    title: "Change administrator role?",
                                    message: `Change ${item.email} from ${item.role} to ${role}?`,
                                    confirmLabel: "Change role",
                                    run: () => adminApi.patch(`/admin/administrators/${item.id}`, { role }),
                                    success: "Administrator role updated",
                                  });
                                }}
                                className="min-h-9 rounded-md border border-neutral-800 bg-[#101010] px-2 text-xs text-[#F5F5F5] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#D4AF37]"
                              >
                                {item.role === "super_admin" && <option value="super_admin">super_admin</option>}
                                <option value="admin">admin</option>
                                <option value="analyst">analyst</option>
                              </select>
                              <button
                                type="button"
                                onClick={() => setConfirmAction({
                                  title: item.is_active ? "Disable administrator?" : "Enable administrator?",
                                  message: `${item.is_active ? "Disable" : "Enable"} access for ${item.email}?`,
                                  confirmLabel: item.is_active ? "Disable access" : "Enable access",
                                  danger: item.is_active,
                                  run: () => adminApi.patch(`/admin/administrators/${item.id}`, { is_active: !item.is_active }),
                                  success: `Administrator ${item.is_active ? "disabled" : "enabled"}`,
                                })}
                                className={`min-h-9 rounded-md border px-3 text-xs font-medium focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#D4AF37] ${
                                  item.is_active
                                    ? "border-rose-500/30 text-rose-300 hover:bg-rose-500/10"
                                    : "border-[#D4AF37]/40 text-[#D4AF37] hover:bg-[#D4AF37]/10"
                                }`}
                              >
                                {item.is_active ? "Disable" : "Enable"}
                              </button>
                            </div>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>

          <section aria-labelledby="pending-invitations-heading">
            <h3 id="pending-invitations-heading" className="mb-3 text-sm font-semibold text-[#F5F5F5]">Administrator invitations</h3>
            {invitations.length === 0 ? (
              <EmptyState title="No invitations" message="Administrator invitations and their email-delivery status appear here." />
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full min-w-[920px] text-left text-xs">
                  <thead>
                    <tr className="border-b border-neutral-800 text-[#A1A1AA]">
                      <th scope="col" className="pb-3 pr-4 font-medium">Invitee</th>
                      <th scope="col" className="pb-3 pr-4 font-medium">Role</th>
                      <th scope="col" className="pb-3 pr-4 font-medium">Invitation status</th>
                      <th scope="col" className="pb-3 pr-4 font-medium">Email delivery</th>
                      <th scope="col" className="pb-3 pr-4 font-medium">Expires</th>
                      <th scope="col" className="pb-3 text-right font-medium">Action</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-neutral-800/60">
                    {invitations.map((item) => (
                      <tr key={item.id}>
                        <td className="py-3 pr-4">
                          <div className="font-medium text-[#F5F5F5]">{item.full_name}</div>
                          <div className="text-[#A1A1AA]">{item.email}</div>
                        </td>
                        <td className="py-3 pr-4"><StatusBadge status={item.role} /></td>
                        <td className="py-3 pr-4"><StatusBadge status={item.status} /></td>
                        <td className="py-3 pr-4">
                          <StatusBadge status={item.email_delivery_status} />
                          {item.email_delivery_error && (
                            <p className="mt-1 max-w-[240px] text-xs text-amber-200">{item.email_delivery_error}</p>
                          )}
                        </td>
                        <td className="py-3 pr-4 text-[#A1A1AA]">{fmtDateTime(item.expires_at)}</td>
                        <td className="py-3 text-right">
                          <div className="flex justify-end gap-2">
                            {(item.status === "pending" || item.status === "expired") && (
                              <button
                                type="button"
                                onClick={() => setConfirmAction({
                                  title: "Resend invitation?",
                                  message: `A new activation link will be issued for ${item.email}; the previous link will stop working.`,
                                  confirmLabel: "Resend invitation",
                                  run: () => adminApi.post(`/admin/administrators/invitations/${item.id}/resend`).then((response) => response.data),
                                  success: "Invitation resent",
                                })}
                                className="min-h-9 rounded-md border border-[#D4AF37]/40 px-3 text-xs font-medium text-[#D4AF37] hover:bg-[#D4AF37]/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#D4AF37]"
                              >
                                Resend
                              </button>
                            )}
                            {item.status === "pending" && (
                              <button
                                type="button"
                                onClick={() => setConfirmAction({
                                  title: "Revoke invitation?",
                                  message: `The activation link for ${item.email} will stop working.`,
                                  confirmLabel: "Revoke invitation",
                                  danger: true,
                                  run: () => adminApi.delete(`/admin/administrators/invitations/${item.id}`),
                                  success: "Invitation revoked",
                                })}
                                className="min-h-9 rounded-md border border-rose-500/30 px-3 text-xs font-medium text-rose-300 hover:bg-rose-500/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#D4AF37]"
                              >
                                Revoke
                              </button>
                            )}
                            {item.status !== "pending" && item.status !== "expired" && (
                              <span className="text-xs text-[#A1A1AA]">—</span>
                            )}
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>
        </div>
      )}

      <dialog
        ref={inviteDialogRef}
        aria-labelledby="admin-invite-title"
        aria-describedby="admin-invite-description"
        className="m-auto w-[calc(100%-2rem)] max-w-xl overflow-hidden rounded-lg border border-neutral-800 bg-[#171717] p-0 text-[#F5F5F5] shadow-2xl backdrop:bg-black/75"
        onCancel={(event) => {
          if (submitting) event.preventDefault();
          else setInviteOpen(false);
        }}
        onClose={() => setInviteOpen(false)}
        onClick={(event) => {
          if (event.target === event.currentTarget && !submitting) setInviteOpen(false);
        }}
      >
        <div className="max-h-[85vh] overflow-y-auto p-6">
          <div className="flex items-start justify-between gap-4">
            <div>
              <h2 id="admin-invite-title" className="text-xl font-semibold">Add Administrator</h2>
              <p id="admin-invite-description" className="mt-1 text-sm text-[#A1A1AA]">
                Invite a team member to create their administrator account.
              </p>
            </div>
            <button
              type="button"
              onClick={() => setInviteOpen(false)}
              disabled={submitting}
              aria-label="Close invitation dialog"
              className="flex h-10 w-10 shrink-0 items-center justify-center rounded-md text-[#A1A1AA] hover:bg-neutral-800 hover:text-[#F5F5F5] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#D4AF37] disabled:opacity-50"
            >
              <X size={18} />
            </button>
          </div>

          {!emailDeliveryConfigured && (
            <div role="alert" className="mt-5 rounded-md border border-amber-500/30 bg-amber-500/5 px-4 py-3 text-sm text-amber-200">
              Email delivery is not configured. This creates a link but does not send an email.
            </div>
          )}
          {inviteError && (
            <div role="alert" className="mt-4 rounded-md border border-rose-500/30 bg-rose-950/15 px-4 py-3 text-sm text-rose-200">
              {inviteError}
            </div>
          )}

          <form onSubmit={createInvitation} className="mt-5 space-y-4">
            <label className="block text-sm font-medium text-[#D4D4D8]">
              Full name
              <input
                type="text"
                value={invite.full_name}
                onChange={(event) => setInvite({ ...invite, full_name: event.target.value })}
                required
                minLength={2}
                maxLength={80}
                autoComplete="name"
                autoFocus
                className="mt-1.5 min-h-11 w-full rounded-md border border-neutral-800 bg-[#101010] px-3 text-base text-[#F5F5F5] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#D4AF37]"
              />
            </label>
            <label className="block text-sm font-medium text-[#D4D4D8]">
              Email address
              <input
                type="email"
                value={invite.email}
                onChange={(event) => setInvite({ ...invite, email: event.target.value })}
                required
                maxLength={254}
                autoComplete="email"
                className="mt-1.5 min-h-11 w-full rounded-md border border-neutral-800 bg-[#101010] px-3 text-base text-[#F5F5F5] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#D4AF37]"
              />
            </label>
            <label className="block text-sm font-medium text-[#D4D4D8]">
              Role
              <select
                value={invite.role}
                onChange={(event) => setInvite({ ...invite, role: event.target.value })}
                className="mt-1.5 min-h-11 w-full rounded-md border border-neutral-800 bg-[#101010] px-3 text-base text-[#F5F5F5] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#D4AF37]"
              >
                <option value="analyst">Analyst · read-only reports</option>
                <option value="admin">Admin · permitted operations</option>
              </select>
            </label>
            <div className="flex flex-col-reverse justify-end gap-2 pt-2 sm:flex-row">
              <button
                type="button"
                onClick={() => setInviteOpen(false)}
                disabled={submitting}
                className="min-h-11 rounded-md border border-neutral-700 px-4 text-sm font-medium text-[#F5F5F5] hover:bg-neutral-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#D4AF37]"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={submitting}
                className="inline-flex min-h-11 items-center justify-center gap-2 rounded-md bg-[#D4AF37] px-4 text-sm font-semibold text-[#090909] hover:bg-[#B89645] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white disabled:cursor-not-allowed disabled:opacity-50"
              >
                <UserPlus size={16} />
                {submitting ? "Sending…" : emailDeliveryConfigured ? "Send Invitation" : "Create activation link"}
              </button>
            </div>
          </form>
        </div>
      </dialog>

      <ConfirmModal
        open={Boolean(confirmAction)}
        title={confirmAction?.title}
        message={confirmAction?.message}
        confirmLabel={confirmAction?.confirmLabel}
        danger={confirmAction?.danger}
        loading={actionLoading}
        onConfirm={runConfirmedAction}
        onCancel={() => setConfirmAction(null)}
      />
    </Panel>
  );
}
