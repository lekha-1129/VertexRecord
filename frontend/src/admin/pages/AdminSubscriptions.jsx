import { useCallback, useEffect, useMemo, useState } from "react";
import { Link, useLocation, useSearchParams } from "react-router-dom";
import { Crown, Search, Users } from "lucide-react";
import toast from "react-hot-toast";
import { adminApi, adminErrMsg, downloadAdminCsv } from "../adminApi";
import {
  EmptyState,
  ErrorState,
  ExportButton,
  fmtBytes,
  fmtDateTime,
  fmtDuration,
  fmtNumber,
  Pagination,
  Panel,
  RefreshControl,
  StatCard,
  StatusBadge,
} from "../components/AdminUI";

export default function AdminSubscriptions() {
  const [searchParams, setSearchParams] = useSearchParams();
  const location = useLocation();
  const queryString = searchParams.toString();
  const filters = useMemo(() => new URLSearchParams(queryString), [queryString]);
  const search = filters.get("search") || "";
  const status = filters.get("status") || "";
  const planCode = filters.get("plan_code") || "";
  const sortBy = filters.get("sort_by") || "created_at";
  const sortDir = filters.get("sort_dir") || "desc";
  const page = Math.max(1, Number(filters.get("page") || 1));

  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [lastUpdated, setLastUpdated] = useState(null);
  const [refreshVersion, setRefreshVersion] = useState(0);
  const [exporting, setExporting] = useState(false);

  const updateFilter = (key, value, resetPage = true) => {
    const next = new URLSearchParams(queryString);
    if (value) next.set(key, value);
    else next.delete(key);
    if (resetPage && key !== "page") next.delete("page");
    setSearchParams(next, { replace: true });
  };

  const fetchSubscriptions = useCallback(async (signal) => {
    setLoading(true);
    setError("");
    const params = new URLSearchParams(queryString);
    try {
      const response = await adminApi.get("/admin/subscriptions", {
        signal,
        params: {
          search: params.get("search") || undefined,
          status: params.get("status") || undefined,
          plan_code: params.get("plan_code") || undefined,
          sort_by: params.get("sort_by") || "created_at",
          sort_dir: params.get("sort_dir") || "desc",
          page: Math.max(1, Number(params.get("page") || 1)),
          page_size: 15,
        },
      });
      setData(response.data);
      setLastUpdated(new Date().toISOString());
    } catch (err) {
      if (!signal?.aborted) setError(adminErrMsg(err));
    } finally {
      if (!signal?.aborted) setLoading(false);
    }
  }, [queryString]);

  useEffect(() => {
    const controller = new AbortController();
    const timer = window.setTimeout(() => fetchSubscriptions(controller.signal), 180);
    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [fetchSubscriptions, refreshVersion]);

  const handleExport = async () => {
    setExporting(true);
    try {
      await downloadAdminCsv(
        "/admin/export/subscriptions",
        {
          search: search || undefined,
          status: status || undefined,
          plan_code: planCode || undefined,
        },
        "vertexrecord_subscriptions.csv"
      );
      toast.success("Premium members CSV exported");
    } catch (err) {
      toast.error(adminErrMsg(err));
    } finally {
      setExporting(false);
    }
  };

  const items = data?.items || [];
  const summary = data?.status_summary || {};
  const members = data?.member_summary || {};
  const plans = data?.plan_distribution || [];
  const returnTo = `${location.pathname}${location.search}`;

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h2 className="text-xl font-semibold tracking-tight text-[#F5F5F5]">Premium Members</h2>
          <p className="mt-1 text-sm text-[#A1A1AA]">Review membership status, renewal dates, and recording usage.</p>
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

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard title="Premium Members" value={fmtNumber(members.total_members)} subtitle="Unique users with subscription records" loading={loading} icon={Users} />
        <StatCard title="Active Memberships" value={fmtNumber(summary.active)} subtitle="Subscription records marked active" loading={loading} icon={Crown} highlight />
        <StatCard title="Expired Memberships" value={fmtNumber(summary.expired)} subtitle="Subscription records marked expired" loading={loading} />
        <StatCard title="Cancelled Memberships" value={fmtNumber(summary.cancelled)} subtitle="Subscription records marked cancelled" loading={loading} />
      </div>

      {plans.length > 0 && (
        <Panel title="Plans" subtitle="Distribution across configured subscription plans">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
            {plans.map((plan) => (
              <div key={plan.code} className="rounded-md border border-neutral-800 bg-[#101010] p-4">
                <div className="text-sm font-medium text-[#F5F5F5]">{plan.name}</div>
                <div className="mt-1 text-xl font-semibold text-[#D4AF37]">{fmtNumber(plan.count)}</div>
                <div className="mt-1 text-xs capitalize text-[#A1A1AA]">{plan.billing_cycle}</div>
              </div>
            ))}
          </div>
        </Panel>
      )}

      <Panel title="Membership directory" subtitle="Payment transactions and financial reporting are available under Revenue & Payments.">
        <div className="mb-5 grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-6">
          <div className="relative sm:col-span-2">
            <Search size={15} className="absolute left-3 top-1/2 -translate-y-1/2 text-[#A1A1AA]" />
            <input
              type="search"
              value={search}
              onChange={(event) => updateFilter("search", event.target.value)}
              placeholder="Search member name or email"
              aria-label="Search premium members by name or email"
              className="min-h-10 w-full rounded-md border border-neutral-800 bg-[#101010] py-2 pl-9 pr-3 text-sm text-[#F5F5F5] placeholder-neutral-600 focus:border-[#D4AF37] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#D4AF37]"
            />
          </div>
          <select
            value={status}
            onChange={(event) => updateFilter("status", event.target.value)}
            aria-label="Filter by membership status"
            className="min-h-10 rounded-md border border-neutral-800 bg-[#101010] px-3 text-sm text-[#F5F5F5] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#D4AF37]"
          >
            <option value="">All statuses</option>
            <option value="active">Active</option>
            <option value="pending">Pending</option>
            <option value="cancelled">Cancelled</option>
            <option value="expired">Expired</option>
          </select>
          <select
            value={planCode}
            onChange={(event) => updateFilter("plan_code", event.target.value)}
            aria-label="Filter by plan"
            className="min-h-10 rounded-md border border-neutral-800 bg-[#101010] px-3 text-sm text-[#F5F5F5] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#D4AF37]"
          >
            <option value="">All plans</option>
            {plans.map((plan) => <option key={plan.code} value={plan.code}>{plan.name}</option>)}
          </select>
          <select
            value={sortBy}
            onChange={(event) => updateFilter("sort_by", event.target.value)}
            aria-label="Sort memberships by"
            className="min-h-10 rounded-md border border-neutral-800 bg-[#101010] px-3 text-sm text-[#F5F5F5] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#D4AF37]"
          >
            <option value="created_at">Created date</option>
            <option value="started_at">Start date</option>
            <option value="expires_at">Expiry date</option>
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
          <div className="space-y-2" aria-label="Loading memberships">
            {[1, 2, 3, 4].map((row) => <div key={row} className="h-14 animate-pulse rounded bg-neutral-900" />)}
          </div>
        ) : items.length === 0 ? (
          <EmptyState title="No memberships found" message="Try a different search or clear one or more filters." />
        ) : (
          <>
            <div className="hidden overflow-x-auto md:block">
              <table className="w-full min-w-[900px] text-left text-sm">
                <thead>
                  <tr className="border-b border-neutral-800 text-[#A1A1AA]">
                    <th scope="col" className="pb-3 pr-4 font-medium">Member</th>
                    <th scope="col" className="pb-3 pr-4 font-medium">Plan</th>
                    <th scope="col" className="pb-3 pr-4 font-medium">Membership</th>
                    <th scope="col" className="pb-3 pr-4 font-medium">Recording usage</th>
                    <th scope="col" className="pb-3 pr-4 font-medium">Started</th>
                    <th scope="col" className="pb-3 pr-4 font-medium">Expires</th>
                    <th scope="col" className="pb-3 font-medium">Auto-renew</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-neutral-800/60">
                  {items.map((subscription) => (
                    <tr key={subscription.id} className="hover:bg-neutral-900/50">
                      <td className="py-3 pr-4">
                        <Link to={`/admin/users/${subscription.user_id}`} state={{ returnTo }} className="font-medium text-[#F5F5F5] hover:text-[#D4AF37] focus-visible:outline-none focus-visible:underline">
                          {subscription.user_name}
                        </Link>
                        <div className="text-xs text-[#A1A1AA]">{subscription.email}</div>
                      </td>
                      <td className="py-3 pr-4">
                        <div className="text-[#F5F5F5]">{subscription.plan_name}</div>
                        <div className="text-xs capitalize text-[#A1A1AA]">{subscription.billing_cycle}</div>
                      </td>
                      <td className="py-3 pr-4"><StatusBadge status={subscription.subscription_status} /></td>
                      <td className="py-3 pr-4 text-xs text-[#A1A1AA]">
                        <div>{subscription.recording_usage.recordings} recordings</div>
                        <div>{fmtDuration(subscription.recording_usage.duration_seconds)} · {fmtBytes(subscription.recording_usage.storage_bytes)}</div>
                      </td>
                      <td className="whitespace-nowrap py-3 pr-4 text-[#A1A1AA]">{fmtDateTime(subscription.started_at)}</td>
                      <td className="whitespace-nowrap py-3 pr-4 text-[#A1A1AA]">{fmtDateTime(subscription.expires_at)}</td>
                      <td className="py-3 text-[#A1A1AA]">{subscription.auto_renew ? "On" : "Off"}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <div className="space-y-3 md:hidden">
              {items.map((subscription) => (
                <article key={subscription.id} className="rounded-md border border-neutral-800 bg-[#101010] p-4">
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="min-w-0">
                      <Link to={`/admin/users/${subscription.user_id}`} state={{ returnTo }} className="font-medium text-[#F5F5F5] hover:text-[#D4AF37] focus-visible:outline-none focus-visible:underline">
                        {subscription.user_name}
                      </Link>
                      <p className="break-all text-xs text-[#A1A1AA]">{subscription.email}</p>
                    </div>
                    <StatusBadge status={subscription.subscription_status} />
                  </div>
                  <p className="mt-3 text-sm text-[#F5F5F5]">{subscription.plan_name} · <span className="capitalize">{subscription.billing_cycle}</span></p>
                  <p className="mt-1 text-xs text-[#A1A1AA]">
                    {fmtDateTime(subscription.started_at)} — {fmtDateTime(subscription.expires_at)}
                  </p>
                  <p className="mt-2 text-xs text-[#A1A1AA]">
                    {subscription.recording_usage.recordings} recordings · {fmtBytes(subscription.recording_usage.storage_bytes)} · auto-renew {subscription.auto_renew ? "on" : "off"}
                  </p>
                </article>
              ))}
            </div>
          </>
        )}

        <Pagination
          page={data?.page || 1}
          totalPages={data?.total_pages || 1}
          total={data?.total || 0}
          onPageChange={(nextPage) => updateFilter("page", String(nextPage), false)}
        />
      </Panel>
    </div>
  );
}
