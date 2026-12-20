import { useCallback, useEffect, useMemo, useState } from "react";
import { Link, useLocation, useSearchParams } from "react-router-dom";
import { Eye, Search, ShieldAlert, ShieldCheck } from "lucide-react";
import toast from "react-hot-toast";
import { adminApi, adminErrMsg, downloadAdminCsv } from "../adminApi";
import {
  ConfirmModal,
  EmptyState,
  ErrorState,
  ExportButton,
  fmtBytes,
  fmtDateTime,
  fmtDuration,
  Pagination,
  Panel,
  RefreshControl,
  StatCard,
  StatusBadge,
} from "../components/AdminUI";

export default function AdminUsers() {
  const [searchParams, setSearchParams] = useSearchParams();
  const location = useLocation();
  const queryString = searchParams.toString();
  const filters = useMemo(() => new URLSearchParams(queryString), [queryString]);
  const search = filters.get("search") || "";
  const membership = filters.get("membership") || "";
  const status = filters.get("status") || "";
  const sortBy = filters.get("sort_by") || "created_at";
  const sortDir = filters.get("sort_dir") || "desc";
  const page = Math.max(1, Number(filters.get("page") || 1));

  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [lastUpdated, setLastUpdated] = useState(null);
  const [refreshVersion, setRefreshVersion] = useState(0);
  const [exporting, setExporting] = useState(false);
  const [confirmTarget, setConfirmTarget] = useState(null);
  const [statusUpdating, setStatusUpdating] = useState(false);

  const updateFilter = (key, value, resetPage = true) => {
    const next = new URLSearchParams(queryString);
    if (value) next.set(key, value);
    else next.delete(key);
    if (resetPage && key !== "page") next.delete("page");
    setSearchParams(next, { replace: true });
  };

  const fetchUsers = useCallback(async (signal) => {
    setLoading(true);
    setError("");
    const params = new URLSearchParams(queryString);
    try {
      const res = await adminApi.get("/admin/users", {
        signal,
        params: {
          search: params.get("search") || undefined,
          membership: params.get("membership") || undefined,
          status: params.get("status") || undefined,
          sort_by: params.get("sort_by") || "created_at",
          sort_dir: params.get("sort_dir") || "desc",
          page: Math.max(1, Number(params.get("page") || 1)),
          page_size: 15,
        },
      });
      setData(res.data);
      setLastUpdated(new Date().toISOString());
    } catch (err) {
      if (!signal?.aborted) setError(adminErrMsg(err));
    } finally {
      if (!signal?.aborted) setLoading(false);
    }
  }, [queryString]);

  useEffect(() => {
    const controller = new AbortController();
    const timer = window.setTimeout(() => fetchUsers(controller.signal), 180);
    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [fetchUsers, refreshVersion]);

  const changeStatus = async () => {
    if (!confirmTarget) return;
    setStatusUpdating(true);
    const nextStatus = confirmTarget.status === "suspended" ? "active" : "suspended";
    try {
      await adminApi.patch(`/admin/users/${confirmTarget.id}/status`, { status: nextStatus });
      toast.success(`User ${nextStatus === "suspended" ? "suspended" : "reactivated"}`);
      setConfirmTarget(null);
      setRefreshVersion((version) => version + 1);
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
        {
          search: search || undefined,
          membership: membership || undefined,
          status: status || undefined,
        },
        "vertexrecord_users.csv"
      );
      toast.success("Users CSV exported");
    } catch (err) {
      toast.error(adminErrMsg(err));
    } finally {
      setExporting(false);
    }
  };

  const items = data?.items || [];
  const summary = data?.status_summary || {};
  const total = data?.total || 0;
  const totalPages = data?.total_pages || 1;
  const returnTo = `${location.pathname}${location.search}`;

  const userActions = (user) => (
    <div className="flex items-center gap-2">
      <Link
        to={`/admin/users/${user.id}`}
        state={{ returnTo }}
        aria-label={`View details for ${user.full_name}`}
        title="View details"
        className="inline-flex min-h-10 items-center justify-center gap-2 rounded-md border border-neutral-800 bg-[#101010] px-3 text-xs text-[#A1A1AA] hover:border-[#D4AF37]/40 hover:text-[#D4AF37] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#D4AF37]"
      >
        <Eye size={14} />
        <span className="md:hidden">Details</span>
      </Link>
      <button
        type="button"
        onClick={() => setConfirmTarget(user)}
        aria-label={user.status === "suspended" ? `Reactivate ${user.full_name}` : `Suspend ${user.full_name}`}
        title={user.status === "suspended" ? "Reactivate user" : "Suspend user"}
        className={`inline-flex min-h-10 items-center justify-center gap-2 rounded-md border border-neutral-800 bg-[#101010] px-3 text-xs focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#D4AF37] ${
          user.status === "suspended"
            ? "text-emerald-400 hover:border-emerald-500/40"
            : "text-rose-400 hover:border-rose-500/40"
        }`}
      >
        {user.status === "suspended" ? <ShieldCheck size={14} /> : <ShieldAlert size={14} />}
        <span className="md:hidden">{user.status === "suspended" ? "Reactivate" : "Suspend"}</span>
      </button>
    </div>
  );

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h2 className="text-xl font-semibold tracking-tight text-[#F5F5F5]">Registered Users</h2>
          <p className="mt-1 text-sm text-[#A1A1AA]">Search accounts, review platform usage, and manage access.</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <RefreshControl
            onRefresh={() => setRefreshVersion((version) => version + 1)}
            loading={loading}
            lastUpdated={lastUpdated}
          />
          <ExportButton onClick={handleExport} loading={exporting} />
        </div>
      </div>

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-5">
        <StatCard title="Registered Users" value={summary.total_registered ?? "—"} subtitle="All registered accounts" loading={loading} />
        <StatCard title="Active Accounts" value={summary.active_accounts ?? "—"} subtitle="Can sign in; not a recent-activity count" loading={loading} />
        <StatCard title={`Inactive · ${summary.inactive_after_days || 30}+ days`} value={summary.inactive_users ?? "—"} subtitle="Active accounts with no recent activity" loading={loading} />
        <StatCard title="Suspended Accounts" value={summary.suspended_accounts ?? "—"} subtitle="Access blocked by an administrator" loading={loading} />
        <StatCard
          title="Recently Active"
          value={summary.recently_active ?? "—"}
          subtitle={`Activity within the last ${summary.active_window_minutes || 15} minutes`}
          loading={loading}
          highlight
        />
      </div>

      <Panel title="User Directory" subtitle="Account status and membership are independent of recent activity. Search also matches a user ID.">
        <div className="mb-5 grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-6">
          <div className="relative sm:col-span-2 xl:col-span-2">
            <Search size={15} className="absolute left-3 top-1/2 -translate-y-1/2 text-[#A1A1AA]" />
            <input
              type="search"
              value={search}
              onChange={(event) => updateFilter("search", event.target.value)}
              placeholder="Search name, email, or user ID"
              aria-label="Search users by name, email, or user ID"
              className="min-h-10 w-full rounded-md border border-neutral-800 bg-[#101010] py-2 pl-9 pr-3 text-sm text-[#F5F5F5] placeholder-neutral-600 focus:border-[#D4AF37] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#D4AF37]"
            />
          </div>
          <select
            value={membership}
            onChange={(event) => updateFilter("membership", event.target.value)}
            aria-label="Filter by membership"
            className="min-h-10 rounded-md border border-neutral-800 bg-[#101010] px-3 text-sm text-[#F5F5F5] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#D4AF37]"
          >
            <option value="">All memberships</option>
            <option value="free">Free</option>
            <option value="premium">Premium</option>
          </select>
          <select
            value={status}
            onChange={(event) => updateFilter("status", event.target.value)}
            aria-label="Filter by account status"
            className="min-h-10 rounded-md border border-neutral-800 bg-[#101010] px-3 text-sm text-[#F5F5F5] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#D4AF37]"
          >
            <option value="">All account statuses</option>
            <option value="active">Active</option>
            <option value="suspended">Suspended</option>
          </select>
          <select
            value={sortBy}
            onChange={(event) => updateFilter("sort_by", event.target.value)}
            aria-label="Sort users by"
            className="min-h-10 rounded-md border border-neutral-800 bg-[#101010] px-3 text-sm text-[#F5F5F5] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#D4AF37]"
          >
            <option value="created_at">Registration date</option>
            <option value="last_login_at">Last login</option>
          </select>
          <select
            value={sortDir}
            onChange={(event) => updateFilter("sort_dir", event.target.value)}
            aria-label="Sort direction"
            className="min-h-10 rounded-md border border-neutral-800 bg-[#101010] px-3 text-sm text-[#F5F5F5] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#D4AF37]"
          >
            <option value="desc">Newest first</option>
            <option value="asc">Oldest first</option>
          </select>
        </div>

        {error ? (
          <ErrorState message={error} onRetry={() => setRefreshVersion((version) => version + 1)} />
        ) : loading ? (
          <div className="space-y-2" aria-label="Loading users">
            {[1, 2, 3, 4].map((row) => <div key={row} className="h-14 animate-pulse rounded bg-neutral-900" />)}
          </div>
        ) : items.length === 0 ? (
          <EmptyState title="No users found" message="Try a different search or clear one or more filters." />
        ) : (
          <>
            <div className="hidden overflow-x-auto md:block">
              <table className="w-full min-w-[780px] text-left text-sm">
                <thead>
                  <tr className="border-b border-neutral-800 text-[#A1A1AA]">
                    <th scope="col" className="pb-3 pr-4 font-medium">User</th>
                    <th scope="col" className="pb-3 pr-4 font-medium">Status</th>
                    <th scope="col" className="pb-3 pr-4 font-medium">Membership</th>
                    <th scope="col" className="pb-3 pr-4 font-medium">Registered</th>
                    <th scope="col" className="pb-3 pr-4 font-medium">Last login</th>
                    <th scope="col" className="pb-3 pr-4 font-medium">Usage</th>
                    <th scope="col" className="pb-3 text-right font-medium">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-neutral-800/60">
                  {items.map((user) => (
                    <tr key={user.id} className="hover:bg-neutral-900/50">
                      <td className="py-3 pr-4">
                        <Link to={`/admin/users/${user.id}`} state={{ returnTo }} className="font-medium text-[#F5F5F5] hover:text-[#D4AF37] focus-visible:outline-none focus-visible:underline">
                          {user.full_name}
                        </Link>
                        <div className="text-xs text-[#A1A1AA]">{user.email}</div>
                        <div className="font-mono text-[10px] text-neutral-500">{user.id}</div>
                      </td>
                      <td className="py-3 pr-4"><StatusBadge status={user.status} /></td>
                      <td className="py-3 pr-4"><StatusBadge status={user.membership} /></td>
                      <td className="whitespace-nowrap py-3 pr-4 text-[#A1A1AA]">{fmtDateTime(user.created_at)}</td>
                      <td className="whitespace-nowrap py-3 pr-4 text-[#A1A1AA]">{fmtDateTime(user.last_login_at)}</td>
                      <td className="py-3 pr-4 text-xs text-[#A1A1AA]">
                        <div>{user.total_recordings} recordings · {fmtDuration(user.total_duration_seconds)}</div>
                        <div>{fmtBytes(user.storage_bytes)}</div>
                      </td>
                      <td className="py-3 text-right">{userActions(user)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <div className="space-y-3 md:hidden">
              {items.map((user) => (
                <article key={user.id} className="rounded-md border border-neutral-800 bg-[#101010] p-4">
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <Link to={`/admin/users/${user.id}`} state={{ returnTo }} className="font-semibold text-[#F5F5F5] hover:text-[#D4AF37] focus-visible:outline-none focus-visible:underline">
                        {user.full_name}
                      </Link>
                      <p className="break-all text-xs text-[#A1A1AA]">{user.email}</p>
                    </div>
                    <StatusBadge status={user.status} />
                  </div>
                  <div className="mt-3 flex flex-wrap gap-2">
                    <StatusBadge status={user.membership} />
                    <span className="text-xs text-[#A1A1AA]">{user.total_recordings} recordings</span>
                    <span className="text-xs text-[#A1A1AA]">{fmtBytes(user.storage_bytes)}</span>
                  </div>
                  <p className="mt-3 text-xs text-[#A1A1AA]">Registered {fmtDateTime(user.created_at)}</p>
                  <div className="mt-3">{userActions(user)}</div>
                </article>
              ))}
            </div>
          </>
        )}

        <Pagination
          page={page}
          totalPages={totalPages}
          total={total}
          onPageChange={(nextPage) => updateFilter("page", String(nextPage), false)}
        />
      </Panel>

      <ConfirmModal
        open={!!confirmTarget}
        title={confirmTarget?.status === "suspended" ? "Reactivate user account?" : "Suspend user account?"}
        message={
          confirmTarget?.status === "suspended"
            ? `Reactivate ${confirmTarget?.email}? They will be able to sign in again.`
            : `Suspend ${confirmTarget?.email}? They will be blocked from signing in.`
        }
        confirmLabel={confirmTarget?.status === "suspended" ? "Reactivate account" : "Suspend account"}
        danger={confirmTarget?.status !== "suspended"}
        loading={statusUpdating}
        onConfirm={changeStatus}
        onCancel={() => setConfirmTarget(null)}
      />
    </div>
  );
}
