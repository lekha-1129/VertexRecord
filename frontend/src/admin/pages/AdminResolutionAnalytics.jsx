import { useCallback, useEffect, useState } from "react";
import toast from "react-hot-toast";
import { adminApi, adminErrMsg, downloadAdminCsv } from "../adminApi";
import { useAdminDateFilter } from "../components/AdminLayout";
import {
  EmptyState,
  ErrorState,
  ExportButton,
  fmtNumber,
  Panel,
  RefreshControl,
} from "../components/AdminUI";

export default function AdminResolutionAnalytics() {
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
      const response = await adminApi.get("/admin/analytics/resolutions", { signal, params: queryParams });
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
      await downloadAdminCsv("/admin/export/resolutions", queryParams, "vertexrecord_resolutions.csv");
      toast.success("Resolution report exported");
    } catch (err) {
      toast.error(adminErrMsg(err));
    } finally {
      setExporting(false);
    }
  };

  const resolutions = data?.actual_breakdown || [];

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h2 className="text-xl font-semibold tracking-tight text-[#F5F5F5]">Resolution Analytics</h2>
          <p className="mt-1 text-sm text-[#A1A1AA]">
            Actual recorded dimensions grouped into standard resolution categories.
          </p>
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
        <Panel
          title="Resolution distribution"
          subtitle={`Session counts and share of ${fmtNumber(data?.total_sessions)} recordings in the selected range.`}
        >
          {loading ? (
            <div className="h-48 animate-pulse rounded bg-neutral-900" />
          ) : !data?.total_sessions ? (
            <EmptyState title="Resolution data unavailable" message="No recordings are available for this range." />
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full min-w-[420px] text-left text-xs">
                <thead>
                  <tr className="border-b border-neutral-800 text-[#A1A1AA]">
                    <th scope="col" className="pb-3 font-medium">Resolution</th>
                    <th scope="col" className="pb-3 text-right font-medium">Recordings</th>
                    <th scope="col" className="pb-3 text-right font-medium">Share</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-neutral-800/60">
                  {resolutions.map((item) => (
                    <tr key={item.resolution}>
                      <th scope="row" className="py-3 font-medium text-[#F5F5F5]">{item.resolution}</th>
                      <td className="py-3 text-right font-semibold text-[#D4AF37]">{fmtNumber(item.sessions)}</td>
                      <td className="py-3 text-right text-[#A1A1AA]">{item.percentage}%</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Panel>
      )}
    </div>
  );
}
