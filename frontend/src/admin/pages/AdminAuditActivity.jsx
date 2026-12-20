import { useCallback, useEffect, useMemo, useState } from "react";
import { Search } from "lucide-react";
import { useSearchParams } from "react-router-dom";
import { adminApi, adminErrMsg } from "../adminApi";
import {
  EmptyState,
  ErrorState,
  fmtDateTime,
  Pagination,
  Panel,
  RefreshControl,
} from "../components/AdminUI";

export default function AdminAuditActivity() {
  const [searchParams, setSearchParams] = useSearchParams();
  const queryString = searchParams.toString();
  const filters = useMemo(() => new URLSearchParams(queryString), [queryString]);
  const search = filters.get("search") || "";
  const startDate = filters.get("start_date") || "";
  const endDate = filters.get("end_date") || "";
  const page = Math.max(1, Number(filters.get("page") || 1));
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [lastUpdated, setLastUpdated] = useState(null);
  const [refreshVersion, setRefreshVersion] = useState(0);

  const updateFilter = (key, value) => {
    const next = new URLSearchParams(queryString);
    if (value) next.set(key, value);
    else next.delete(key);
    if (key !== "page") next.delete("page");
    setSearchParams(next, { replace: true });
  };

  const fetchActivity = useCallback(async (signal) => {
    setLoading(true);
    setError("");
    const params = new URLSearchParams(queryString);
    try {
      const response = await adminApi.get("/admin/admin-activity", {
        signal,
        params: {
          search: params.get("search") || undefined,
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
    const timer = window.setTimeout(() => fetchActivity(controller.signal), 150);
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
          <h2 className="text-xl font-semibold tracking-tight text-[#F5F5F5]">Administrator Activity</h2>
          <p className="mt-1 text-sm text-[#A1A1AA]">
            A read-only audit trail of administrative actions, separate from user activity.
          </p>
        </div>
        <RefreshControl
          onRefresh={() => setRefreshVersion((version) => version + 1)}
          loading={loading}
          lastUpdated={lastUpdated}
        />
      </div>

      <Panel title="Administrator audit trail" subtitle="Newest actions first. Sensitive activation tokens and passwords are never recorded.">
        <div className="mb-5 grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <div className="relative sm:col-span-2">
            <Search size={15} className="absolute left-3 top-1/2 -translate-y-1/2 text-[#A1A1AA]" />
            <input
              type="search"
              value={search}
              onChange={(event) => updateFilter("search", event.target.value)}
              placeholder="Search action, administrator, or details"
              aria-label="Search administrator activity"
              className="min-h-10 w-full rounded-md border border-neutral-800 bg-[#101010] py-2 pl-9 pr-3 text-sm text-[#F5F5F5] placeholder-neutral-600 focus:border-[#D4AF37] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#D4AF37]"
            />
          </div>
          <input
            type="date"
            value={startDate}
            onChange={(event) => updateFilter("start_date", event.target.value)}
            aria-label="Administrator activity from date"
            max={endDate || undefined}
            className="min-h-10 rounded-md border border-neutral-800 bg-[#101010] px-3 text-sm text-[#F5F5F5] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#D4AF37]"
          />
          <input
            type="date"
            value={endDate}
            onChange={(event) => updateFilter("end_date", event.target.value)}
            aria-label="Administrator activity through date"
            min={startDate || undefined}
            className="min-h-10 rounded-md border border-neutral-800 bg-[#101010] px-3 text-sm text-[#F5F5F5] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#D4AF37]"
          />
        </div>

        {error ? (
          <ErrorState message={error} onRetry={() => setRefreshVersion((version) => version + 1)} />
        ) : loading ? (
          <div className="space-y-2" aria-label="Loading administrator activity">
            {[1, 2, 3, 4].map((row) => <div key={row} className="h-16 animate-pulse rounded bg-neutral-900" />)}
          </div>
        ) : items.length === 0 ? (
          <EmptyState title="No administrator actions found" message="Try a different search or date range." />
        ) : (
          <>
            <ol className="divide-y divide-neutral-800/70" aria-label="Administrator audit events">
              {items.map((item) => (
                <li key={item.id} className="flex flex-col gap-3 py-4 sm:flex-row sm:items-start sm:justify-between">
                  <div className="min-w-0">
                    <p className="text-sm font-semibold capitalize text-[#D4AF37]">
                      {item.action.replace(/_/g, " ")}
                    </p>
                    <p className="mt-1 break-words text-sm text-[#F5F5F5]">{item.details || "No details recorded."}</p>
                    <p className="mt-1 break-all text-xs text-[#A1A1AA]">
                      Actor: {item.actor_name}{item.actor_email ? ` · ${item.actor_email}` : ""}
                    </p>
                    <p className="mt-1 break-all text-xs text-[#A1A1AA]">
                      Target: {item.target_type}{item.target_id ? ` · ${item.target_id}` : ""}
                    </p>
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
