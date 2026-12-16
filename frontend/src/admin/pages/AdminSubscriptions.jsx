import { useCallback, useEffect, useState } from "react";
import { Crown, Search, Users } from "lucide-react";
import toast from "react-hot-toast";
import { adminApi, adminErrMsg, downloadAdminCsv } from "../adminApi";
import {
  EmptyState,
  ErrorState,
  ExportButton,
  fmtCurrency,
  fmtDateTime,
  fmtNumber,
  Pagination,
  Panel,
  StatCard,
  StatusBadge,
} from "../components/AdminUI";

export default function AdminSubscriptions() {
  const [data, setData] = useState(null);
  const [statusFilter, setStatusFilter] = useState("");
  const [search, setSearch] = useState("");
  const [page, setPage] = useState(1);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [exporting, setExporting] = useState(false);

  const fetchSubscriptions = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const res = await adminApi.get("/admin/subscriptions", {
        params: {
          status: statusFilter || undefined,
          search: search || undefined,
          page,
          page_size: 15,
        },
      });
      setData(res.data);
    } catch (err) {
      setError(adminErrMsg(err));
    } finally {
      setLoading(false);
    }
  }, [statusFilter, search, page]);

  useEffect(() => {
    const t = setTimeout(fetchSubscriptions, 200);
    return () => clearTimeout(t);
  }, [fetchSubscriptions]);

  const handleExport = async () => {
    setExporting(true);
    try {
      await downloadAdminCsv(
        "/admin/export/subscriptions",
        { status: statusFilter || undefined },
        "vertexrecord_subscriptions.csv"
      );
      toast.success("Premium members CSV exported");
    } catch (err) {
      toast.error(adminErrMsg(err));
    } finally {
      setExporting(false);
    }
  };

  if (error) return <ErrorState message={error} onRetry={fetchSubscriptions} />;

  const summary = data?.status_summary || {};
  const plans = data?.plan_distribution || [];
  const items = data?.items || [];

  return (
    <div className="space-y-6">
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <StatCard
          loading={loading}
          title="Active Premium"
          value={fmtNumber(summary.active || 0)}
          subtitle="Current active subscribers"
          icon={Crown}
          highlight
        />
        <StatCard
          loading={loading}
          title="Pending Payments"
          value={fmtNumber(summary.pending || 0)}
          subtitle="Awaiting confirmation"
          icon={Users}
        />
        <StatCard
          loading={loading}
          title="Cancelled"
          value={fmtNumber(summary.cancelled || 0)}
          subtitle="Churned subscriptions"
          icon={Users}
        />
        <StatCard
          loading={loading}
          title="Expired"
          value={fmtNumber(summary.expired || 0)}
          subtitle="Past renewal date"
          icon={Users}
        />
      </div>

      {plans.length > 0 && (
        <Panel title="Subscription Plan Distribution" subtitle="Breakdown across configured premium plans">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
            {plans.map((p) => (
              <div key={p.code} className="rounded-md border border-neutral-800 bg-[#101010] p-4">
                <div className="text-xs font-medium text-[#A1A1AA]">{p.name}</div>
                <div className="mt-1 text-xl font-semibold text-[#D4AF37]">{fmtNumber(p.count)}</div>
                <div className="mt-0.5 text-[11px] uppercase text-neutral-500">{p.billing_cycle}</div>
              </div>
            ))}
          </div>
        </Panel>
      )}

      <Panel
        title="Premium Subscriptions"
        subtitle="Subscription lifecycle, renewal dates, and payment status"
        action={<ExportButton onClick={handleExport} loading={exporting} />}
      >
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
              placeholder="Search subscriber name or email..."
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
            <option value="">All Statuses</option>
            <option value="active">Active</option>
            <option value="pending">Pending</option>
            <option value="cancelled">Cancelled</option>
            <option value="expired">Expired</option>
          </select>
        </div>

        {loading ? (
          <div className="space-y-2">
            {[1, 2, 3, 4].map((i) => (
              <div key={i} className="h-11 animate-pulse rounded bg-neutral-900" />
            ))}
          </div>
        ) : items.length === 0 ? (
          <EmptyState
            title="No subscription records found"
            message="Verified subscription records will appear here when users subscribe to a premium plan."
          />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-neutral-800 text-[#A1A1AA]">
                  <th className="pb-2.5 pr-3 font-medium">User</th>
                  <th className="pb-2.5 pr-3 font-medium">Plan</th>
                  <th className="pb-2.5 pr-3 font-medium">Start Date</th>
                  <th className="pb-2.5 pr-3 font-medium">Expiry / Renewal</th>
                  <th className="pb-2.5 pr-3 font-medium">Payment Status</th>
                  <th className="pb-2.5 font-medium">Subscription Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-neutral-800/60">
                {items.map((s) => (
                  <tr key={s.id} className="hover:bg-neutral-900/50">
                    <td className="py-2.5 pr-3">
                      <div className="font-medium text-[#F5F5F5]">{s.user_name}</div>
                      <div className="text-[11px] text-[#A1A1AA]">{s.email}</div>
                    </td>
                    <td className="py-2.5 pr-3 text-[#D4AF37]">
                      {s.plan_name} ({fmtCurrency(s.price_cents)}/{s.billing_cycle})
                    </td>
                    <td className="py-2.5 pr-3 text-[#A1A1AA] whitespace-nowrap">{fmtDateTime(s.started_at)}</td>
                    <td className="py-2.5 pr-3 text-[#A1A1AA] whitespace-nowrap">{fmtDateTime(s.expires_at)}</td>
                    <td className="py-2.5 pr-3">
                      <StatusBadge status={s.payment_status} />
                    </td>
                    <td className="py-2.5">
                      <StatusBadge status={s.subscription_status} />
                    </td>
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
    </div>
  );
}
