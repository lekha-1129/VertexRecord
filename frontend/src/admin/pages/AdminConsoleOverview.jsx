import { useCallback, useEffect, useState } from "react";
import { BadgeCheck, DollarSign, Film, HardDrive, UserCheck, Users } from "lucide-react";
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { Link } from "react-router-dom";
import { adminApi, adminErrMsg } from "../adminApi";
import { useAdminAuth } from "../AdminAuthContext";
import { useAdminDateFilter } from "../components/AdminLayout";
import {
  EmptyState,
  ErrorState,
  fmtBytes,
  fmtCurrency,
  fmtNumber,
  Panel,
  RefreshControl,
  StatCard,
  StatusBadge,
} from "../components/AdminUI";

export default function AdminConsoleOverview() {
  const { admin } = useAdminAuth();
  const { queryParams } = useAdminDateFilter();
  const canViewSystem = admin?.permissions?.includes("*") || admin?.permissions?.includes("system:read");
  const [data, setData] = useState(null);
  const [systemStatus, setSystemStatus] = useState(null);
  const [systemStatusError, setSystemStatusError] = useState("");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [lastUpdated, setLastUpdated] = useState(null);
  const [refreshVersion, setRefreshVersion] = useState(0);

  const fetchOverview = useCallback(async (signal) => {
    setLoading(true);
    setError("");
    setSystemStatusError("");
    const tasks = [
      adminApi.get("/admin/dashboard/overview", { signal, params: queryParams })
        .then((response) => {
          if (signal.aborted) return;
          setData(response.data);
          setLastUpdated(new Date().toISOString());
        })
        .catch((err) => {
          if (!signal.aborted) setError(adminErrMsg(err));
        }),
    ];
    if (canViewSystem) {
      tasks.push(
        adminApi.get("/admin/system/health", { signal })
          .then((response) => {
            if (!signal.aborted) setSystemStatus(response.data);
          })
          .catch((err) => {
            if (!signal.aborted) setSystemStatusError(adminErrMsg(err));
          }),
      );
    } else {
      setSystemStatus(null);
    }
    await Promise.all(tasks);
    if (!signal.aborted) setLoading(false);
  }, [queryParams.range, queryParams.start_date, queryParams.end_date, canViewSystem]);

  useEffect(() => {
    const controller = new AbortController();
    fetchOverview(controller.signal);
    return () => controller.abort();
  }, [fetchOverview, refreshVersion]);

  const users = data?.users || {};
  const recordings = data?.recordings || {};
  const subscriptions = data?.subscriptions || {};
  const revenue = data?.revenue || {};
  const dailyActivity = data?.activity?.daily_trend || [];

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h2 className="text-xl font-semibold tracking-tight text-[#F5F5F5]">Admin Overview</h2>
          <p className="mt-1 text-sm text-[#A1A1AA]">
            Six key platform metrics and separate registration and recording trends.
          </p>
        </div>
        <RefreshControl
          onRefresh={() => setRefreshVersion((version) => version + 1)}
          loading={loading}
          lastUpdated={lastUpdated}
        />
      </div>

      {error ? (
        <ErrorState message={error} onRetry={() => setRefreshVersion((version) => version + 1)} />
      ) : (
        <>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-3 2xl:grid-cols-6">
            <StatCard
              loading={loading}
              title="Registered users"
              value={fmtNumber(users.total_registered)}
              subtitle={`${fmtNumber(users.new_in_range)} registered in selected range`}
              icon={Users}
              highlight
            />
            <StatCard
              loading={loading}
              title={`Active now · ${data?.active_window_minutes || 15} min`}
              value={fmtNumber(users.currently_active)}
              subtitle={`${fmtNumber(users.dau)} active in 24 hours`}
              icon={UserCheck}
            />
            <StatCard
              loading={loading}
              title="Saved recordings"
              value={fmtNumber(recordings.total_all_time)}
              subtitle={`${fmtNumber(recordings.total_in_range)} added in selected range`}
              icon={Film}
            />
            <StatCard
              loading={loading}
              title="Total storage"
              value={fmtBytes(recordings.total_storage_all_time_bytes)}
              subtitle="All persisted recording metadata"
              icon={HardDrive}
            />
            <StatCard
              loading={loading}
              title="Active premium memberships"
              value={fmtNumber(subscriptions.active_subscriptions)}
              subtitle="Active subscription records"
              icon={BadgeCheck}
            />
            <StatCard
              loading={loading}
              title="Persisted payment revenue"
              value={revenue.has_billing_data ? fmtCurrency(revenue.revenue_in_range_cents) : "Pending"}
              subtitle={revenue.has_billing_data
                ? "Successful payment records in selected range"
                : "Billing integration and payment records unavailable"}
              icon={DollarSign}
            />
          </div>

          <div className="grid grid-cols-1 gap-5 xl:grid-cols-2">
            <Panel title="User registrations" subtitle="New accounts created per day in the selected range.">
              {loading ? (
                <div className="h-64 animate-pulse rounded bg-neutral-900" />
              ) : dailyActivity.length === 0 ? (
                <EmptyState title="No registration data in this range" />
              ) : (
                <div className="h-64" role="img" aria-label="Bar chart showing new user registrations by date">
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={dailyActivity} margin={{ left: 4, right: 12 }}>
                      <CartesianGrid strokeDasharray="3 3" stroke="#262626" />
                      <XAxis dataKey="date" stroke="#A1A1AA" fontSize={12} minTickGap={24} />
                      <YAxis allowDecimals={false} stroke="#A1A1AA" fontSize={12} />
                      <Tooltip
                        contentStyle={{ backgroundColor: "#101010", border: "1px solid #333", fontSize: 13 }}
                        labelStyle={{ color: "#D4AF37" }}
                      />
                      <Bar dataKey="registrations" name="Registrations" fill="#D4AF37" radius={[3, 3, 0, 0]} />
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              )}
            </Panel>

            <Panel title="Saved recordings" subtitle="New recordings saved per day in the selected range.">
              {loading ? (
                <div className="h-64 animate-pulse rounded bg-neutral-900" />
              ) : dailyActivity.length === 0 ? (
                <EmptyState title="No recording data in this range" />
              ) : (
                <div className="h-64" role="img" aria-label="Bar chart showing saved recordings by date">
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={dailyActivity} margin={{ left: 4, right: 12 }}>
                      <CartesianGrid strokeDasharray="3 3" stroke="#262626" />
                      <XAxis dataKey="date" stroke="#A1A1AA" fontSize={12} minTickGap={24} />
                      <YAxis allowDecimals={false} stroke="#A1A1AA" fontSize={12} />
                      <Tooltip
                        contentStyle={{ backgroundColor: "#101010", border: "1px solid #333", fontSize: 13 }}
                        labelStyle={{ color: "#D4AF37" }}
                      />
                      <Bar dataKey="recordings" name="Recordings" fill="#D4AF37" radius={[3, 3, 0, 0]} />
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              )}
            </Panel>
          </div>

          {canViewSystem && <Panel title="System status" subtitle="Live checks where available; configured services are not represented as verified without a health check.">
            {systemStatusError ? (
              <p role="alert" className="text-sm text-rose-300">{systemStatusError}</p>
            ) : !systemStatus ? (
              <div className="h-20 animate-pulse rounded bg-neutral-900" />
            ) : (
              <dl className="grid grid-cols-1 gap-4 text-sm sm:grid-cols-2 xl:grid-cols-4">
                <div>
                  <dt className="text-xs text-[#A1A1AA]">Backend API</dt>
                  <dd className="mt-1 flex items-center gap-2">
                    <StatusBadge status={systemStatus.api_status} />
                    <span className="text-xs capitalize">{systemStatus.api_status}</span>
                  </dd>
                </div>
                <div>
                  <dt className="text-xs text-[#A1A1AA]">Database</dt>
                  <dd className="mt-1 flex items-center gap-2">
                    <StatusBadge status={systemStatus.database_status} />
                    <span className="text-xs capitalize">{systemStatus.database_status}</span>
                    {systemStatus.database_latency_ms != null && (
                      <span className="text-xs text-[#A1A1AA]">{systemStatus.database_latency_ms} ms</span>
                    )}
                  </dd>
                </div>
                <div>
                  <dt className="text-xs text-[#A1A1AA]">Recording storage</dt>
                  <dd className="mt-1 flex items-center gap-2">
                    <StatusBadge status={systemStatus.storage_status} />
                    <span className="text-xs capitalize">{systemStatus.storage_status}</span>
                  </dd>
                </div>
                <div>
                  <dt className="text-xs text-[#A1A1AA]">Upscaler jobs</dt>
                  <dd className="mt-1 text-xs text-[#F5F5F5]">
                    {systemStatus.worker
                      ? `${fmtNumber(systemStatus.worker.queued_jobs)} queued · ${fmtNumber(systemStatus.worker.processing_jobs)} processing`
                      : "Job status unavailable"}
                  </dd>
                  <p className="mt-1 text-xs text-[#A1A1AA]">
                    {systemStatus.worker?.heartbeat_monitored
                      ? "Worker health monitored"
                      : "Worker process heartbeat not configured"}
                  </p>
                </div>
                {(systemStatus.ai_services || []).map((service) => (
                  <div key={service.name}>
                    <dt className="text-xs text-[#A1A1AA]">{service.name}</dt>
                    <dd className="mt-1 flex items-center gap-2">
                      <StatusBadge status={service.status} />
                      <span className="text-xs">{service.description}</span>
                    </dd>
                  </div>
                ))}
              </dl>
            )}
            <Link to="/admin/system-activity" className="mt-4 inline-block text-xs text-[#D4AF37] hover:underline">
              View System Activity
            </Link>
          </Panel>}
        </>
      )}
    </div>
  );
}
