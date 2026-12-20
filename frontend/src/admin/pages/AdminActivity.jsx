import { useCallback, useEffect, useMemo, useState } from "react";
import { Search } from "lucide-react";
import { Link, useSearchParams } from "react-router-dom";
import { adminApi, adminErrMsg } from "../adminApi";
import {
  EmptyState,
  ErrorState,
  fmtDateTime,
  Pagination,
  Panel,
  RefreshControl,
  StatusBadge,
} from "../components/AdminUI";

const EVENT_TYPES = [
  "user_registered",
  "user_login",
  "login_failed",
  "recording_created",
  "recording_renamed",
  "recording_downloaded",
  "recording_deleted",
];

export default function AdminActivity() {
  const [searchParams, setSearchParams] = useSearchParams();
  const queryString = searchParams.toString();
  const filters = useMemo(() => new URLSearchParams(queryString), [queryString]);
  const search = filters.get("search") || "";
  const eventType = filters.get("event_type") || "";
  const severity = filters.get("severity") || "";
  const userId = filters.get("user_id") || "";
  const startDate = filters.get("start_date") || "";
  const endDate = filters.get("end_date") || "";
  const page = Math.max(1, Number(filters.get("page") || 1));

  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [lastUpdated, setLastUpdated] = useState(null);
  const [refreshVersion, setRefreshVersion] = useState(0);

  const updateFilter = (key, value, resetPage = true) => {
    const next = new URLSearchParams(queryString);
    if (value) next.set(key, value);
    else next.delete(key);
    if (resetPage && key !== "page") next.delete("page");
    setSearchParams(next, { replace: true });
  };

  const fetchActivity = useCallback(async (signal) => {
    setLoading(true);
    setError("");
    const params = new URLSearchParams(queryString);
    try {
      const response = await adminApi.get("/admin/user-activity", {
        signal,
        params: {
          search: params.get("search") || undefined,
          event_type: params.get("event_type") || undefined,
          severity: params.get("severity") || undefined,
          user_id: params.get("user_id") || undefined,
          start_date: params.get("start_date") || undefined,
          end_date: params.get("end_date") || undefined,
          page: Math.max(1, Number(params.get("page") || 1)),
          page_size: 25,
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
    const timer = window.setTimeout(() => fetchActivity(controller.signal), 180);
    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [fetchActivity, refreshVersion]);

  const items = data?.items || [];

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h2 className="text-xl font-semibold tracking-tight text-[#F5F5F5]">User Activity Logs</h2>
          <p className="mt-1 text-sm text-[#A1A1AA]">Review recorded account and recording events. Administrator actions are listed separately.</p>
        </div>
        <RefreshControl
          onRefresh={() => setRefreshVersion((version) => version + 1)}
          loading={loading}
          lastUpdated={lastUpdated}
        />
      </div>

      <Panel title="Activity timeline" subtitle="Newest events first. Failed sign-ins are included only when the account is known.">
        <div className="mb-5 grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-7">
          <div className="relative sm:col-span-2">
            <Search size={15} className="absolute left-3 top-1/2 -translate-y-1/2 text-[#A1A1AA]" />
            <input
              type="search"
              value={search}
              onChange={(event) => updateFilter("search", event.target.value)}
              placeholder="Search user, email, or event"
              aria-label="Search activity"
              className="min-h-10 w-full rounded-md border border-neutral-800 bg-[#101010] py-2 pl-9 pr-3 text-sm text-[#F5F5F5] placeholder-neutral-600 focus:border-[#D4AF37] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#D4AF37]"
            />
          </div>
          <select
            value={eventType}
            onChange={(event) => updateFilter("event_type", event.target.value)}
            aria-label="Filter by event type"
            className="min-h-10 rounded-md border border-neutral-800 bg-[#101010] px-3 text-sm text-[#F5F5F5] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#D4AF37]"
          >
            <option value="">All event types</option>
            {EVENT_TYPES.map((type) => <option key={type} value={type}>{type.replace(/_/g, " ")}</option>)}
          </select>
          <select
            value={severity}
            onChange={(event) => updateFilter("severity", event.target.value)}
            aria-label="Filter by severity"
            className="min-h-10 rounded-md border border-neutral-800 bg-[#101010] px-3 text-sm text-[#F5F5F5] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#D4AF37]"
          >
            <option value="">All severities</option>
            <option value="info">Info</option>
            <option value="warning">Warning</option>
            <option value="critical">Critical</option>
          </select>
          <input
            type="text"
            value={userId}
            onChange={(event) => updateFilter("user_id", event.target.value)}
            placeholder="Optional user ID"
            aria-label="Filter by user ID"
            className="min-h-10 rounded-md border border-neutral-800 bg-[#101010] px-3 text-sm text-[#F5F5F5] placeholder-neutral-600 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#D4AF37]"
          />
          <input
            type="date"
            value={startDate}
            onChange={(event) => updateFilter("start_date", event.target.value)}
            aria-label="Activity from date"
            max={endDate || undefined}
            className="min-h-10 rounded-md border border-neutral-800 bg-[#101010] px-3 text-sm text-[#F5F5F5] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#D4AF37]"
          />
          <input
            type="date"
            value={endDate}
            onChange={(event) => updateFilter("end_date", event.target.value)}
            aria-label="Activity through date"
            min={startDate || undefined}
            className="min-h-10 rounded-md border border-neutral-800 bg-[#101010] px-3 text-sm text-[#F5F5F5] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#D4AF37]"
          />
        </div>

        {error ? (
          <ErrorState message={error} onRetry={() => setRefreshVersion((version) => version + 1)} />
        ) : loading ? (
          <div className="space-y-2" aria-label="Loading activity">
            {[1, 2, 3, 4, 5].map((row) => <div key={row} className="h-16 animate-pulse rounded bg-neutral-900" />)}
          </div>
        ) : items.length === 0 ? (
          <EmptyState title="No activity found" message="Try a different search or date range." />
        ) : (
          <>
            <ol className="divide-y divide-neutral-800/70" aria-label="Activity events">
              {items.map((item) => (
                <li key={item.id} className="flex flex-col gap-3 py-4 sm:flex-row sm:items-start sm:justify-between">
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      {item.severity && <StatusBadge status={item.severity} />}
                      <span className="text-sm font-medium capitalize text-[#D4AF37]">{item.event_type.replace(/_/g, " ")}</span>
                    </div>
                    <p className="mt-2 break-words text-sm text-[#F5F5F5]">{item.description}</p>
                    {(item.user_name || item.user_email) && (
                      <p className="mt-1 break-all text-xs text-[#A1A1AA]">
                        User:{" "}
                        {item.user_id ? (
                          <Link to={`/admin/users/${item.user_id}`} className="hover:text-[#D4AF37] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#D4AF37]">
                            {item.user_name || item.user_email}
                          </Link>
                        ) : item.user_name || item.user_email}
                        {item.user_name && item.user_email ? ` · ${item.user_email}` : ""}
                      </p>
                    )}
                  </div>
                  <time className="shrink-0 text-xs text-[#A1A1AA]">{fmtDateTime(item.created_at)}</time>
                </li>
              ))}
            </ol>
            <Pagination
              page={data.page}
              totalPages={data.total_pages}
              total={data.total}
              onPageChange={(nextPage) => updateFilter("page", String(nextPage), false)}
            />
          </>
        )}
      </Panel>
    </div>
  );
}
