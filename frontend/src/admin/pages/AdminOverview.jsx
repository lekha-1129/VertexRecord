import { useCallback, useEffect, useState } from "react";
import {
  Activity,
  Clock,
  Crown,
  DollarSign,
  Film,
  HardDrive,
  Monitor,
  UserCheck,
  UserPlus,
  Users,
} from "lucide-react";
import {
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
import { adminApi, adminErrMsg } from "../adminApi";
import { useAdminDateFilter } from "../components/AdminLayout";
import {
  EmptyState,
  ErrorState,
  fmtBytes,
  fmtCurrency,
  fmtDateTime,
  fmtDuration,
  fmtNumber,
  Panel,
  StatCard,
  StatusBadge,
} from "../components/AdminUI";

const GOLD_PALETTE = ["#D4AF37", "#B89645", "#8C7030", "#5C491F", "#404040"];

export default function AdminOverview() {
  const { queryParams } = useAdminDateFilter();
  const [data, setData] = useState(null);
  const [activity, setActivity] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  const fetchOverview = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const [ovRes, actRes] = await Promise.all([
        adminApi.get("/admin/dashboard/overview", { params: queryParams }),
        adminApi.get("/admin/activity", { params: { page: 1, page_size: 10 } }),
      ]);
      setData(ovRes.data);
      setActivity(actRes.data?.items || []);
    } catch (err) {
      setError(adminErrMsg(err));
    } finally {
      setLoading(false);
    }
  }, [queryParams.range, queryParams.start_date, queryParams.end_date]);

  useEffect(() => {
    fetchOverview();
  }, [fetchOverview]);

  if (error) return <ErrorState message={error} onRetry={fetchOverview} />;

  const u = data?.users || {};
  const r = data?.recordings || {};
  const res = data?.resolutions || {};
  const sub = data?.subscriptions || {};
  const rev = data?.revenue || {};

  const tierPie = [
    { name: "Free Users", value: sub.total_free_users || 0 },
    { name: "Premium Subscribers", value: sub.total_premium_subscribers || 0 },
  ];

  return (
    <div className="space-y-6">
      {/* A. User Analytics */}
      <div>
        <h2 className="mb-3 text-xs font-semibold uppercase tracking-widest text-[#D4AF37]">
          User Analytics
        </h2>
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <StatCard
            loading={loading}
            title="Total Registered Users"
            value={fmtNumber(u.total_registered)}
            subtitle={`${fmtNumber(u.total_logged_in)} logged in`}
            growth={u.growth_pct}
            icon={Users}
            highlight
          />
          <StatCard
            loading={loading}
            title={`Active Now (${data?.active_window_minutes || 15}m)`}
            value={fmtNumber(u.currently_active)}
            subtitle={`DAU ${fmtNumber(u.dau)} · MAU ${fmtNumber(u.mau)}`}
            icon={UserCheck}
          />
          <StatCard
            loading={loading}
            title="New Registrations"
            value={fmtNumber(u.new_in_range)}
            subtitle={`Today ${fmtNumber(u.new_today)} · Week ${fmtNumber(u.new_this_week)} · Month ${fmtNumber(u.new_this_month)}`}
            growth={u.growth_pct}
            icon={UserPlus}
          />
          <StatCard
            loading={loading}
            title="Inactive Users"
            value={fmtNumber(u.inactive_users)}
            subtitle="No activity in 30d or suspended"
            icon={Activity}
          />
        </div>
      </div>

      {/* B. Recording Analytics */}
      <div>
        <h2 className="mb-3 text-xs font-semibold uppercase tracking-widest text-[#D4AF37]">
          Recording Analytics
        </h2>
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <StatCard
            loading={loading}
            title="Recordings (Period)"
            value={fmtNumber(r.total_in_range)}
            subtitle={`${fmtNumber(r.total_all_time)} all-time`}
            growth={r.growth_pct}
            icon={Film}
            highlight
          />
          <StatCard
            loading={loading}
            title="Today / This Week"
            value={`${fmtNumber(r.created_today)} / ${fmtNumber(r.created_this_week)}`}
            subtitle={`${fmtNumber(r.total_sessions)} sessions in period`}
            icon={Film}
          />
          <StatCard
            loading={loading}
            title="Recording Duration"
            value={fmtDuration(r.total_duration_seconds)}
            subtitle={`Avg ${fmtDuration(r.avg_duration_seconds)} per video`}
            icon={Clock}
          />
          <StatCard
            loading={loading}
            title="Storage Consumed"
            value={fmtBytes(r.total_storage_bytes)}
            subtitle={`Avg ${fmtBytes(r.avg_storage_per_user_bytes)} / user`}
            icon={HardDrive}
          />
        </div>
      </div>

      {/* C & D. Resolution Breakdown + Premium Membership */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
        <Panel
          className="lg:col-span-2"
          title="Actual Captured Video Resolutions"
          subtitle={
            res.most_popular
              ? `Most popular: ${res.most_popular} (measured from captured video dimensions)`
              : "Measured from actual captured video dimensions"
          }
        >
          {loading ? (
            <div className="h-64 animate-pulse rounded bg-neutral-900" />
          ) : (res.breakdown || []).length === 0 ? (
            <EmptyState
              title="No recording resolution data yet"
              message="Resolution metrics will appear once users create recordings."
            />
          ) : (
            <div className="grid grid-cols-1 gap-6 md:grid-cols-2">
              <div className="h-64">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={res.breakdown} layout="vertical" margin={{ left: 10, right: 20 }}>
                    <CartesianGrid strokeDasharray="3 3" stroke="#262626" />
                    <XAxis type="number" stroke="#A1A1AA" fontSize={11} />
                    <YAxis dataKey="resolution" type="category" width={115} stroke="#A1A1AA" fontSize={11} />
                    <Tooltip
                      contentStyle={{ backgroundColor: "#101010", border: "1px solid #333", fontSize: 12 }}
                      labelStyle={{ color: "#D4AF37" }}
                    />
                    <Bar dataKey="sessions" name="Sessions" fill="#D4AF37" radius={[0, 4, 4, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
              <div className="space-y-2.5 self-center">
                {res.breakdown.map((item, i) => (
                  <div
                    key={item.resolution}
                    className="flex items-center justify-between rounded border border-neutral-800 bg-[#101010] px-3 py-2 text-xs"
                  >
                    <div className="flex items-center gap-2">
                      <span
                        className="h-2.5 w-2.5 rounded-sm"
                        style={{ backgroundColor: GOLD_PALETTE[i % GOLD_PALETTE.length] }}
                      />
                      <span className="font-medium text-[#F5F5F5]">{item.resolution}</span>
                    </div>
                    <div className="text-right text-[#A1A1AA]">
                      <span className="font-semibold text-[#D4AF37]">{item.sessions}</span> sessions ·{" "}
                      {item.unique_users} users ({item.percentage}%)
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}
        </Panel>

        <Panel
          title="Free vs Premium Split"
          subtitle={`Conversion rate: ${sub.conversion_rate_pct ?? 0}%`}
        >
          {loading ? (
            <div className="h-64 animate-pulse rounded bg-neutral-900" />
          ) : (u.total_registered || 0) === 0 ? (
            <EmptyState title="No users yet" message="User tier split will appear once users register." />
          ) : (
            <div className="flex flex-col items-center">
              <div className="h-48 w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <PieChart>
                    <Pie
                      data={tierPie}
                      dataKey="value"
                      nameKey="name"
                      cx="50%"
                      cy="50%"
                      innerRadius={48}
                      outerRadius={72}
                      paddingAngle={3}
                    >
                      <Cell fill="#3f3f46" />
                      <Cell fill="#D4AF37" />
                    </Pie>
                    <Tooltip
                      contentStyle={{ backgroundColor: "#101010", border: "1px solid #333", fontSize: 12 }}
                    />
                  </PieChart>
                </ResponsiveContainer>
              </div>
              <div className="mt-2 grid w-full grid-cols-2 gap-2 text-xs">
                <div className="rounded border border-neutral-800 bg-[#101010] p-2.5">
                  <div className="text-[#A1A1AA]">Free Users</div>
                  <div className="mt-1 text-base font-semibold text-[#F5F5F5]">
                    {fmtNumber(sub.total_free_users)} ({sub.free_pct}%)
                  </div>
                </div>
                <div className="rounded border border-[#D4AF37]/30 bg-[#D4AF37]/5 p-2.5">
                  <div className="text-[#D4AF37]">Premium</div>
                  <div className="mt-1 text-base font-semibold text-[#D4AF37]">
                    {fmtNumber(sub.total_premium_subscribers)} ({sub.premium_pct}%)
                  </div>
                </div>
              </div>
            </div>
          )}
        </Panel>
      </div>

      {/* E. Premium & Revenue Summary */}
      <div>
        <h2 className="mb-3 text-xs font-semibold uppercase tracking-widest text-[#D4AF37]">
          Premium & Verified Revenue Overview
        </h2>
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <StatCard
            loading={loading}
            title="Active / New Subscriptions"
            value={fmtNumber(sub.active_subscriptions)}
            subtitle={`New: ${fmtNumber(sub.new_subscriptions)} · Cancelled: ${fmtNumber(sub.cancelled_subscriptions)} · Expired: ${fmtNumber(sub.expired_subscriptions)}`}
            icon={Crown}
          />
          <StatCard
            loading={loading}
            title="MRR (Active Plans)"
            value={fmtCurrency(sub.mrr_cents)}
            subtitle="Calculated from active subscriptions"
            icon={DollarSign}
            highlight
          />
          <StatCard
            loading={loading}
            title="Total Verified Revenue"
            value={fmtCurrency(rev.total_revenue_cents)}
            subtitle={`Today ${fmtCurrency(rev.revenue_today_cents)} · Month ${fmtCurrency(rev.revenue_this_month_cents)}`}
            growth={rev.growth_pct}
            icon={DollarSign}
          />
          <StatCard
            loading={loading}
            title="Monthly / Annual / Refunds"
            value={`${fmtCurrency(rev.monthly_subscription_revenue_cents)} / ${fmtCurrency(rev.annual_subscription_revenue_cents)}`}
            subtitle={`Refunds: ${fmtCurrency(rev.refunds_cents)}`}
            icon={Monitor}
          />
        </div>
      </div>

      {/* Recent Activity */}
      <Panel title="Recent Platform Activity" subtitle="Latest registrations, logins, recordings, and account events">
        {loading ? (
          <div className="space-y-2">
            {[1, 2, 3, 4].map((i) => (
              <div key={i} className="h-10 animate-pulse rounded bg-neutral-900" />
            ))}
          </div>
        ) : activity.length === 0 ? (
          <EmptyState title="No recent activity" message="Platform events will appear here as users interact with VertexRecord." />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-neutral-800 text-[#A1A1AA]">
                  <th className="pb-2.5 font-medium">Event</th>
                  <th className="pb-2.5 font-medium">Description</th>
                  <th className="pb-2.5 font-medium">User</th>
                  <th className="pb-2.5 font-medium">Timestamp</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-neutral-800/60">
                {activity.map((item) => (
                  <tr key={item.id} className="hover:bg-neutral-900/50">
                    <td className="py-2.5 pr-3">
                      <StatusBadge status={item.event_type.replace(/_/g, " ")} />
                    </td>
                    <td className="py-2.5 pr-3 text-[#F5F5F5]">{item.description}</td>
                    <td className="py-2.5 pr-3 text-[#A1A1AA]">{item.user_email || "System"}</td>
                    <td className="py-2.5 text-[#A1A1AA] whitespace-nowrap">{fmtDateTime(item.created_at)}</td>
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
