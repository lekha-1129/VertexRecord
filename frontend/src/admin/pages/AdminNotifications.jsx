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

const CATEGORIES = ["user", "recording", "membership", "system", "administrator"];
const SEVERITIES = ["info", "warning", "critical"];

export default function AdminNotifications() {
  const [searchParams, setSearchParams] = useSearchParams();
  const queryString = searchParams.toString();
  const filters = useMemo(() => new URLSearchParams(queryString), [queryString]);
  const search = filters.get("search") || "";
  const category = filters.get("category") || "";
  const severity = filters.get("severity") || "";
  const unreadOnly = filters.get("unread_only") === "true";
  const page = Math.max(1, Number(filters.get("page") || 1));
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [lastUpdated, setLastUpdated] = useState(null);
  const [refreshVersion, setRefreshVersion] = useState(0);
  const [actionId, setActionId] = useState("");

  const updateFilter = (key, value) => {
    const next = new URLSearchParams(queryString);
    if (value) next.set(key, value);
    else next.delete(key);
    if (key !== "page") next.delete("page");
    setSearchParams(next, { replace: true });
  };

  const fetchNotifications = useCallback(async (signal) => {
    setLoading(true);
    setError("");
    const params = new URLSearchParams(queryString);
    try {
      const response = await adminApi.get("/admin/notifications", {
        signal,
        params: {
          search: params.get("search") || undefined,
          category: params.get("category") || undefined,
          severity: params.get("severity") || undefined,
          unread_only: params.get("unread_only") === "true",
          page: Math.max(1, Number(params.get("page") || 1)),
          page_size: 25,
        },
      });
      setData(response.data);
      setLastUpdated(new Date().toISOString());
    } catch (requestError) {
      if (!signal?.aborted) setError(adminErrMsg(requestError));
    } finally {
      if (!signal?.aborted) setLoading(false);
    }
  }, [queryString]);

  useEffect(() => {
    const controller = new AbortController();
    const timer = window.setTimeout(() => fetchNotifications(controller.signal), 120);
    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [fetchNotifications, refreshVersion]);

  const markRead = async (id) => {
    setActionId(id);
    setError("");
    try {
      await adminApi.patch(`/admin/notifications/${id}/read`);
      setData((current) => current && ({
        ...current,
        items: unreadOnly
          ? current.items.filter((item) => item.id !== id)
          : current.items.map((item) => item.id === id ? { ...item, is_read: true } : item),
        total: unreadOnly ? Math.max(0, current.total - 1) : current.total,
        unread_count: Math.max(0, current.unread_count - 1),
      }));
    } catch (requestError) {
      setError(adminErrMsg(requestError));
    } finally {
      setActionId("");
    }
  };

  const markAllRead = async () => {
    setActionId("all");
    setError("");
    try {
      await adminApi.post("/admin/notifications/read-all");
      setData((current) => current && ({
        ...current,
        items: unreadOnly ? [] : current.items.map((item) => ({ ...item, is_read: true })),
        total: unreadOnly ? 0 : current.total,
        unread_count: 0,
      }));
    } catch (requestError) {
      setError(adminErrMsg(requestError));
    } finally {
      setActionId("");
    }
  };

  const items = data?.items || [];
  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h2 className="text-xl font-semibold tracking-tight text-[#F5F5F5]">Notification History</h2>
          <p className="mt-1 text-sm text-[#A1A1AA]">
            Persisted administrator notifications from supported platform events.
            {data ? ` ${data.unread_count} unread.` : ""}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-3">
          <button
            type="button"
            onClick={markAllRead}
            disabled={!data?.unread_count || actionId === "all" || loading}
            className="min-h-10 rounded-md border border-neutral-800 bg-[#101010] px-3 text-xs font-medium text-[#D4AF37] hover:border-[#D4AF37]/50 disabled:cursor-not-allowed disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#D4AF37]"
          >
            Mark all as read
          </button>
          <RefreshControl
            onRefresh={() => setRefreshVersion((version) => version + 1)}
            loading={loading}
            lastUpdated={lastUpdated}
          />
        </div>
      </div>

      <Panel title="Administrator notifications" subtitle="Each administrator has independent read status.">
        <div className="mb-5 grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
          <div className="relative sm:col-span-2">
            <Search size={15} className="absolute left-3 top-1/2 -translate-y-1/2 text-[#A1A1AA]" />
            <input
              type="search"
              value={search}
              onChange={(event) => updateFilter("search", event.target.value)}
              placeholder="Search title or notification details"
              aria-label="Search notifications"
              className="min-h-10 w-full rounded-md border border-neutral-800 bg-[#101010] py-2 pl-9 pr-3 text-sm text-[#F5F5F5] placeholder-neutral-600 focus:border-[#D4AF37] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#D4AF37]"
            />
          </div>
          <label className="sr-only" htmlFor="notification-category">Filter by category</label>
          <select
            id="notification-category"
            value={category}
            onChange={(event) => updateFilter("category", event.target.value)}
            className="min-h-10 rounded-md border border-neutral-800 bg-[#101010] px-3 text-sm text-[#F5F5F5] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#D4AF37]"
          >
            <option value="">All categories</option>
            {CATEGORIES.map((item) => <option key={item} value={item}>{item}</option>)}
          </select>
          <label className="sr-only" htmlFor="notification-severity">Filter by severity</label>
          <select
            id="notification-severity"
            value={severity}
            onChange={(event) => updateFilter("severity", event.target.value)}
            className="min-h-10 rounded-md border border-neutral-800 bg-[#101010] px-3 text-sm text-[#F5F5F5] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#D4AF37]"
          >
            <option value="">All severities</option>
            {SEVERITIES.map((item) => <option key={item} value={item}>{item}</option>)}
          </select>
          <label className="flex min-h-10 items-center gap-2 text-sm text-[#A1A1AA]">
            <input
              type="checkbox"
              checked={unreadOnly}
              onChange={(event) => updateFilter("unread_only", event.target.checked ? "true" : "")}
              className="h-4 w-4 accent-[#D4AF37] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#D4AF37]"
            />
            Unread only
          </label>
        </div>

        {error ? (
          <ErrorState message={error} onRetry={() => setRefreshVersion((version) => version + 1)} />
        ) : loading ? (
          <div className="space-y-2" aria-label="Loading notifications">
            {[1, 2, 3].map((row) => <div key={row} className="h-20 animate-pulse rounded bg-neutral-900" />)}
          </div>
        ) : items.length === 0 ? (
          <EmptyState title="No notifications found" message="Notifications are created from supported, persisted platform events." />
        ) : (
          <>
            <ol className="divide-y divide-neutral-800/70" aria-label="Notification history">
              {items.map((item) => (
                <li key={item.id} className={`flex flex-col gap-3 py-4 sm:flex-row sm:items-start sm:justify-between ${item.is_read ? "opacity-75" : ""}`}>
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-xs font-semibold capitalize text-[#D4AF37]">{item.category}</span>
                      <StatusBadge status={item.severity} />
                      {!item.is_read && <span className="rounded border border-[#D4AF37]/40 px-1.5 py-0.5 text-[10px] text-[#D4AF37]">Unread</span>}
                    </div>
                    <h3 className="mt-1 text-sm font-semibold text-[#F5F5F5]">{item.title}</h3>
                    <p className="mt-1 break-words text-sm text-[#A1A1AA]">{item.message}</p>
                    <div className="mt-2 flex flex-wrap items-center gap-4">
                      {item.href && (
                        <Link to={item.href} className="text-xs text-[#D4AF37] hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#D4AF37]">
                          View related module
                        </Link>
                      )}
                      {!item.is_read && (
                        <button
                          type="button"
                          disabled={actionId === item.id}
                          onClick={() => markRead(item.id)}
                          className="text-xs text-[#A1A1AA] hover:text-[#F5F5F5] disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#D4AF37]"
                        >
                          Mark as read
                        </button>
                      )}
                    </div>
                  </div>
                  <time className="shrink-0 text-xs text-[#A1A1AA]">{fmtDateTime(item.created_at)}</time>
                </li>
              ))}
            </ol>
            <Pagination
              page={data.page}
              totalPages={data.total_pages}
              total={data.total}
              onPageChange={(nextPage) => updateFilter("page", String(nextPage))}
            />
          </>
        )}
      </Panel>
    </div>
  );
}
