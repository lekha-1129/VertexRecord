import { useCallback, useEffect, useState } from "react";
import { Eye, Search, ShieldAlert, ShieldCheck, X } from "lucide-react";
import toast from "react-hot-toast";
import { adminApi, adminErrMsg, downloadAdminCsv } from "../adminApi";
import {
  ConfirmModal,
  EmptyState,
  ErrorState,
  ExportButton,
  fmtBytes,
  fmtCurrency,
  fmtDateTime,
  fmtDuration,
  Pagination,
  Panel,
  StatusBadge,
} from "../components/AdminUI";

export default function AdminUsers() {
  const [users, setUsers] = useState([]);
  const [total, setTotal] = useState(0);
  const [totalPages, setTotalPages] = useState(1);
  const [page, setPage] = useState(1);
  const [search, setSearch] = useState("");
  const [membership, setMembership] = useState("");
  const [status, setStatus] = useState("");
  const [sortDir, setSortDir] = useState("desc");
  const [startDate, setStartDate] = useState("");
  const [endDate, setEndDate] = useState("");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [exporting, setExporting] = useState(false);

  const [detailUser, setDetailUser] = useState(null);
  const [detailLoading, setDetailLoading] = useState(false);

  const [confirmTarget, setConfirmTarget] = useState(null);
  const [statusUpdating, setStatusUpdating] = useState(false);

  const fetchUsers = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const res = await adminApi.get("/admin/users", {
        params: {
          search: search || undefined,
          membership: membership || undefined,
          status: status || undefined,
          start_date: startDate || undefined,
          end_date: endDate || undefined,
          sort_by: "created_at",
          sort_dir: sortDir,
          page,
          page_size: 15,
        },
      });
      setUsers(res.data?.items || []);
      setTotal(res.data?.total || 0);
      setTotalPages(res.data?.total_pages || 1);
    } catch (err) {
      setError(adminErrMsg(err));
    } finally {
      setLoading(false);
    }
  }, [search, membership, status, startDate, endDate, sortDir, page]);

  useEffect(() => {
    const t = setTimeout(fetchUsers, 200);
    return () => clearTimeout(t);
  }, [fetchUsers]);

  const openUserDetail = async (userId) => {
    setDetailLoading(true);
    setDetailUser({ loading: true });
    try {
      const res = await adminApi.get(`/admin/users/${userId}`);
      setDetailUser(res.data);
    } catch (err) {
      toast.error(adminErrMsg(err));
      setDetailUser(null);
    } finally {
      setDetailLoading(false);
    }
  };

  const handleStatusChange = async () => {
    if (!confirmTarget) return;
    setStatusUpdating(true);
    const nextStatus = confirmTarget.status === "suspended" ? "active" : "suspended";
    try {
      await adminApi.patch(`/admin/users/${confirmTarget.id}/status`, { status: nextStatus });
      toast.success(`User ${nextStatus === "suspended" ? "suspended" : "reactivated"}`);
      setConfirmTarget(null);
      fetchUsers();
      if (detailUser?.user?.id === confirmTarget.id) {
        openUserDetail(confirmTarget.id);
      }
    } catch (err) {
      toast.error(adminErrMsg(err));
    } finally {
      setStatusUpdating(false);
    }
  };

  const handleExport = async () => {
    setExporting(true);
    try {
      await downloadAdminCsv(
        "/admin/export/users",
        { start_date: startDate || undefined, end_date: endDate || undefined },
        "vertexrecord_users.csv"
      );
      toast.success("Users CSV exported");
    } catch (err) {
      toast.error(adminErrMsg(err));
    } finally {
      setExporting(false);
    }
  };

  return (
    <div className="space-y-6">
      <Panel
        title="Registered Users"
        subtitle="Search, filter, inspect usage history, and manage account status"
        action={<ExportButton onClick={handleExport} loading={exporting} />}
      >
        {/* Filters */}
        <div className="mb-5 grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-6">
          <div className="relative lg:col-span-2">
            <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-[#A1A1AA]" />
            <input
              type="text"
              value={search}
              onChange={(e) => {
                setPage(1);
                setSearch(e.target.value);
              }}
              placeholder="Search name or email..."
              className="w-full rounded-md border border-neutral-800 bg-[#101010] py-2 pl-9 pr-3 text-xs text-[#F5F5F5] placeholder-neutral-600 focus:border-[#D4AF37] focus:outline-none"
            />
          </div>
          <select
            value={membership}
            onChange={(e) => {
              setPage(1);
              setMembership(e.target.value);
            }}
            className="rounded-md border border-neutral-800 bg-[#101010] px-3 py-2 text-xs text-[#F5F5F5] focus:border-[#D4AF37] focus:outline-none"
          >
            <option value="">All Memberships</option>
            <option value="free">Free</option>
            <option value="premium">Premium</option>
          </select>
          <select
            value={status}
            onChange={(e) => {
              setPage(1);
              setStatus(e.target.value);
            }}
            className="rounded-md border border-neutral-800 bg-[#101010] px-3 py-2 text-xs text-[#F5F5F5] focus:border-[#D4AF37] focus:outline-none"
          >
            <option value="">All Statuses</option>
            <option value="active">Active</option>
            <option value="suspended">Suspended</option>
          </select>
          <input
            type="date"
            value={startDate}
            onChange={(e) => {
              setPage(1);
              setStartDate(e.target.value);
            }}
            className="rounded-md border border-neutral-800 bg-[#101010] px-3 py-2 text-xs text-[#F5F5F5] focus:border-[#D4AF37] focus:outline-none"
            aria-label="Filter registered from"
          />
          <select
            value={sortDir}
            onChange={(e) => setSortDir(e.target.value)}
            className="rounded-md border border-neutral-800 bg-[#101010] px-3 py-2 text-xs text-[#F5F5F5] focus:border-[#D4AF37] focus:outline-none"
          >
            <option value="desc">Newest First</option>
            <option value="asc">Oldest First</option>
          </select>
        </div>

        {error ? (
          <ErrorState message={error} onRetry={fetchUsers} />
        ) : loading ? (
          <div className="space-y-2">
            {[1, 2, 3, 4, 5].map((i) => (
              <div key={i} className="h-12 animate-pulse rounded bg-neutral-900" />
            ))}
          </div>
        ) : users.length === 0 ? (
          <EmptyState title="No users found" message="Try adjusting your search or filter criteria." />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-neutral-800 text-[#A1A1AA]">
                  <th className="pb-3 pr-3 font-medium">User</th>
                  <th className="pb-3 pr-3 font-medium">Registered</th>
                  <th className="pb-3 pr-3 font-medium">Last Login</th>
                  <th className="pb-3 pr-3 font-medium">Status</th>
                  <th className="pb-3 pr-3 font-medium">Tier</th>
                  <th className="pb-3 pr-3 font-medium">Recordings</th>
                  <th className="pb-3 pr-3 font-medium">Duration</th>
                  <th className="pb-3 pr-3 font-medium">Pref. Res</th>
                  <th className="pb-3 pr-3 font-medium">Storage</th>
                  <th className="pb-3 text-right font-medium">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-neutral-800/60">
                {users.map((u) => (
                  <tr key={u.id} className="hover:bg-neutral-900/50">
                    <td className="py-3 pr-3">
                      <div className="font-medium text-[#F5F5F5]">{u.full_name}</div>
                      <div className="text-[11px] text-[#A1A1AA]">{u.email}</div>
                      <div className="text-[10px] text-neutral-600 font-mono">{u.id.slice(0, 8)}</div>
                    </td>
                    <td className="py-3 pr-3 text-[#A1A1AA] whitespace-nowrap">{fmtDateTime(u.created_at)}</td>
                    <td className="py-3 pr-3 text-[#A1A1AA] whitespace-nowrap">{fmtDateTime(u.last_login_at)}</td>
                    <td className="py-3 pr-3">
                      <StatusBadge status={u.status} />
                    </td>
                    <td className="py-3 pr-3">
                      <StatusBadge status={u.membership} />
                    </td>
                    <td className="py-3 pr-3 text-[#F5F5F5]">{u.total_recordings}</td>
                    <td className="py-3 pr-3 text-[#A1A1AA] whitespace-nowrap">
                      {fmtDuration(u.total_duration_seconds)}
                    </td>
                    <td className="py-3 pr-3 text-[#D4AF37] uppercase">{u.preferred_resolution || "—"}</td>
                    <td className="py-3 pr-3 text-[#A1A1AA] whitespace-nowrap">{fmtBytes(u.storage_bytes)}</td>
                    <td className="py-3 text-right whitespace-nowrap">
                      <div className="inline-flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => openUserDetail(u.id)}
                          className="rounded border border-neutral-800 bg-[#101010] p-1.5 text-[#A1A1AA] hover:border-[#D4AF37]/40 hover:text-[#D4AF37]"
                          title="View Details"
                        >
                          <Eye size={14} />
                        </button>
                        <button
                          type="button"
                          onClick={() => setConfirmTarget(u)}
                          className={`rounded border border-neutral-800 bg-[#101010] p-1.5 ${
                            u.status === "suspended"
                              ? "text-emerald-400 hover:border-emerald-500/40"
                              : "text-rose-400 hover:border-rose-500/40"
                          }`}
                          title={u.status === "suspended" ? "Reactivate User" : "Suspend User"}
                        >
                          {u.status === "suspended" ? <ShieldCheck size={14} /> : <ShieldAlert size={14} />}
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        <Pagination page={page} totalPages={totalPages} total={total} onPageChange={setPage} />
      </Panel>

      {/* User Detail Drawer/Modal */}
      {detailUser && (
        <div className="fixed inset-0 z-50 flex justify-end bg-black/75">
          <div className="h-full w-full max-w-2xl overflow-y-auto border-l border-neutral-800 bg-[#121212] p-6 shadow-2xl">
            <div className="flex items-center justify-between border-b border-neutral-800 pb-4">
              <div>
                <h3 className="text-base font-semibold text-[#F5F5F5]">
                  {detailLoading ? "Loading user..." : detailUser.user?.full_name}
                </h3>
                <p className="text-xs text-[#A1A1AA]">{detailUser.user?.email}</p>
              </div>
              <button
                type="button"
                onClick={() => setDetailUser(null)}
                className="rounded p-1.5 text-[#A1A1AA] hover:bg-neutral-800 hover:text-[#F5F5F5]"
              >
                <X size={18} />
              </button>
            </div>

            {detailLoading ? (
              <div className="mt-6 space-y-3">
                {[1, 2, 3].map((i) => (
                  <div key={i} className="h-20 animate-pulse rounded bg-neutral-900" />
                ))}
              </div>
            ) : (
              <div className="mt-5 space-y-6 text-xs">
                <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                  <div className="rounded border border-neutral-800 bg-[#171717] p-3">
                    <div className="text-[#A1A1AA]">Status</div>
                    <div className="mt-1"><StatusBadge status={detailUser.user.status} /></div>
                  </div>
                  <div className="rounded border border-neutral-800 bg-[#171717] p-3">
                    <div className="text-[#A1A1AA]">Membership</div>
                    <div className="mt-1"><StatusBadge status={detailUser.user.membership} /></div>
                  </div>
                  <div className="rounded border border-neutral-800 bg-[#171717] p-3">
                    <div className="text-[#A1A1AA]">Recordings</div>
                    <div className="mt-1 text-sm font-semibold text-[#F5F5F5]">
                      {detailUser.usage.total_recordings}
                    </div>
                  </div>
                  <div className="rounded border border-neutral-800 bg-[#171717] p-3">
                    <div className="text-[#A1A1AA]">Storage</div>
                    <div className="mt-1 text-sm font-semibold text-[#D4AF37]">
                      {fmtBytes(detailUser.usage.total_storage_bytes)}
                    </div>
                  </div>
                </div>

                <div>
                  <h4 className="mb-2 font-semibold text-[#D4AF37]">Recording History</h4>
                  {detailUser.recordings.length === 0 ? (
                    <p className="text-[#A1A1AA]">No recordings created.</p>
                  ) : (
                    <div className="max-h-56 overflow-y-auto rounded border border-neutral-800">
                      <table className="w-full text-left">
                        <thead className="bg-[#171717] text-[#A1A1AA]">
                          <tr>
                            <th className="p-2.5">Title</th>
                            <th className="p-2.5">Actual Dim</th>
                            <th className="p-2.5">Duration</th>
                            <th className="p-2.5">Size</th>
                            <th className="p-2.5">Created</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-neutral-800/70">
                          {detailUser.recordings.map((rec) => (
                            <tr key={rec.id}>
                              <td className="p-2.5 text-[#F5F5F5]">{rec.title}</td>
                              <td className="p-2.5 text-[#D4AF37]">
                                {rec.width}×{rec.height} ({rec.quality})
                              </td>
                              <td className="p-2.5 text-[#A1A1AA]">{fmtDuration(rec.duration_seconds)}</td>
                              <td className="p-2.5 text-[#A1A1AA]">{fmtBytes(rec.size_bytes)}</td>
                              <td className="p-2.5 text-[#A1A1AA]">{fmtDateTime(rec.created_at)}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}
                </div>

                <div>
                  <h4 className="mb-2 font-semibold text-[#D4AF37]">Subscriptions</h4>
                  {detailUser.subscriptions.length === 0 ? (
                    <p className="text-[#A1A1AA]">No subscription records.</p>
                  ) : (
                    <div className="space-y-2">
                      {detailUser.subscriptions.map((s) => (
                        <div key={s.id} className="flex items-center justify-between rounded border border-neutral-800 bg-[#171717] p-3">
                          <div>
                            <div className="font-medium text-[#F5F5F5]">
                              {s.plan_name} ({fmtCurrency(s.price_cents)} / {s.billing_cycle})
                            </div>
                            <div className="text-[#A1A1AA]">
                              Started {fmtDateTime(s.started_at)} · Expires {fmtDateTime(s.expires_at)}
                            </div>
                          </div>
                          <StatusBadge status={s.status} />
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                <div>
                  <h4 className="mb-2 font-semibold text-[#D4AF37]">Recent Login History</h4>
                  {detailUser.login_history.length === 0 ? (
                    <p className="text-[#A1A1AA]">No login history recorded.</p>
                  ) : (
                    <div className="max-h-44 overflow-y-auto rounded border border-neutral-800 divide-y divide-neutral-800/70">
                      {detailUser.login_history.map((lh) => (
                        <div key={lh.id} className="flex items-center justify-between p-2.5">
                          <div>
                            <span className={lh.success ? "text-emerald-400" : "text-rose-400"}>
                              {lh.success ? "Success" : "Failed"}
                            </span>{" "}
                            · <span className="text-[#A1A1AA]">{lh.ip_address || "Unknown IP"}</span>
                          </div>
                          <span className="text-[#A1A1AA]">{fmtDateTime(lh.created_at)}</span>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      <ConfirmModal
        open={!!confirmTarget}
        title={confirmTarget?.status === "suspended" ? "Reactivate User Account" : "Suspend User Account"}
        message={
          confirmTarget?.status === "suspended"
            ? `Are you sure you want to reactivate ${confirmTarget?.email}? They will be able to sign in again.`
            : `Are you sure you want to suspend ${confirmTarget?.email}? They will be immediately blocked from signing in.`
        }
        confirmLabel={confirmTarget?.status === "suspended" ? "Reactivate" : "Suspend"}
        danger={confirmTarget?.status !== "suspended"}
        loading={statusUpdating}
        onConfirm={handleStatusChange}
        onCancel={() => setConfirmTarget(null)}
      />
    </div>
  );
}
