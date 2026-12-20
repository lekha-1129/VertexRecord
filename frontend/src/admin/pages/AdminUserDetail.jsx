import { useCallback, useEffect, useState } from "react";
import { Link, useLocation, useParams, useSearchParams } from "react-router-dom";
import { ArrowLeft, ShieldAlert, ShieldCheck } from "lucide-react";
import toast from "react-hot-toast";
import { adminApi, adminErrMsg } from "../adminApi";
import {
  ConfirmModal,
  EmptyState,
  ErrorState,
  fmtBytes,
  fmtDateTime,
  fmtDuration,
  Pagination,
  Panel,
  RefreshControl,
  StatusBadge,
} from "../components/AdminUI";

const TABS = ["overview", "recordings", "activity", "storage", "membership"];
const TAB_LABELS = {
  overview: "Overview",
  recordings: "Recordings",
  activity: "Activity",
  storage: "Storage",
  membership: "Membership",
};

export default function AdminUserDetail() {
  const { userId } = useParams();
  const location = useLocation();
  const [searchParams, setSearchParams] = useSearchParams();
  const activeTab = TABS.includes(searchParams.get("tab")) ? searchParams.get("tab") : "overview";
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [lastUpdated, setLastUpdated] = useState(null);
  const [refreshVersion, setRefreshVersion] = useState(0);
  const [activity, setActivity] = useState(null);
  const [activityLoading, setActivityLoading] = useState(false);
  const [activityError, setActivityError] = useState("");
  const [activityPage, setActivityPage] = useState(1);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [statusUpdating, setStatusUpdating] = useState(false);

  const fetchUser = useCallback(async (signal) => {
    setLoading(true);
    setError("");
    try {
      const response = await adminApi.get(`/admin/users/${userId}`, { signal });
      setData(response.data);
      setLastUpdated(new Date().toISOString());
    } catch (err) {
      if (!signal?.aborted) setError(adminErrMsg(err));
    } finally {
      if (!signal?.aborted) setLoading(false);
    }
  }, [userId]);

  useEffect(() => {
    const controller = new AbortController();
    fetchUser(controller.signal);
    return () => controller.abort();
  }, [fetchUser, refreshVersion]);

  useEffect(() => {
    if (activeTab !== "activity") return undefined;
    const controller = new AbortController();
    setActivityLoading(true);
    setActivityError("");
    adminApi.get("/admin/user-activity", {
      signal: controller.signal,
      params: { user_id: userId, page: activityPage, page_size: 15 },
    })
      .then((response) => setActivity(response.data))
      .catch((err) => {
        if (!controller.signal.aborted) setActivityError(adminErrMsg(err));
      })
      .finally(() => {
        if (!controller.signal.aborted) setActivityLoading(false);
      });
    return () => controller.abort();
  }, [activeTab, activityPage, refreshVersion, userId]);

  const changeTab = (tab) => {
    const next = new URLSearchParams(searchParams);
    if (tab === "overview") next.delete("tab");
    else next.set("tab", tab);
    setSearchParams(next, { replace: true });
    if (tab === "activity") setActivityPage(1);
  };

  const handleStatusChange = async () => {
    if (!data?.user) return;
    const nextStatus = data.user.status === "suspended" ? "active" : "suspended";
    setStatusUpdating(true);
    try {
      await adminApi.patch(`/admin/users/${userId}/status`, { status: nextStatus });
      toast.success(`User ${nextStatus === "suspended" ? "suspended" : "reactivated"}`);
      setConfirmOpen(false);
      setRefreshVersion((version) => version + 1);
    } catch (err) {
      toast.error(adminErrMsg(err));
    } finally {
      setStatusUpdating(false);
    }
  };

  const user = data?.user;
  const returnTo = location.state?.returnTo || "/admin/users";

  if (error) {
    return (
      <div className="space-y-4">
        <Link to={returnTo} className="inline-flex items-center gap-2 text-sm text-[#A1A1AA] hover:text-[#D4AF37] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#D4AF37]">
          <ArrowLeft size={16} /> Back to users
        </Link>
        <ErrorState message={error} onRetry={() => setRefreshVersion((version) => version + 1)} />
      </div>
    );
  }

  if (loading && !data) {
    return (
      <div className="space-y-4" aria-label="Loading user details">
        <div className="h-10 animate-pulse rounded bg-neutral-900" />
        <div className="h-32 animate-pulse rounded bg-neutral-900" />
        <div className="h-64 animate-pulse rounded bg-neutral-900" />
      </div>
    );
  }

  if (!user) return <EmptyState title="User not found" message="This account may have been removed or is no longer available." />;

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="min-w-0">
          <Link to={returnTo} className="mb-3 inline-flex min-h-10 items-center gap-2 text-sm text-[#A1A1AA] hover:text-[#D4AF37] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#D4AF37]">
            <ArrowLeft size={16} /> Back to users
          </Link>
          <h2 className="break-words text-xl font-semibold tracking-tight text-[#F5F5F5]">{user.full_name}</h2>
          <p className="break-all text-sm text-[#A1A1AA]">{user.email}</p>
          <p className="mt-1 break-all font-mono text-[11px] text-neutral-500">ID: {user.id}</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <RefreshControl
            onRefresh={() => setRefreshVersion((version) => version + 1)}
            loading={loading || activityLoading}
            lastUpdated={lastUpdated}
          />
          <button
            type="button"
            onClick={() => setConfirmOpen(true)}
            className={`inline-flex min-h-10 items-center gap-2 rounded-md border px-3 text-xs font-medium focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#D4AF37] ${
              user.status === "suspended"
                ? "border-emerald-500/30 bg-emerald-500/10 text-emerald-300 hover:bg-emerald-500/20"
                : "border-rose-500/30 bg-rose-500/10 text-rose-300 hover:bg-rose-500/20"
            }`}
          >
            {user.status === "suspended" ? <ShieldCheck size={15} /> : <ShieldAlert size={15} />}
            {user.status === "suspended" ? "Reactivate account" : "Suspend account"}
          </button>
        </div>
      </div>

      <div role="tablist" aria-label="User details" className="flex overflow-x-auto border-b border-neutral-800">
        {TABS.map((tab) => (
          <button
            key={tab}
            type="button"
            role="tab"
            id={`user-tab-${tab}`}
            aria-selected={activeTab === tab}
            aria-controls="user-tab-panel"
            onClick={() => changeTab(tab)}
            className={`min-h-11 shrink-0 border-b-2 px-4 text-sm font-medium focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[#D4AF37] ${
              activeTab === tab
                ? "border-[#D4AF37] text-[#D4AF37]"
                : "border-transparent text-[#A1A1AA] hover:text-[#F5F5F5]"
            }`}
          >
            {TAB_LABELS[tab]}
          </button>
        ))}
      </div>

      <div id="user-tab-panel" role="tabpanel" aria-labelledby={`user-tab-${activeTab}`} className="min-h-64">
        {activeTab === "overview" && (
          <Panel title="Account overview" subtitle="Identity and sign-in information">
            <dl className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-3">
              <div>
                <dt className="text-xs text-[#A1A1AA]">Account status</dt>
                <dd className="mt-1"><StatusBadge status={user.status} /></dd>
              </div>
              <div>
                <dt className="text-xs text-[#A1A1AA]">Membership</dt>
                <dd className="mt-1"><StatusBadge status={user.membership} /></dd>
              </div>
              <div>
                <dt className="text-xs text-[#A1A1AA]">Registered</dt>
                <dd className="mt-1 text-sm text-[#F5F5F5]">{fmtDateTime(user.created_at)}</dd>
              </div>
              <div>
                <dt className="text-xs text-[#A1A1AA]">Last login</dt>
                <dd className="mt-1 text-sm text-[#F5F5F5]">{fmtDateTime(user.last_login_at)}</dd>
              </div>
              <div>
                <dt className="text-xs text-[#A1A1AA]">Last active</dt>
                <dd className="mt-1 text-sm text-[#F5F5F5]">{fmtDateTime(user.last_active_at)}</dd>
              </div>
              <div>
                <dt className="text-xs text-[#A1A1AA]">Login count</dt>
                <dd className="mt-1 text-sm text-[#F5F5F5]">{user.login_count ?? "—"}</dd>
              </div>
            </dl>
          </Panel>
        )}

        {activeTab === "recordings" && (
          <Panel title="Recording history" subtitle={`Most recent ${data.recordings.length} recordings returned by the API`}>
            {data.recordings.length === 0 ? (
              <EmptyState title="No recordings" message="This user has no saved recordings." />
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full min-w-[640px] text-left text-sm">
                  <thead>
                    <tr className="border-b border-neutral-800 text-[#A1A1AA]">
                      <th scope="col" className="pb-3 pr-4 font-medium">Title</th>
                      <th scope="col" className="pb-3 pr-4 font-medium">Created</th>
                      <th scope="col" className="pb-3 pr-4 font-medium">Resolution</th>
                      <th scope="col" className="pb-3 pr-4 font-medium">Duration</th>
                      <th scope="col" className="pb-3 font-medium">File size</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-neutral-800/60">
                    {data.recordings.map((recording) => (
                      <tr key={recording.id}>
                        <td className="py-3 pr-4 text-[#F5F5F5]">{recording.title}</td>
                        <td className="whitespace-nowrap py-3 pr-4 text-[#A1A1AA]">{fmtDateTime(recording.created_at)}</td>
                        <td className="py-3 pr-4 text-[#D4AF37]">
                          {recording.width && recording.height ? `${recording.width}×${recording.height}` : recording.quality || "—"}
                        </td>
                        <td className="whitespace-nowrap py-3 pr-4 text-[#A1A1AA]">{fmtDuration(recording.duration_seconds)}</td>
                        <td className="whitespace-nowrap py-3 text-[#A1A1AA]">{fmtBytes(recording.size_bytes)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </Panel>
        )}

        {activeTab === "activity" && (
          <Panel
            title="User activity"
            subtitle="Recorded account and recording events. Administrator audit events are kept separately."
            action={(
              <Link
                to={`/admin/users/activity?user_id=${encodeURIComponent(user.id)}`}
                className="inline-flex min-h-9 items-center rounded-md border border-neutral-800 px-3 text-xs font-medium text-[#D4AF37] hover:border-[#D4AF37]/50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#D4AF37]"
              >
                View activity log
              </Link>
            )}
          >
            {activityError ? (
              <ErrorState message={activityError} onRetry={() => setRefreshVersion((version) => version + 1)} />
            ) : activityLoading ? (
              <div className="space-y-2" aria-label="Loading activity">
                {[1, 2, 3].map((row) => <div key={row} className="h-14 animate-pulse rounded bg-neutral-900" />)}
              </div>
            ) : !activity?.items?.length ? (
              <EmptyState title="No user activity recorded" message="There are no recorded user events for this account." />
            ) : (
              <>
                <ol className="divide-y divide-neutral-800/70">
                  {activity.items.map((item) => (
                    <li key={item.id} className="flex flex-col gap-2 py-4 sm:flex-row sm:items-start sm:justify-between">
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          {item.severity && <StatusBadge status={item.severity} />}
                          <span className="text-sm font-medium capitalize text-[#D4AF37]">{item.event_type.replace(/_/g, " ")}</span>
                        </div>
                        <p className="mt-2 break-words text-sm text-[#F5F5F5]">{item.description}</p>
                      </div>
                      <time className="shrink-0 text-xs text-[#A1A1AA]">{fmtDateTime(item.created_at)}</time>
                    </li>
                  ))}
                </ol>
                <Pagination
                  page={activity.page}
                  totalPages={activity.total_pages}
                  total={activity.total}
                  onPageChange={setActivityPage}
                />
              </>
            )}
          </Panel>
        )}

        {activeTab === "storage" && (
          <Panel title="Storage usage" subtitle="Calculated from the saved recording metadata available to the platform.">
            <div className="rounded-md border border-[#D4AF37]/30 bg-[#D4AF37]/5 p-5">
              <p className="text-xs font-medium uppercase tracking-wide text-[#A1A1AA]">Recording storage</p>
              <p className="mt-2 text-3xl font-semibold text-[#D4AF37]">{fmtBytes(data.usage.total_storage_bytes)}</p>
              <p className="mt-2 text-sm text-[#A1A1AA]">
                {data.usage.total_recordings} saved recordings · {fmtDuration(data.usage.total_duration_seconds)} total duration
              </p>
            </div>
            <p className="mt-3 text-xs text-[#A1A1AA]">This total reflects recording metadata; it does not independently verify the presence of every stored file.</p>
          </Panel>
        )}

        {activeTab === "membership" && (
          <Panel title="Membership history" subtitle="Subscription status and dates. Payment details remain in Revenue & Payments.">
            {!data.subscriptions.length ? (
              <EmptyState title="No membership records" message="No subscription records are available for this user." />
            ) : (
              <div className="space-y-3">
                {data.subscriptions.map((subscription) => (
                  <article key={subscription.id} className="rounded-md border border-neutral-800 bg-[#101010] p-4">
                    <div className="flex flex-wrap items-start justify-between gap-3">
                      <div>
                        <h3 className="font-medium text-[#F5F5F5]">{subscription.plan_name}</h3>
                        <p className="mt-1 text-xs capitalize text-[#A1A1AA]">{subscription.billing_cycle} plan</p>
                      </div>
                      <StatusBadge status={subscription.status} />
                    </div>
                    <dl className="mt-4 grid grid-cols-1 gap-3 text-sm sm:grid-cols-3">
                      <div>
                        <dt className="text-xs text-[#A1A1AA]">Started</dt>
                        <dd className="mt-1 text-[#F5F5F5]">{fmtDateTime(subscription.started_at)}</dd>
                      </div>
                      <div>
                        <dt className="text-xs text-[#A1A1AA]">Expires</dt>
                        <dd className="mt-1 text-[#F5F5F5]">{fmtDateTime(subscription.expires_at)}</dd>
                      </div>
                      <div>
                        <dt className="text-xs text-[#A1A1AA]">Auto-renewal</dt>
                        <dd className="mt-1 text-[#F5F5F5]">{subscription.auto_renew ? "On" : "Off"}</dd>
                      </div>
                    </dl>
                  </article>
                ))}
              </div>
            )}
          </Panel>
        )}
      </div>

      <ConfirmModal
        open={confirmOpen}
        title={user.status === "suspended" ? "Reactivate user account?" : "Suspend user account?"}
        message={
          user.status === "suspended"
            ? `Reactivate ${user.email}? They will be able to sign in again.`
            : `Suspend ${user.email}? They will be blocked from signing in.`
        }
        confirmLabel={user.status === "suspended" ? "Reactivate account" : "Suspend account"}
        danger={user.status !== "suspended"}
        loading={statusUpdating}
        onConfirm={handleStatusChange}
        onCancel={() => setConfirmOpen(false)}
      />
    </div>
  );
}
