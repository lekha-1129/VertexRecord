import { useCallback, useEffect, useState } from "react";
import { Clock, Film, HardDrive } from "lucide-react";
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import toast from "react-hot-toast";
import { adminApi, adminErrMsg, downloadAdminCsv } from "../adminApi";
import { useAdminDateFilter } from "../components/AdminLayout";
import {
  EmptyState,
  ErrorState,
  ExportButton,
  fmtBytes,
  fmtDuration,
  fmtNumber,
  Panel,
  StatCard,
} from "../components/AdminUI";

const GOLD_COLORS = ["#D4AF37", "#B89645", "#8C7030", "#5C491F", "#3F3F46"];

export default function AdminRecordings() {
  const { queryParams } = useAdminDateFilter();
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [exporting, setExporting] = useState(false);

  const fetchData = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const res = await adminApi.get("/admin/analytics/recordings", { params: queryParams });
      setData(res.data);
    } catch (err) {
      setError(adminErrMsg(err));
    } finally {
      setLoading(false);
    }
  }, [queryParams.range, queryParams.start_date, queryParams.end_date]);

  useEffect(() => {
    fetchData();
  }, [fetchData]);

  const handleExport = async () => {
    setExporting(true);
    try {
      await downloadAdminCsv("/admin/export/recordings", queryParams, "vertexrecord_recordings_analytics.csv");
      toast.success("Recording analytics CSV exported");
    } catch (err) {
      toast.error(adminErrMsg(err));
    } finally {
      setExporting(false);
    }
  };

  if (error) return <ErrorState message={error} onRetry={fetchData} />;

  return (
    <div className="space-y-6">
      <div className="flex justify-end">
        <ExportButton onClick={handleExport} loading={exporting} label="Export Recording Report" />
      </div>

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
        <StatCard
          loading={loading}
          title="Total Recordings"
          value={fmtNumber(data?.total_recordings)}
          subtitle={`Range: ${data?.range || "30d"}`}
          icon={Film}
          highlight
        />
        <StatCard
          loading={loading}
          title="Average Duration"
          value={fmtDuration(data?.avg_duration_seconds)}
          subtitle="Mean recording length"
          icon={Clock}
        />
        <StatCard
          loading={loading}
          title="Total Storage Used"
          value={fmtBytes(data?.total_storage_bytes)}
          subtitle="Across filtered period"
          icon={HardDrive}
        />
      </div>

      <Panel title="Recordings Over Time" subtitle="Daily recording volume">
        {loading ? (
          <div className="h-72 animate-pulse rounded bg-neutral-900" />
        ) : (data?.daily_trend || []).length === 0 ? (
          <EmptyState title="No recordings in selected range" />
        ) : (
          <div className="h-72">
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart data={data.daily_trend}>
                <defs>
                  <linearGradient id="goldArea" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="5%" stopColor="#D4AF37" stopOpacity={0.35} />
                    <stop offset="95%" stopColor="#D4AF37" stopOpacity={0} />
                  </linearGradient>
                </defs>
                <CartesianGrid strokeDasharray="3 3" stroke="#262626" />
                <XAxis dataKey="date" stroke="#A1A1AA" fontSize={11} />
                <YAxis stroke="#A1A1AA" fontSize={11} />
                <Tooltip contentStyle={{ backgroundColor: "#101010", border: "1px solid #333", fontSize: 12 }} />
                <Area type="monotone" dataKey="recordings" name="Recordings" stroke="#D4AF37" fill="url(#goldArea)" strokeWidth={2} />
              </AreaChart>
            </ResponsiveContainer>
          </div>
        )}
      </Panel>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
        <Panel title="Duration Distribution">
          {loading ? (
            <div className="h-56 animate-pulse rounded bg-neutral-900" />
          ) : (data?.duration_distribution || []).length === 0 ? (
            <EmptyState title="No duration data" />
          ) : (
            <div className="h-56">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={data.duration_distribution}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#262626" />
                  <XAxis dataKey="bucket" stroke="#A1A1AA" fontSize={11} />
                  <YAxis stroke="#A1A1AA" fontSize={11} />
                  <Tooltip contentStyle={{ backgroundColor: "#101010", border: "1px solid #333", fontSize: 12 }} />
                  <Bar dataKey="count" name="Recordings" fill="#D4AF37" radius={[4, 4, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          )}
        </Panel>

        <Panel title="Format Distribution">
          {loading ? (
            <div className="h-56 animate-pulse rounded bg-neutral-900" />
          ) : (data?.format_distribution || []).length === 0 ? (
            <EmptyState title="No format data" />
          ) : (
            <div className="h-56">
              <ResponsiveContainer width="100%" height="100%">
                <PieChart>
                  <Pie data={data.format_distribution} dataKey="count" nameKey="format" cx="50%" cy="50%" outerRadius={70} label>
                    {data.format_distribution.map((_, idx) => (
                      <Cell key={idx} fill={GOLD_COLORS[idx % GOLD_COLORS.length]} />
                    ))}
                  </Pie>
                  <Tooltip contentStyle={{ backgroundColor: "#101010", border: "1px solid #333", fontSize: 12 }} />
                </PieChart>
              </ResponsiveContainer>
            </div>
          )}
        </Panel>

        <Panel title="Free vs Premium Activity">
          {loading ? (
            <div className="h-56 animate-pulse rounded bg-neutral-900" />
          ) : (
            <div className="h-56">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={data?.free_vs_premium || []}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#262626" />
                  <XAxis dataKey="tier" stroke="#A1A1AA" fontSize={11} />
                  <YAxis stroke="#A1A1AA" fontSize={11} />
                  <Tooltip contentStyle={{ backgroundColor: "#101010", border: "1px solid #333", fontSize: 12 }} />
                  <Bar dataKey="recordings" name="Recordings" fill="#B89645" radius={[4, 4, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          )}
        </Panel>
      </div>

      <Panel title="Most Active Recording Users" subtitle="Top 10 creators by recording count in selected period">
        {loading ? (
          <div className="h-40 animate-pulse rounded bg-neutral-900" />
        ) : (data?.top_users || []).length === 0 ? (
          <EmptyState title="No recording activity" />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-neutral-800 text-[#A1A1AA]">
                  <th className="pb-2.5 font-medium">User</th>
                  <th className="pb-2.5 font-medium">Email</th>
                  <th className="pb-2.5 font-medium">Recordings</th>
                  <th className="pb-2.5 font-medium">Total Duration</th>
                  <th className="pb-2.5 font-medium">Storage Used</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-neutral-800/60">
                {data.top_users.map((u) => (
                  <tr key={u.user_id} className="hover:bg-neutral-900/50">
                    <td className="py-2.5 font-medium text-[#F5F5F5]">{u.full_name}</td>
                    <td className="py-2.5 text-[#A1A1AA]">{u.email}</td>
                    <td className="py-2.5 font-semibold text-[#D4AF37]">{u.recordings}</td>
                    <td className="py-2.5 text-[#A1A1AA]">{fmtDuration(u.total_duration_seconds)}</td>
                    <td className="py-2.5 text-[#A1A1AA]">{fmtBytes(u.total_storage_bytes)}</td>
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
