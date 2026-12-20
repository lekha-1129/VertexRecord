import { useCallback, useEffect, useState } from "react";
import { Clock, Film, HardDrive } from "lucide-react";
import {
  Area,
  AreaChart,
  CartesianGrid,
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
  RefreshControl,
  StatCard,
} from "../components/AdminUI";

export default function AdminRecordingAnalytics() {
  const { queryParams } = useAdminDateFilter();
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [lastUpdated, setLastUpdated] = useState(null);
  const [refreshVersion, setRefreshVersion] = useState(0);
  const [exporting, setExporting] = useState(false);

  const fetchData = useCallback(async (signal) => {
    setLoading(true);
    setError("");
    try {
      const response = await adminApi.get("/admin/analytics/recordings", { signal, params: queryParams });
      setData(response.data);
      setLastUpdated(new Date().toISOString());
    } catch (err) {
      if (!signal?.aborted) setError(adminErrMsg(err));
    } finally {
      if (!signal?.aborted) setLoading(false);
    }
  }, [queryParams.range, queryParams.start_date, queryParams.end_date]);

  useEffect(() => {
    const controller = new AbortController();
    fetchData(controller.signal);
    return () => controller.abort();
  }, [fetchData, refreshVersion]);

  const handleExport = async () => {
    setExporting(true);
    try {
      await downloadAdminCsv("/admin/export/recordings", queryParams, "vertexrecord_recording_analytics.csv");
      toast.success("Recording report exported");
    } catch (err) {
      toast.error(adminErrMsg(err));
    } finally {
      setExporting(false);
    }
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h2 className="text-xl font-semibold tracking-tight text-[#F5F5F5]">Recording Analytics</h2>
          <p className="mt-1 text-sm text-[#A1A1AA]">Volume, saved storage, and recording duration for the selected period.</p>
        </div>
        <div className="flex flex-wrap items-center gap-3">
          <RefreshControl
            onRefresh={() => setRefreshVersion((version) => version + 1)}
            loading={loading}
            lastUpdated={lastUpdated}
          />
          <ExportButton onClick={handleExport} loading={exporting} label="Export report" />
        </div>
      </div>

      {error ? (
        <ErrorState message={error} onRetry={() => setRefreshVersion((version) => version + 1)} />
      ) : (
        <>
          <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
            <StatCard
              loading={loading}
              title="Recordings"
              value={fmtNumber(data?.total_recordings)}
              subtitle={`Selected range: ${data?.range || "30d"}`}
              icon={Film}
              highlight
            />
            <StatCard
              loading={loading}
              title="Average duration"
              value={fmtDuration(data?.avg_duration_seconds)}
              subtitle="Mean length of saved recordings"
              icon={Clock}
            />
            <StatCard
              loading={loading}
              title="Storage recorded"
              value={fmtBytes(data?.total_storage_bytes)}
              subtitle="Sum of persisted recording sizes"
              icon={HardDrive}
            />
          </div>

          <Panel title="Recording volume" subtitle="Saved recording rows by day">
            {loading ? (
              <div className="h-72 animate-pulse rounded bg-neutral-900" />
            ) : (data?.daily_trend || []).length === 0 ? (
              <EmptyState title="No recordings in this range" />
            ) : (
              <div className="h-72" role="img" aria-label="Area chart of saved recordings by date">
                <ResponsiveContainer width="100%" height="100%">
                  <AreaChart data={data.daily_trend} accessibilityLayer>
                    <defs>
                      <linearGradient id="recordingTrend" x1="0" y1="0" x2="0" y2="1">
                        <stop offset="5%" stopColor="#D4AF37" stopOpacity={0.3} />
                        <stop offset="95%" stopColor="#D4AF37" stopOpacity={0} />
                      </linearGradient>
                    </defs>
                    <CartesianGrid strokeDasharray="3 3" stroke="#262626" />
                    <XAxis dataKey="date" stroke="#A1A1AA" fontSize={11} />
                    <YAxis allowDecimals={false} stroke="#A1A1AA" fontSize={11} />
                    <Tooltip
                      contentStyle={{ backgroundColor: "#101010", border: "1px solid #333", fontSize: 12 }}
                      labelStyle={{ color: "#F5F5F5" }}
                    />
                    <Area
                      type="monotone"
                      dataKey="recordings"
                      name="Recordings"
                      stroke="#D4AF37"
                      fill="url(#recordingTrend)"
                      strokeWidth={2}
                    />
                  </AreaChart>
                </ResponsiveContainer>
              </div>
            )}
          </Panel>

        </>
      )}
    </div>
  );
}
