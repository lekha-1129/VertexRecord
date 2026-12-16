import { useCallback, useEffect, useState } from "react";
import { adminApi, adminErrMsg } from "../adminApi";
import {
  EmptyState,
  ErrorState,
  fmtDateTime,
  Pagination,
  Panel,
  StatusBadge,
} from "../components/AdminUI";

export default function AdminActivity() {
  const [data, setData] = useState(null);
  const [eventType, setEventType] = useState("");
  const [severity, setSeverity] = useState("");
  const [page, setPage] = useState(1);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  const fetchActivity = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const res = await adminApi.get("/admin/activity", {
        params: {
          event_type: eventType || undefined,
          severity: severity || undefined,
          page,
          page_size: 25,
        },
      });
      setData(res.data);
    } catch (err) {
      setError(adminErrMsg(err));
    } finally {
      setLoading(false);
    }
  }, [eventType, severity, page]);

  useEffect(() => {
    fetchActivity();
  }, [fetchActivity]);

  if (error) return <ErrorState message={error} onRetry={fetchActivity} />;

  const items = data?.items || [];

  return (
    <Panel title="Platform Activity Logs" subtitle="Real-time audit stream of user and system events">
      <div className="mb-4 flex flex-wrap items-center gap-3">
        <select
          value={eventType}
          onChange={(e) => {
            setPage(1);
            setEventType(e.target.value);
          }}
          className="rounded-md border border-neutral-800 bg-[#101010] px-3 py-2 text-xs text-[#F5F5F5] focus:border-[#D4AF37] focus:outline-none"
        >
          <option value="">All Event Types</option>
          <option value="user_registered">User Registered</option>
          <option value="user_login">User Login</option>
          <option value="recording_created">Recording Created</option>
          <option value="user_suspended">User Suspended</option>
          <option value="user_reactivated">User Reactivated</option>
          <option value="account_locked">Account Locked</option>
        </select>

        <select
          value={severity}
          onChange={(e) => {
            setPage(1);
            setSeverity(e.target.value);
          }}
          className="rounded-md border border-neutral-800 bg-[#101010] px-3 py-2 text-xs text-[#F5F5F5] focus:border-[#D4AF37] focus:outline-none"
        >
          <option value="">All Severities</option>
          <option value="info">Info</option>
          <option value="warning">Warning</option>
          <option value="critical">Critical</option>
        </select>
      </div>

      {loading ? (
        <div className="space-y-2">
          {[1, 2, 3, 4, 5].map((i) => (
            <div key={i} className="h-10 animate-pulse rounded bg-neutral-900" />
          ))}
        </div>
      ) : items.length === 0 ? (
        <EmptyState title="No activity logs found" />
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead>
              <tr className="border-b border-neutral-800 text-[#A1A1AA]">
                <th className="pb-2.5 pr-3 font-medium">Severity</th>
                <th className="pb-2.5 pr-3 font-medium">Event Type</th>
                <th className="pb-2.5 pr-3 font-medium">Description</th>
                <th className="pb-2.5 pr-3 font-medium">User</th>
                <th className="pb-2.5 font-medium">Timestamp</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-neutral-800/60">
              {items.map((a) => (
                <tr key={a.id} className="hover:bg-neutral-900/50">
                  <td className="py-2.5 pr-3">
                    <StatusBadge status={a.severity} />
                  </td>
                  <td className="py-2.5 pr-3 text-[#D4AF37]">{a.event_type.replace(/_/g, " ")}</td>
                  <td className="py-2.5 pr-3 text-[#F5F5F5]">{a.description}</td>
                  <td className="py-2.5 pr-3 text-[#A1A1AA]">{a.user_email || "System"}</td>
                  <td className="py-2.5 text-[#A1A1AA] whitespace-nowrap">{fmtDateTime(a.created_at)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      <Pagination
        page={data?.page || 1}
        totalPages={data?.total_pages || 1}
        total={data?.total || 0}
        onPageChange={setPage}
      />
    </Panel>
  );
}
