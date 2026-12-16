import { useCallback, useEffect, useState } from "react";
import { DollarSign, RefreshCw, Search } from "lucide-react";
import {
  Bar,
  BarChart,
  CartesianGrid,
  Legend,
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
  fmtCurrency,
  fmtDateTime,
  Pagination,
  Panel,
  StatCard,
  StatusBadge,
} from "../components/AdminUI";

export default function AdminRevenue() {
  const { queryParams } = useAdminDateFilter();
  const [analytics, setAnalytics] = useState(null);
  const [payments, setPayments] = useState(null);
  const [statusFilter, setStatusFilter] = useState("");
  const [search, setSearch] = useState("");
  const [page, setPage] = useState(1);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [exporting, setExporting] = useState(false);

  const fetchRevenue = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const [revRes, payRes] = await Promise.all([
        adminApi.get("/admin/analytics/revenue", { params: queryParams }),
        adminApi.get("/admin/payments", {
          params: {
            status: statusFilter || undefined,
            search: search || undefined,
            start_date: queryParams.start_date,
            end_date: queryParams.end_date,
            page,
            page_size: 15,
          },
        }),
      ]);
      setAnalytics(revRes.data);
      setPayments(payRes.data);
    } catch (err) {
      setError(adminErrMsg(err));
    } finally {
      setLoading(false);
    }
  }, [queryParams.range, queryParams.start_date, queryParams.end_date, statusFilter, search, page]);

  useEffect(() => {
    const t = setTimeout(fetchRevenue, 200);
    return () => clearTimeout(t);
  }, [fetchRevenue]);

  const handleExport = async () => {
    setExporting(true);
    try {
      await downloadAdminCsv(
        "/admin/export/revenue",
        {
          status: statusFilter || undefined,
          start_date: queryParams.start_date,
          end_date: queryParams.end_date,
        },
        "vertexrecord_revenue.csv"
      );
      toast.success("Revenue CSV exported");
    } catch (err) {
      toast.error(adminErrMsg(err));
    } finally {
      setExporting(false);
    }
  };

  if (error) return <ErrorState message={error} onRetry={fetchRevenue} />;

  const s = analytics?.summary || {};
  const chartData = (analytics?.daily_series || []).map((d) => ({
    date: d.date,
    revenue: Number((d.revenue_cents / 100).toFixed(2)),
    refunds: Number((d.refunds_cents / 100).toFixed(2)),
  }));
  const planData = (analytics?.by_plan || []).map((p) => ({
    plan: p.plan,
    revenue: Number((p.revenue_cents / 100).toFixed(2)),
    transactions: p.transactions,
  }));

  return (
    <div className="space-y-6">
      <div className="flex justify-end">
        <ExportButton onClick={handleExport} loading={exporting} label="Export Revenue CSV" />
      </div>

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <StatCard
          loading={loading}
          title="Total Verified Revenue"
          value={fmtCurrency(s.total_revenue_cents)}
          subtitle={`Today ${fmtCurrency(s.revenue_today_cents)}`}
          icon={DollarSign}
          highlight
        />
        <StatCard
          loading={loading}
          title="This Month"
          value={fmtCurrency(s.revenue_this_month_cents)}
          subtitle={`This Year ${fmtCurrency(s.revenue_this_year_cents)}`}
          growth={s.growth_pct}
          icon={DollarSign}
        />
        <StatCard
          loading={loading}
          title="Monthly vs Annual Plans"
          value={fmtCurrency(s.monthly_subscription_revenue_cents)}
          subtitle={`Annual: ${fmtCurrency(s.annual_subscription_revenue_cents)}`}
          icon={DollarSign}
        />
        <StatCard
          loading={loading}
          title="Refunds & Cancellations"
          value={fmtCurrency(s.refunds_cents)}
          subtitle={`${s.cancellations_count || 0} cancelled subscriptions`}
          icon={RefreshCw}
        />
      </div>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
        <Panel className="lg:col-span-2" title="Verified Revenue & Refunds Over Time" subtitle="Calculated strictly from verified payment records">
          {loading ? (
            <div className="h-64 animate-pulse rounded bg-neutral-900" />
          ) : chartData.length === 0 ? (
            <EmptyState
              title="No verified billing transactions yet"
              message="Revenue graphs will populate automatically once verified payment records exist."
            />
          ) : (
            <div className="h-64">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={chartData}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#262626" />
                  <XAxis dataKey="date" stroke="#A1A1AA" fontSize={11} />
                  <YAxis stroke="#A1A1AA" fontSize={11} />
                  <Tooltip contentStyle={{ backgroundColor: "#101010", border: "1px solid #333", fontSize: 12 }} />
                  <Legend />
                  <Bar dataKey="revenue" name="Revenue ($)" fill="#D4AF37" radius={[4, 4, 0, 0]} />
                  <Bar dataKey="refunds" name="Refunds ($)" fill="#EF4444" radius={[4, 4, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          )}
        </Panel>

        <Panel title="Revenue by Subscription Plan">
          {loading ? (
            <div className="h-64 animate-pulse rounded bg-neutral-900" />
          ) : planData.length === 0 ? (
            <EmptyState title="No plan revenue data" />
          ) : (
            <div className="space-y-3">
              {planData.map((p) => (
                <div key={p.plan} className="rounded border border-neutral-800 bg-[#101010] p-3 text-xs">
                  <div className="flex items-center justify-between">
                    <span className="font-medium text-[#F5F5F5]">{p.plan}</span>
                    <span className="font-semibold text-[#D4AF37]">${p.revenue.toFixed(2)}</span>
                  </div>
                  <div className="mt-1 text-[11px] text-[#A1A1AA]">{p.transactions} verified transactions</div>
                </div>
              ))}
            </div>
          )}
        </Panel>
      </div>

      <Panel title="Payment Transactions" subtitle="Successful, failed, pending, and refunded payment records">
        <div className="mb-4 flex flex-wrap items-center gap-3">
          <div className="relative flex-1 min-w-[220px]">
            <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-[#A1A1AA]" />
            <input
              type="text"
              value={search}
              onChange={(e) => {
                setPage(1);
                setSearch(e.target.value);
              }}
              placeholder="Search user, email, or reference..."
              className="w-full rounded-md border border-neutral-800 bg-[#101010] py-2 pl-9 pr-3 text-xs text-[#F5F5F5] placeholder-neutral-600 focus:border-[#D4AF37] focus:outline-none"
            />
          </div>
          <select
            value={statusFilter}
            onChange={(e) => {
              setPage(1);
              setStatusFilter(e.target.value);
            }}
            className="rounded-md border border-neutral-800 bg-[#101010] px-3 py-2 text-xs text-[#F5F5F5] focus:border-[#D4AF37] focus:outline-none"
          >
            <option value="">All Payment Statuses</option>
            <option value="succeeded">Succeeded</option>
            <option value="failed">Failed</option>
            <option value="refunded">Refunded</option>
            <option value="pending">Pending</option>
          </select>
        </div>

        {loading ? (
          <div className="space-y-2">
            {[1, 2, 3].map((i) => (
              <div key={i} className="h-11 animate-pulse rounded bg-neutral-900" />
            ))}
          </div>
        ) : (payments?.items || []).length === 0 ? (
          <EmptyState title="No payment transactions found" />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-neutral-800 text-[#A1A1AA]">
                  <th className="pb-2.5 pr-3 font-medium">User</th>
                  <th className="pb-2.5 pr-3 font-medium">Plan</th>
                  <th className="pb-2.5 pr-3 font-medium">Amount</th>
                  <th className="pb-2.5 pr-3 font-medium">Status</th>
                  <th className="pb-2.5 pr-3 font-medium">Provider</th>
                  <th className="pb-2.5 font-medium">Date</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-neutral-800/60">
                {payments.items.map((p) => (
                  <tr key={p.id} className="hover:bg-neutral-900/50">
                    <td className="py-2.5 pr-3">
                      <div className="font-medium text-[#F5F5F5]">{p.user_name}</div>
                      <div className="text-[11px] text-[#A1A1AA]">{p.email}</div>
                    </td>
                    <td className="py-2.5 pr-3 text-[#A1A1AA]">{p.plan_name || "—"}</td>
                    <td className="py-2.5 pr-3 font-semibold text-[#D4AF37]">
                      {fmtCurrency(p.amount_cents, p.currency)}
                    </td>
                    <td className="py-2.5 pr-3">
                      <StatusBadge status={p.status} />
                    </td>
                    <td className="py-2.5 pr-3 text-[#A1A1AA]">{p.provider || "—"}</td>
                    <td className="py-2.5 text-[#A1A1AA] whitespace-nowrap">
                      {fmtDateTime(p.paid_at || p.created_at)}
                    </td>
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
    </div>
  );
}
