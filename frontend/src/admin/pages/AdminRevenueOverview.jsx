import { useCallback, useEffect, useState } from "react";
import { DollarSign, Search } from "lucide-react";
import {
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import toast from "react-hot-toast";
import { Link } from "react-router-dom";
import { adminApi, adminErrMsg, downloadAdminCsv } from "../adminApi";
import { useAdminAuth } from "../AdminAuthContext";
import { useAdminDateFilter } from "../components/AdminLayout";
import {
  EmptyState,
  ErrorState,
  ExportButton,
  fmtCurrency,
  fmtDateTime,
  fmtNumber,
  Pagination,
  Panel,
  RefreshControl,
  StatCard,
  StatusBadge,
} from "../components/AdminUI";

export default function AdminRevenueOverview() {
  const { admin } = useAdminAuth();
  const { queryParams } = useAdminDateFilter();
  const [analytics, setAnalytics] = useState(null);
  const [payments, setPayments] = useState(null);
  const [statusFilter, setStatusFilter] = useState("");
  const [search, setSearch] = useState("");
  const [page, setPage] = useState(1);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [lastUpdated, setLastUpdated] = useState(null);
  const [refreshVersion, setRefreshVersion] = useState(0);
  const [exporting, setExporting] = useState(false);

  const fetchRevenue = useCallback(async (signal) => {
    setLoading(true);
    setError("");
    try {
      const [revenueResponse, paymentResponse] = await Promise.all([
        adminApi.get("/admin/analytics/revenue", { signal, params: queryParams }),
        adminApi.get("/admin/payments", {
          signal,
          params: {
            ...queryParams,
            status: statusFilter || undefined,
            search: search.trim() || undefined,
            page,
            page_size: 15,
          },
        }),
      ]);
      setAnalytics(revenueResponse.data);
      setPayments(paymentResponse.data);
      setLastUpdated(new Date().toISOString());
    } catch (err) {
      if (!signal?.aborted) setError(adminErrMsg(err));
    } finally {
      if (!signal?.aborted) setLoading(false);
    }
  }, [queryParams.range, queryParams.start_date, queryParams.end_date, statusFilter, search, page]);

  useEffect(() => {
    const controller = new AbortController();
    const timer = window.setTimeout(() => fetchRevenue(controller.signal), 180);
    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [fetchRevenue, refreshVersion]);

  const exportPayments = async () => {
    setExporting(true);
    try {
      await downloadAdminCsv(
        "/admin/export/revenue",
        { ...queryParams, status: statusFilter || undefined, search: search.trim() || undefined },
        "vertexrecord_revenue.csv",
      );
      toast.success("Payment report exported");
    } catch (err) {
      toast.error(adminErrMsg(err));
    } finally {
      setExporting(false);
    }
  };

  const summary = analytics?.summary || {};
  const statusCounts = analytics?.status_breakdown || [];
  const succeeded = statusCounts.find((item) => item.status === "succeeded");
  const refunds = analytics?.refunds || {};
  const planData = analytics?.by_plan || [];
  const chartData = (analytics?.daily_series || []).map((item) => ({
    date: item.date,
    revenue: Number((item.revenue_cents / 100).toFixed(2)),
    refunds: Number((item.refunds_cents / 100).toFixed(2)),
  }));
  const items = payments?.items || [];
  const canViewUsers = admin?.permissions?.includes("*") || admin?.permissions?.includes("users:read");

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h2 className="text-xl font-semibold tracking-tight text-[#F5F5F5]">Revenue & Payments</h2>
          <p className="mt-1 text-sm text-[#A1A1AA]">Persisted payment records, transaction references, and refunds.</p>
        </div>
        <div className="flex flex-wrap items-center gap-3">
          <RefreshControl
            onRefresh={() => setRefreshVersion((version) => version + 1)}
            loading={loading}
            lastUpdated={lastUpdated}
          />
          <ExportButton onClick={exportPayments} loading={exporting} label="Export CSV" />
        </div>
      </div>

      <div role="note" className="rounded-md border border-amber-500/30 bg-amber-500/5 px-4 py-3 text-xs leading-5 text-amber-200">
        Billing integration is pending: the application has no payment gateway or transaction-ingestion endpoint. Values below reflect only Payment rows already persisted in the backend and are not independently verified against a provider.
      </div>

      {error ? (
        <ErrorState message={error} onRetry={() => setRefreshVersion((version) => version + 1)} />
      ) : (
        <>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-5">
            <StatCard
              loading={loading}
              title="Monthly revenue"
              value={summary.has_billing_data ? fmtCurrency(summary.revenue_this_month_cents) : "Pending"}
              subtitle="Succeeded payments this calendar month"
              icon={DollarSign}
              highlight
            />
            <StatCard
              loading={loading}
              title="Annual revenue"
              value={summary.has_billing_data ? fmtCurrency(summary.revenue_this_year_cents) : "Pending"}
              subtitle="Succeeded payments this calendar year"
              icon={DollarSign}
            />
            <StatCard
              loading={loading}
              title="Successful payments"
              value={fmtNumber(succeeded?.count)}
              subtitle={`${fmtCurrency(succeeded?.amount_cents)} in selected range`}
              icon={DollarSign}
            />
            <StatCard
              loading={loading}
              title="Failed payments"
              value={fmtNumber(statusCounts.find((item) => item.status === "failed")?.count)}
              subtitle="In selected range"
              icon={DollarSign}
            />
            <StatCard
              loading={loading}
              title="Refund records"
              value={fmtNumber(refunds.count)}
              subtitle={`${fmtCurrency(refunds.amount_cents)} in selected range`}
              icon={DollarSign}
            />
          </div>

          <Panel title="Revenue and refunds over time" subtitle="Amounts are based on persisted payment status and refund fields.">
            {loading ? (
              <div className="h-64 animate-pulse rounded bg-neutral-900" />
            ) : chartData.length === 0 ? (
              <EmptyState
                title="No payment records in this range"
                message="The chart will reflect verified Payment rows when they are present."
              />
            ) : (
              <div className="h-64" role="img" aria-label="Bar chart comparing recorded revenue and refunds by date">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={chartData}>
                    <CartesianGrid strokeDasharray="3 3" stroke="#262626" />
                    <XAxis dataKey="date" stroke="#A1A1AA" fontSize={11} />
                    <YAxis stroke="#A1A1AA" fontSize={11} />
                    <Tooltip
                      contentStyle={{ backgroundColor: "#101010", border: "1px solid #333", fontSize: 12 }}
                      labelStyle={{ color: "#F5F5F5" }}
                      formatter={(value) => [`$${Number(value).toFixed(2)}`]}
                    />
                    <Bar dataKey="revenue" name="Revenue" fill="#D4AF37" radius={[4, 4, 0, 0]} />
                    <Bar dataKey="refunds" name="Refunds" fill="#9A6B25" radius={[4, 4, 0, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            )}
          </Panel>

          <details className="rounded-lg border border-neutral-800/90 bg-[#171717]">
            <summary className="cursor-pointer px-5 py-4 text-sm font-semibold text-[#F5F5F5] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#D4AF37]">
              Revenue by subscription plan
            </summary>
            <div className="border-t border-neutral-800/80 p-5">
              {planData.length === 0 ? (
                <EmptyState title="No persisted plan revenue" message="Plan revenue will appear when payment records are available." />
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full min-w-[420px] text-left text-xs">
                    <thead>
                      <tr className="border-b border-neutral-800 text-[#A1A1AA]">
                        <th scope="col" className="pb-3 font-medium">Plan</th>
                        <th scope="col" className="pb-3 text-right font-medium">Successful transactions</th>
                        <th scope="col" className="pb-3 text-right font-medium">Recorded revenue</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-neutral-800/60">
                      {planData.map((item) => (
                        <tr key={item.plan}>
                          <th scope="row" className="py-3 font-medium text-[#F5F5F5]">{item.plan}</th>
                          <td className="py-3 text-right text-[#A1A1AA]">{fmtNumber(item.transactions)}</td>
                          <td className="py-3 text-right font-semibold text-[#D4AF37]">{fmtCurrency(item.revenue_cents)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          </details>

          <Panel title="Payment transactions" subtitle="Transaction rows shown here are actual persisted records.">
            <div className="mb-4 grid grid-cols-1 gap-3 sm:grid-cols-[minmax(220px,1fr)_200px]">
              <div className="relative">
                <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-[#A1A1AA]" />
                <input
                  type="search"
                  value={search}
                  onChange={(event) => {
                    setPage(1);
                    setSearch(event.target.value);
                  }}
                  placeholder="Search user, email, or transaction reference"
                  aria-label="Search payments"
                  className="min-h-10 w-full rounded-md border border-neutral-800 bg-[#101010] py-2 pl-9 pr-3 text-sm text-[#F5F5F5] placeholder-neutral-600 focus:border-[#D4AF37] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#D4AF37]"
                />
              </div>
              <label className="sr-only" htmlFor="payment-status-filter">Filter by payment status</label>
              <select
                id="payment-status-filter"
                value={statusFilter}
                onChange={(event) => {
                  setPage(1);
                  setStatusFilter(event.target.value);
                }}
                className="min-h-10 rounded-md border border-neutral-800 bg-[#101010] px-3 text-sm text-[#F5F5F5] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#D4AF37]"
              >
                <option value="">All statuses</option>
                <option value="succeeded">Succeeded</option>
                <option value="failed">Failed</option>
                <option value="refunded">Refunded</option>
                <option value="pending">Pending</option>
              </select>
            </div>

            {loading ? (
              <div className="space-y-2" aria-label="Loading payments">
                {[1, 2, 3].map((row) => <div key={row} className="h-12 animate-pulse rounded bg-neutral-900" />)}
              </div>
            ) : items.length === 0 ? (
              <EmptyState title="No payment transactions found" message="Try a different search, status, or date range." />
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full min-w-[920px] text-left text-xs">
                  <thead>
                    <tr className="border-b border-neutral-800 text-[#A1A1AA]">
                      <th scope="col" className="pb-3 pr-4 font-medium">User</th>
                      <th scope="col" className="pb-3 pr-4 font-medium">Plan / subscription</th>
                      <th scope="col" className="pb-3 pr-4 text-right font-medium">Amount / refund</th>
                      <th scope="col" className="pb-3 pr-4 font-medium">Status</th>
                      <th scope="col" className="pb-3 pr-4 font-medium">Provider reference</th>
                      <th scope="col" className="pb-3 font-medium">Paid / created</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-neutral-800/60">
                    {items.map((payment) => (
                      <tr key={payment.id} className="hover:bg-neutral-900/50">
                        <td className="max-w-[200px] py-3 pr-4">
                          {canViewUsers ? (
                            <Link to={`/admin/users/${payment.user_id}`} className="block truncate font-medium text-[#D4AF37] hover:underline">
                              {payment.user_name}
                            </Link>
                          ) : (
                            <div className="truncate font-medium text-[#F5F5F5]">{payment.user_name}</div>
                          )}
                          <div className="truncate text-[11px] text-[#A1A1AA]">{payment.email}</div>
                        </td>
                        <td className="max-w-[210px] py-3 pr-4">
                          <div className="truncate text-[#F5F5F5]">{payment.plan_name || "No plan recorded"}</div>
                          <div className="mt-1 truncate text-[10px] text-[#A1A1AA]">
                            {payment.subscription_id ? `Subscription ${payment.subscription_id}` : "No subscription linked"}
                          </div>
                        </td>
                        <td className="py-3 pr-4 text-right">
                          <div className="font-semibold text-[#D4AF37]">{fmtCurrency(payment.amount_cents, payment.currency)}</div>
                          {payment.refunded_amount_cents > 0 && (
                            <div className="mt-1 text-[11px] text-amber-300">Refund {fmtCurrency(payment.refunded_amount_cents, payment.currency)}</div>
                          )}
                        </td>
                        <td className="py-3 pr-4"><StatusBadge status={payment.status} /></td>
                        <td className="max-w-[200px] py-3 pr-4">
                          <div className="truncate text-[#F5F5F5]" title={payment.provider_ref || ""}>{payment.provider_ref || "—"}</div>
                          <div className="mt-1 text-[11px] text-[#A1A1AA]">{payment.provider || "Provider not recorded"}</div>
                        </td>
                        <td className="whitespace-nowrap py-3 text-[#A1A1AA]">{fmtDateTime(payment.paid_at || payment.created_at)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
            <Pagination
              page={payments?.page || 1}
              totalPages={payments?.total_pages || 1}
              total={payments?.total || 0}
              onPageChange={setPage}
            />
          </Panel>
        </>
      )}
    </div>
  );
}
