import { useCallback, useEffect, useState } from "react";
import { Database, Film, HardDrive, Server, Users } from "lucide-react";
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { adminApi, adminErrMsg } from "../adminApi";
import {
  EmptyState,
  ErrorState,
  fmtBytes,
  fmtDateTime,
  fmtNumber,
  Panel,
  StatCard,
  StatusBadge,
} from "../components/AdminUI";

export default function AdminHealth() {
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  const fetchHealth = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const res = await adminApi.get("/admin/system/health");
      setData(res.data);
    } catch (err) {
      setError(adminErrMsg(err));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchHealth();
  }, [fetchHealth]);

  if (error) return <ErrorState message={error} onRetry={fetchHealth} />;

  const diskPct =
    data?.disk_total_bytes > 0
      ? ((data.disk_used_bytes / data.disk_total_bytes) * 100).toFixed(1)
      : "0.0";

  return (
    <div className="space-y-6">
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-5">
        <StatCard
          loading={loading}
          title="Backend API"
          value={data?.api_status === "operational" ? "Operational" : "Degraded"}
          subtitle="FastAPI service status"
          icon={Server}
          highlight
        />
        <StatCard
          loading={loading}
          title="Database"
          value={data?.database_status === "connected" ? "Connected" : "Disconnected"}
          subtitle={data?.database_latency_ms != null ? `Latency: ${data.database_latency_ms} ms` : "Checking..."}
          icon={Database}
        />
        <StatCard
          loading={loading}
          title="Registered Users"
          value={fmtNumber(data?.total_users)}
          subtitle="Total accounts"
          icon={Users}
        />
        <StatCard
          loading={loading}
          title="Stored Recordings"
          value={fmtNumber(data?.total_recordings)}
          subtitle={fmtBytes(data?.recordings_storage_bytes)}
          icon={Film}
        />
        <StatCard
          loading={loading}
          title="Disk Utilization"
          value={`${diskPct}%`}
          subtitle={`${fmtBytes(data?.disk_free_bytes)} free`}
          icon={HardDrive}
        />
      </div>

      <Panel title="API 5xx Error Trends" subtitle="Daily server-side error count">
        {loading ? (
          <div className="h-56 animate-pulse rounded bg-neutral-900" />
        ) : (data?.error_trends || []).length === 0 ? (
          <EmptyState title="No server errors recorded" message="All monitored API endpoints are operating cleanly." />
        ) : (
          <div className="h-56">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={data.error_trends}>
                <CartesianGrid strokeDasharray="3 3" stroke="#262626" />
                <XAxis dataKey="date" stroke="#A1A1AA" fontSize={11} />
                <YAxis stroke="#A1A1AA" fontSize={11} />
                <Tooltip contentStyle={{ backgroundColor: "#101010", border: "1px solid #333", fontSize: 12 }} />
                <Bar dataKey="errors" name="5xx Errors" fill="#EF4444" radius={[4, 4, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        )}
      </Panel>

      <Panel title="Recent Application Errors" subtitle="Latest 5xx responses captured by backend middleware">
        {loading ? (
          <div className="h-32 animate-pulse rounded bg-neutral-900" />
        ) : (data?.recent_errors || []).length === 0 ? (
          <EmptyState title="Zero recent application errors" />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-neutral-800 text-[#A1A1AA]">
                  <th className="pb-2.5 pr-3 font-medium">Status</th>
                  <th className="pb-2.5 pr-3 font-medium">Method</th>
                  <th className="pb-2.5 pr-3 font-medium">Path</th>
                  <th className="pb-2.5 pr-3 font-medium">Detail</th>
                  <th className="pb-2.5 font-medium">Timestamp</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-neutral-800/60">
                {data.recent_errors.map((e) => (
                  <tr key={e.id} className="hover:bg-neutral-900/50">
                    <td className="py-2.5 pr-3">
                      <StatusBadge status={String(e.status_code)} />
                    </td>
                    <td className="py-2.5 pr-3 font-mono text-[#D4AF37]">{e.method}</td>
                    <td className="py-2.5 pr-3 font-mono text-[#F5F5F5]">{e.path}</td>
                    <td className="py-2.5 pr-3 text-[#A1A1AA]">{e.detail}</td>
                    <td className="py-2.5 text-[#A1A1AA] whitespace-nowrap">{fmtDateTime(e.created_at)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Panel>
    </div>
  );
}
