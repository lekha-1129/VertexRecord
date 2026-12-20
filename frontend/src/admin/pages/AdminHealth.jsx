import { useCallback, useEffect, useState } from "react";
import { AlertTriangle, RefreshCw, Sparkles } from "lucide-react";
import { adminApi, adminErrMsg } from "../adminApi";
import { EmptyState, fmtBytes, fmtDateTime, Panel, StatusBadge } from "../components/AdminUI";

function HealthFact({ label, children }) {
  return (
    <div>
      <dt className="text-sm text-[#A1A1AA]">{label}</dt>
      <dd className="mt-1 text-sm font-medium text-[#F5F5F5]">{children}</dd>
    </div>
  );
}

function statusLabel(status) {
  return {
    operational: "Available",
    connected: "Connected",
    available: "Available",
    configured_unverified: "Configured · not verified",
    not_configured: "Not configured",
    unmonitored: "Not monitored",
    unavailable: "Unavailable",
    disconnected: "Disconnected",
    degraded: "Degraded",
  }[status] || status || "Unavailable";
}

export default function AdminHealth() {
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [lastUpdated, setLastUpdated] = useState(null);

  const fetchHealth = useCallback(async (signal) => {
    setLoading(true);
    setError("");
    try {
      const response = await adminApi.get("/admin/system/health", { signal });
      setData(response.data);
      setLastUpdated(response.data.last_successful_at || new Date().toISOString());
    } catch (err) {
      if (!signal?.aborted) setError(adminErrMsg(err));
    } finally {
      if (!signal?.aborted) setLoading(false);
    }
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    fetchHealth(controller.signal);
    return () => controller.abort();
  }, [fetchHealth]);

  const errors = data?.recent_errors || [];
  const services = data?.ai_services || [];
  const storageAvailable = data?.disk_total_bytes != null;

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h2 className="text-2xl font-semibold tracking-tight text-[#F5F5F5]">System Activity</h2>
          <p className="mt-1 text-sm text-[#A1A1AA]">Service health and recorded system errors.</p>
        </div>
        <div className="flex flex-wrap items-center justify-end gap-3">
          <span className="text-sm text-[#A1A1AA]" aria-live="polite">
            {lastUpdated ? `Last successful check · ${fmtDateTime(lastUpdated)}` : "Not checked yet"}
          </span>
          <button
            type="button"
            onClick={() => fetchHealth()}
            disabled={loading}
            aria-label="Refresh system health"
            className="inline-flex min-h-10 items-center gap-2 rounded-md border border-neutral-800 bg-[#101010] px-4 text-sm font-medium text-[#F5F5F5] hover:border-[#D4AF37]/50 hover:text-[#D4AF37] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#D4AF37] disabled:cursor-not-allowed disabled:opacity-50"
          >
            <RefreshCw size={15} className={loading ? "animate-spin" : ""} />
            Refresh
          </button>
        </div>
      </div>

      {error && (
        <div role="alert" className="rounded-md border border-rose-500/30 bg-rose-950/15 px-4 py-3 text-sm text-rose-200">
          {data ? `Refresh failed: ${error}. Showing the last successful check.` : error}
        </div>
      )}
      {loading && !data && (
        <div role="status" className="rounded-lg border border-neutral-800 bg-[#171717] px-5 py-8 text-sm text-[#A1A1AA]">
          Checking system health…
        </div>
      )}
      {!data && !loading && error && (
        <div className="rounded-lg border border-neutral-800 bg-[#171717] px-5 py-5 text-sm text-[#A1A1AA]">
          Use Refresh to try again.
        </div>
      )}

      {data && (
        <div className="grid grid-cols-1 gap-4 xl:grid-cols-2">
          <Panel title="Backend API Health">
            <div className="flex flex-wrap items-center justify-between gap-4">
              <StatusBadge status={data.api_status} label={statusLabel(data.api_status)} />
              <dl className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <HealthFact label="Response time">
                  {data.api_latency_ms == null ? "Not reported" : `${data.api_latency_ms} ms`}
                </HealthFact>
                <HealthFact label="Last successful check">
                  {fmtDateTime(data.last_successful_at || lastUpdated)}
                </HealthFact>
              </dl>
            </div>
          </Panel>

          <Panel title="Database Health">
            <div className="flex flex-wrap items-center justify-between gap-4">
              <StatusBadge status={data.database_status} label={statusLabel(data.database_status)} />
              <HealthFact label="Query response time">
                {data.database_latency_ms == null ? "Not available" : `${data.database_latency_ms} ms`}
              </HealthFact>
            </div>
          </Panel>

          <Panel title="Recording Storage">
            <div className="flex flex-wrap items-start justify-between gap-4">
              <StatusBadge status={data.storage_status} label={statusLabel(data.storage_status)} />
              <dl className="grid min-w-0 flex-1 grid-cols-1 gap-4 sm:grid-cols-2">
                <HealthFact label="Provider">{data.storage_provider || "Not reported"}</HealthFact>
                <HealthFact label="Capacity">
                  {storageAvailable
                    ? `${fmtBytes(data.disk_used_bytes)} used · ${fmtBytes(data.disk_free_bytes)} free of ${fmtBytes(data.disk_total_bytes)}`
                    : "Not available"}
                </HealthFact>
              </dl>
            </div>
          </Panel>

          {data.worker && (
            <Panel title="Background Worker">
              <div className="flex flex-wrap items-start justify-between gap-4">
                <div>
                  <StatusBadge status={data.worker.status} label={statusLabel(data.worker.status)} />
                  <p className="mt-2 text-sm text-[#A1A1AA]">
                    {data.worker.heartbeat_monitored
                      ? "Worker health is monitored."
                      : "The worker is configured, but its process heartbeat is not monitored."}
                  </p>
                </div>
                <dl className="grid flex-1 grid-cols-1 gap-4 sm:grid-cols-3">
                  <HealthFact label="Pending jobs">{data.worker.queued_jobs}</HealthFact>
                  <HealthFact label="Processing">{data.worker.processing_jobs}</HealthFact>
                  <HealthFact label="Failed jobs">{data.worker.failed_jobs}</HealthFact>
                </dl>
              </div>
            </Panel>
          )}

          <Panel title="AI and Upscaling Services">
            {services.length === 0 ? (
              <EmptyState title="Service status is unavailable" />
            ) : (
              <ul className="divide-y divide-neutral-800/80">
                {services.map((service) => {
                  const serviceGroup = service.name === "Gemini API" ? "AI services" : "Upscaling";
                  const lastFailure = errors.find((item) => item.service === serviceGroup);
                  return (
                    <li key={service.name} className="flex flex-wrap items-start justify-between gap-3 py-3 first:pt-0 last:pb-0">
                      <div className="flex min-w-0 items-start gap-3">
                        <Sparkles size={17} className="mt-0.5 shrink-0 text-[#D4AF37]" />
                        <div>
                          <h3 className="text-sm font-medium text-[#F5F5F5]">{service.name}</h3>
                          <p className="mt-1 text-sm text-[#A1A1AA]">
                            {lastFailure
                              ? `Last recorded failure · ${fmtDateTime(lastFailure.created_at)}`
                              : service.status === "configured_unverified"
                                ? "Configuration is present; connection has not been tested."
                                : service.status === "not_configured"
                                  ? "Configuration is missing."
                                  : "Service is not available."}
                          </p>
                        </div>
                      </div>
                      <StatusBadge status={service.status} label={statusLabel(service.status)} />
                    </li>
                  );
                })}
              </ul>
            )}
          </Panel>

          <Panel title="System Error History" className="xl:col-span-2">
            {errors.length === 0 ? (
              <EmptyState
                title={data.database_status === "connected" ? "No recent system errors" : "Error history is unavailable"}
                message={data.database_status === "connected"
                  ? "Recorded server errors will appear here."
                  : "The database is disconnected, so saved error history cannot be checked."}
              />
            ) : (
              <ul className="divide-y divide-neutral-800/80">
                {errors.map((item) => (
                  <li key={item.id} className="grid grid-cols-1 gap-2 py-4 first:pt-0 last:pb-0 md:grid-cols-[1fr_auto] md:items-start">
                    <div className="flex min-w-0 items-start gap-3">
                      <AlertTriangle size={17} className="mt-0.5 shrink-0 text-rose-300" />
                      <div>
                        <p className="text-sm font-medium text-[#F5F5F5]">{item.description}</p>
                        <p className="mt-1 text-sm text-[#A1A1AA]">
                          {item.type} · {item.service} · {fmtDateTime(item.created_at)}
                        </p>
                      </div>
                    </div>
                    <StatusBadge status={item.severity} label={item.severity} />
                  </li>
                ))}
              </ul>
            )}
          </Panel>
        </div>
      )}
    </div>
  );
}
