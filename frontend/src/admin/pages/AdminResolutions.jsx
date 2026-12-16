import { useCallback, useEffect, useState } from "react";
import { Monitor } from "lucide-react";
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Legend,
  Line,
  LineChart,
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
  fmtNumber,
  Panel,
  StatCard,
} from "../components/AdminUI";

const GOLD_SERIES = ["#D4AF37", "#B89645", "#8C7030", "#6B5B3E", "#52525B"];

export default function AdminResolutions() {
  const { queryParams } = useAdminDateFilter();
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [exporting, setExporting] = useState(false);

  const fetchResolutions = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const res = await adminApi.get("/admin/analytics/resolutions", { params: queryParams });
      setData(res.data);
    } catch (err) {
      setError(adminErrMsg(err));
    } finally {
      setLoading(false);
    }
  }, [queryParams.range, queryParams.start_date, queryParams.end_date]);

  useEffect(() => {
    fetchResolutions();
  }, [fetchResolutions]);

  const handleExport = async () => {
    setExporting(true);
    try {
      await downloadAdminCsv("/admin/export/resolutions", queryParams, "vertexrecord_resolutions.csv");
      toast.success("Resolution report exported");
    } catch (err) {
      toast.error(adminErrMsg(err));
    } finally {
      setExporting(false);
    }
  };

  if (error) return <ErrorState message={error} onRetry={fetchResolutions} />;

  const actualBreakdown = data?.actual_breakdown || [];
  const selectedBreakdown = data?.selected_breakdown || [];
  const trend = data?.trend || [];
  const trendKeys = Array.from(
    new Set(trend.flatMap((row) => Object.keys(row).filter((k) => k !== "date")))
  );

  return (
    <div className="space-y-6">
      <div className="flex justify-end">
        <ExportButton onClick={handleExport} loading={exporting} label="Export Resolution Report" />
      </div>

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
        <StatCard
          loading={loading}
          title="Total Recording Sessions"
          value={fmtNumber(data?.total_sessions)}
          subtitle={`Range: ${data?.range || "30d"}`}
          icon={Monitor}
          highlight
        />
        <StatCard
          loading={loading}
          title="Most Popular (Actual)"
          value={data?.most_popular_actual || "—"}
          subtitle="Measured from captured dimensions"
          icon={Monitor}
        />
        <StatCard
          loading={loading}
          title="Tracked Resolution Tiers"
          value={fmtNumber(actualBreakdown.length)}
          subtitle="720p · 1080p · 1440p · 4K · Custom"
          icon={Monitor}
        />
      </div>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        <Panel
          title="Actual Captured Resolutions"
          subtitle="True pixel dimensions captured by the recorder"
        >
          {loading ? (
            <div className="h-64 animate-pulse rounded bg-neutral-900" />
          ) : actualBreakdown.length === 0 ? (
            <EmptyState title="No resolution data yet" />
          ) : (
            <div className="h-64">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={actualBreakdown}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#262626" />
                  <XAxis dataKey="resolution" stroke="#A1A1AA" fontSize={11} />
                  <YAxis stroke="#A1A1AA" fontSize={11} />
                  <Tooltip contentStyle={{ backgroundColor: "#101010", border: "1px solid #333", fontSize: 12 }} />
                  <Legend />
                  <Bar dataKey="sessions" name="Sessions" fill="#D4AF37" radius={[4, 4, 0, 0]} />
                  <Bar dataKey="unique_users" name="Unique Users" fill="#71717A" radius={[4, 4, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          )}
        </Panel>

        <Panel
          title="Actual Resolution Share"
          subtitle="Percentage of total recording sessions"
        >
          {loading ? (
            <div className="h-64 animate-pulse rounded bg-neutral-900" />
          ) : actualBreakdown.length === 0 ? (
            <EmptyState title="No resolution data yet" />
          ) : (
            <div className="h-64">
              <ResponsiveContainer width="100%" height="100%">
                <PieChart>
                  <Pie
                    data={actualBreakdown}
                    dataKey="sessions"
                    nameKey="resolution"
                    cx="50%"
                    cy="50%"
                    innerRadius={50}
                    outerRadius={80}
                    label={({ resolution, percentage }) => `${resolution.split(" ")[0]} (${percentage}%)`}
                  >
                    {actualBreakdown.map((_, idx) => (
                      <Cell key={idx} fill={GOLD_SERIES[idx % GOLD_SERIES.length]} />
                    ))}
                  </Pie>
                  <Tooltip contentStyle={{ backgroundColor: "#101010", border: "1px solid #333", fontSize: 12 }} />
                </PieChart>
              </ResponsiveContainer>
            </div>
          )}
        </Panel>
      </div>

      <Panel
        title="Resolution Usage Trends Over Time"
        subtitle="Daily sessions grouped by actual captured resolution"
      >
        {loading ? (
          <div className="h-72 animate-pulse rounded bg-neutral-900" />
        ) : trend.length === 0 ? (
          <EmptyState title="No trend data available" />
        ) : (
          <div className="h-72">
            <ResponsiveContainer width="100%" height="100%">
              <LineChart data={trend}>
                <CartesianGrid strokeDasharray="3 3" stroke="#262626" />
                <XAxis dataKey="date" stroke="#A1A1AA" fontSize={11} />
                <YAxis stroke="#A1A1AA" fontSize={11} />
                <Tooltip contentStyle={{ backgroundColor: "#101010", border: "1px solid #333", fontSize: 12 }} />
                <Legend />
                {trendKeys.map((key, idx) => (
                  <Line
                    key={key}
                    type="monotone"
                    dataKey={key}
                    stroke={GOLD_SERIES[idx % GOLD_SERIES.length]}
                    strokeWidth={2}
                    dot={false}
                  />
                ))}
              </LineChart>
            </ResponsiveContainer>
          </div>
        )}
      </Panel>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        <Panel
          title="Selected vs Actual Resolution Breakdown"
          subtitle="Compares user-requested quality against actual display capture dimensions"
        >
          {loading ? (
            <div className="h-44 animate-pulse rounded bg-neutral-900" />
          ) : (data?.selected_vs_actual || []).length === 0 ? (
            <EmptyState title="No comparison data yet" />
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="border-b border-neutral-800 text-[#A1A1AA]">
                    <th className="pb-2.5 font-medium">Selected Quality</th>
                    <th className="pb-2.5 font-medium">Actual Captured</th>
                    <th className="pb-2.5 text-right font-medium">Sessions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-neutral-800/60">
                  {data.selected_vs_actual.map((pair, i) => {
                    const mismatch = pair.selected !== pair.actual;
                    return (
                      <tr key={i} className="hover:bg-neutral-900/50">
                        <td className="py-2.5 text-[#F5F5F5]">{pair.selected}</td>
                        <td className={`py-2.5 ${mismatch ? "text-amber-300" : "text-[#D4AF37]"}`}>
                          {pair.actual}
                          {mismatch && " (scaled)"}
                        </td>
                        <td className="py-2.5 text-right font-semibold text-[#F5F5F5]">{pair.sessions}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </Panel>

        <Panel title="User-Selected Quality Distribution" subtitle="What users chose in the recorder UI">
          {loading ? (
            <div className="h-44 animate-pulse rounded bg-neutral-900" />
          ) : selectedBreakdown.length === 0 ? (
            <EmptyState title="No selection data yet" />
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="border-b border-neutral-800 text-[#A1A1AA]">
                    <th className="pb-2.5 font-medium">Selected Resolution</th>
                    <th className="pb-2.5 font-medium">Sessions</th>
                    <th className="pb-2.5 font-medium">Unique Users</th>
                    <th className="pb-2.5 text-right font-medium">Share</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-neutral-800/60">
                  {selectedBreakdown.map((row) => (
                    <tr key={row.resolution} className="hover:bg-neutral-900/50">
                      <td className="py-2.5 font-medium text-[#F5F5F5]">{row.resolution}</td>
                      <td className="py-2.5 text-[#D4AF37]">{row.sessions}</td>
                      <td className="py-2.5 text-[#A1A1AA]">{row.unique_users}</td>
                      <td className="py-2.5 text-right text-[#A1A1AA]">{row.percentage}%</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Panel>
      </div>
    </div>
  );
}
