import { createContext, useCallback, useContext, useEffect, useState } from "react";
import { NavLink, Outlet, useLocation, useNavigate } from "react-router-dom";
import {
  Bell,
  ChevronLeft,
  ChevronRight,
  ChevronDown,
  DollarSign,
  Film,
  HeartPulse,
  LayoutDashboard,
  LogOut,
  Menu,
  Settings,
  Shield,
  ShieldCheck,
  Users,
  X,
} from "lucide-react";
import { useAdminAuth } from "../AdminAuthContext";
import { adminApi, adminErrMsg } from "../adminApi";
import { DateRangeBar, fmtDateTime, StatusBadge } from "./AdminUI";

const AdminFilterCtx = createContext(null);
export const useAdminDateFilter = () => useContext(AdminFilterCtx);

const OVERVIEW_ITEM = {
  to: "/admin/dashboard",
  label: "Overview",
  icon: LayoutDashboard,
  permission: "analytics:read",
};

const NAV_ITEMS = [
  { to: "/admin/revenue", label: "Revenue & Payments", icon: DollarSign, permission: "revenue:read" },
  { to: "/admin/administrator-activity", label: "Administrator Activity", icon: ShieldCheck, permission: "admin_activity:read" },
  { to: "/admin/system-activity", label: "System Activity", icon: HeartPulse, permission: "system:read" },
  { to: "/admin/settings", label: "Settings", icon: Settings, permission: "settings:read" },
];

export default function AdminLayout() {
  const { admin, logout } = useAdminAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const [collapsed, setCollapsed] = useState(false);
  const [mobileOpen, setMobileOpen] = useState(false);
  const [openManagement, setOpenManagement] = useState(
    location.pathname.startsWith("/admin/users")
      ? "users"
      : location.pathname.startsWith("/admin/recordings") || location.pathname.startsWith("/admin/analytics")
        ? "recordings"
        : null,
  );
  const [range, setRange] = useState("30d");
  const [startDate, setStartDate] = useState("");
  const [endDate, setEndDate] = useState("");
  const [notifOpen, setNotifOpen] = useState(false);
  const [notifications, setNotifications] = useState([]);
  const [unreadCount, setUnreadCount] = useState(0);
  const [notificationError, setNotificationError] = useState("");
  const [notificationActionId, setNotificationActionId] = useState("");

  const hasPermission = (permission) =>
    admin?.permissions?.includes("*") || admin?.permissions?.includes(permission);
  const canSeeSystem = hasPermission("system:read");
  const canSeeNotifications = hasPermission("notifications:read");
  const visibleNavItems = NAV_ITEMS.filter((item) => hasPermission(item.permission));
  const currentNav = [OVERVIEW_ITEM, ...visibleNavItems].find((item) =>
    location.pathname.startsWith(item.to),
  ) || visibleNavItems[0];
  const userManagementActive = location.pathname.startsWith("/admin/users");
  const recordingManagementActive =
    location.pathname.startsWith("/admin/recordings") ||
    location.pathname.startsWith("/admin/analytics");
  const pageTitle = userManagementActive
    ? location.pathname.startsWith("/admin/users/activity")
      ? "User Activity Logs"
      : location.pathname.startsWith("/admin/users/premium")
        ? "Premium Members"
        : location.pathname.startsWith("/admin/users/")
          ? "User Details"
          : "Registered Users"
    : location.pathname.startsWith("/admin/recordings")
          ? "Recording Analytics"
          : location.pathname.startsWith("/admin/analytics")
            ? "Resolution Analytics"
            : location.pathname.startsWith("/admin/administrator-activity")
              ? "Administrator Activity"
              : location.pathname.startsWith("/admin/notifications")
                ? "Notification History"
              : location.pathname.startsWith("/admin/system-activity")
                ? "System Activity"
              : currentNav?.label || "Admin Console";

  useEffect(() => {
    if (userManagementActive) setOpenManagement("users");
    else if (recordingManagementActive) setOpenManagement("recordings");
  }, [userManagementActive, recordingManagementActive]);

  useEffect(() => {
    setMobileOpen(false);
  }, [location.pathname]);

  useEffect(() => {
    if (!mobileOpen) return undefined;
    const handleKeyDown = (event) => {
      if (event.key === "Escape") setMobileOpen(false);
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [mobileOpen]);

  const loadNotifications = useCallback(async (signal) => {
    if (!canSeeNotifications) {
      setNotifications([]);
      setUnreadCount(0);
      setNotificationError("");
      return;
    }
    try {
      const response = await adminApi.get("/admin/notifications", {
        signal,
        params: { page: 1, page_size: 10 },
      });
      setNotifications(response.data?.items || []);
      setUnreadCount(response.data?.unread_count || 0);
      setNotificationError("");
    } catch (error) {
      if (!signal?.aborted) setNotificationError(adminErrMsg(error));
    }
  }, [canSeeNotifications]);

  useEffect(() => {
    if (!canSeeNotifications) {
      setNotifications([]);
      setUnreadCount(0);
      return undefined;
    }
    const controller = new AbortController();
    loadNotifications(controller.signal);
    const timer = window.setInterval(() => loadNotifications(controller.signal), 30000);
    return () => {
      window.clearInterval(timer);
      controller.abort();
    };
  }, [canSeeNotifications, loadNotifications]);

  const markNotificationRead = async (notificationId) => {
    setNotificationActionId(notificationId);
    setNotificationError("");
    try {
      await adminApi.patch(`/admin/notifications/${notificationId}/read`);
      setNotifications((items) =>
        items.map((item) => item.id === notificationId ? { ...item, is_read: true } : item),
      );
      setUnreadCount((count) => Math.max(0, count - 1));
    } catch (error) {
      setNotificationError(adminErrMsg(error));
    } finally {
      setNotificationActionId("");
    }
  };

  const markAllNotificationsRead = async () => {
    setNotificationActionId("all");
    setNotificationError("");
    try {
      await adminApi.post("/admin/notifications/read-all");
      setNotifications((items) => items.map((item) => ({ ...item, is_read: true })));
      setUnreadCount(0);
    } catch (error) {
      setNotificationError(adminErrMsg(error));
    } finally {
      setNotificationActionId("");
    }
  };

  const openNotification = async (notification) => {
    if (!notification.is_read) await markNotificationRead(notification.id);
    setNotifOpen(false);
    navigate(notification.href || "/admin/system-activity");
  };

  const handleLogout = async () => {
    await logout();
    navigate("/admin/login", { replace: true });
  };

  const queryParams =
    range === "custom"
      ? { start_date: startDate || undefined, end_date: endDate || undefined }
      : { range };
  const showDateRange = [
    "/admin/dashboard",
    "/admin/recordings",
    "/admin/analytics",
    "/admin/revenue",
  ].some((path) => location.pathname.startsWith(path));
  const userNavItems = [
    { to: "/admin/users", label: "Registered Users", end: true, permission: "users:read" },
    { to: "/admin/users/activity", label: "User Activity Logs", permission: "user_activity:read" },
    { to: "/admin/users/premium", label: "Premium Members", permission: "subscriptions:read" },
  ].filter((item) => hasPermission(item.permission));
  const recordingNavItems = [
    { to: "/admin/recordings", label: "Recording Analytics", permission: "recordings:analytics" },
    { to: "/admin/analytics", label: "Resolution Analytics", permission: "resolutions:read" },
  ].filter((item) => hasPermission(item.permission));

  const renderNavItem = (item) => {
    const Icon = item.icon;
    return (
      <NavLink
        key={item.to}
        to={item.to}
        className={({ isActive }) =>
          `group relative flex items-center gap-3 rounded-md px-3 py-2.5 text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#D4AF37] ${
            isActive
              ? "bg-[#D4AF37]/10 text-[#D4AF37]"
              : "text-[#A1A1AA] hover:bg-neutral-900 hover:text-[#F5F5F5]"
          }`
        }
      >
        {({ isActive }) => (
          <>
            {isActive && (
              <span className="absolute left-0 top-1.5 bottom-1.5 w-0.5 rounded-r bg-[#D4AF37]" />
            )}
            <Icon size={17} className="shrink-0" />
            {(!collapsed || item.mobile) && <span className="truncate">{item.label}</span>}
          </>
        )}
      </NavLink>
    );
  };

  const SidebarContent = ({ mobile = false }) => (
    <div className="flex h-full flex-col bg-[#101010] border-r border-neutral-800/90">
      <div className="flex h-16 items-center justify-between border-b border-neutral-800/80 px-4">
        <div className="flex items-center gap-2.5 overflow-hidden">
          <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-md border border-[#D4AF37]/40 bg-[#D4AF37]/10 text-[#D4AF37]">
            <Shield size={16} />
          </div>
          {(!collapsed || mobile) && (
            <div className="min-w-0">
              <div className="truncate text-sm font-semibold tracking-wide text-[#F5F5F5]">
                VertexRecord
              </div>
              <div className="text-[10px] font-medium uppercase tracking-widest text-[#D4AF37]">
                Admin Console
              </div>
            </div>
          )}
        </div>
        {!mobile && (
          <button
            type="button"
            onClick={() => setCollapsed((c) => !c)}
            className="hidden lg:inline-flex rounded p-1 text-[#A1A1AA] hover:bg-neutral-800 hover:text-[#F5F5F5]"
            aria-label="Toggle sidebar"
          >
            {collapsed ? <ChevronRight size={16} /> : <ChevronLeft size={16} />}
          </button>
        )}
        {mobile && (
          <button
            type="button"
            onClick={() => setMobileOpen(false)}
            aria-label="Close navigation"
            className="rounded p-1 text-[#A1A1AA] hover:text-[#F5F5F5]"
          >
            <X size={18} />
          </button>
        )}
      </div>

      <nav className="flex-1 space-y-1 overflow-y-auto px-2.5 py-4">
        {hasPermission(OVERVIEW_ITEM.permission) && renderNavItem({ ...OVERVIEW_ITEM, mobile })}

        {userNavItems.length > 0 && (
          <>
            <button
              type="button"
              onClick={() => {
                if (!userManagementActive) {
                  setOpenManagement("users");
                  navigate(userNavItems[0].to);
                } else {
                  setOpenManagement((open) => open === "users" ? null : "users");
                }
              }}
              aria-label="Toggle User Management navigation"
              aria-expanded={openManagement === "users"}
              aria-controls="admin-user-subnav"
              className={`group relative flex w-full items-center gap-3 rounded-md px-3 py-2.5 text-left text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#D4AF37] ${
                userManagementActive
                  ? "bg-[#D4AF37]/10 text-[#D4AF37]"
                  : "text-[#A1A1AA] hover:bg-neutral-900 hover:text-[#F5F5F5]"
              }`}
            >
              {userManagementActive && (
                <span className="absolute left-0 top-1.5 bottom-1.5 w-0.5 rounded-r bg-[#D4AF37]" />
              )}
              <Users size={17} className="shrink-0" />
              {(!collapsed || mobile) && <span className="flex-1 truncate">User Management</span>}
              {(!collapsed || mobile) && (
                <ChevronDown
                  size={14}
                  className={`shrink-0 transition-transform ${openManagement === "users" ? "rotate-180" : ""}`}
                />
              )}
            </button>
            {openManagement === "users" && (!collapsed || mobile) && (
              <div id="admin-user-subnav" className="ml-3 space-y-1 border-l border-neutral-800 pl-2">
                {userNavItems.map((item) => (
                  <NavLink
                    key={item.to}
                    to={item.to}
                    end={item.end}
                    className={({ isActive }) =>
                      `flex min-h-10 items-center rounded-md px-3 py-2 text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#D4AF37] ${
                        isActive
                          ? "bg-[#D4AF37]/10 text-[#D4AF37]"
                          : "text-[#A1A1AA] hover:bg-neutral-900 hover:text-[#F5F5F5]"
                      }`
                    }
                  >
                    {item.label}
                  </NavLink>
                ))}
              </div>
            )}
          </>
        )}

        {recordingNavItems.length > 0 && (
          <>
            <button
              type="button"
              onClick={() => {
                if (!recordingManagementActive) {
                  setOpenManagement("recordings");
                  navigate(recordingNavItems[0].to);
                } else {
                  setOpenManagement((open) => open === "recordings" ? null : "recordings");
                }
              }}
              aria-label="Toggle Recording Management navigation"
              aria-expanded={openManagement === "recordings"}
              aria-controls="admin-recording-subnav"
              className={`group relative flex w-full items-center gap-3 rounded-md px-3 py-2.5 text-left text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#D4AF37] ${
                recordingManagementActive
                  ? "bg-[#D4AF37]/10 text-[#D4AF37]"
                  : "text-[#A1A1AA] hover:bg-neutral-900 hover:text-[#F5F5F5]"
              }`}
            >
              {recordingManagementActive && (
                <span className="absolute left-0 top-1.5 bottom-1.5 w-0.5 rounded-r bg-[#D4AF37]" />
              )}
              <Film size={17} className="shrink-0" />
              {(!collapsed || mobile) && <span className="flex-1 truncate">Recording Management</span>}
              {(!collapsed || mobile) && (
                <ChevronDown
                  size={14}
                  className={`shrink-0 transition-transform ${openManagement === "recordings" ? "rotate-180" : ""}`}
                />
              )}
            </button>
            {openManagement === "recordings" && (!collapsed || mobile) && (
              <div id="admin-recording-subnav" className="ml-3 space-y-1 border-l border-neutral-800 pl-2">
                {recordingNavItems.map((item) => (
                  <NavLink
                    key={item.to}
                    to={item.to}
                    className={({ isActive }) =>
                      `flex min-h-10 items-center rounded-md px-3 py-2 text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#D4AF37] ${
                        isActive
                          ? "bg-[#D4AF37]/10 text-[#D4AF37]"
                          : "text-[#A1A1AA] hover:bg-neutral-900 hover:text-[#F5F5F5]"
                      }`
                    }
                  >
                    {item.label}
                  </NavLink>
                ))}
              </div>
            )}
          </>
        )}

        {visibleNavItems.map((item) => renderNavItem({ ...item, mobile }))}
      </nav>

      <div className="border-t border-neutral-800/80 p-3">
        {(!collapsed || mobile) ? (
          <div className="mb-2.5 flex items-center gap-2.5 rounded-md border border-neutral-800/80 bg-[#171717] p-2.5">
            <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full border border-[#D4AF37]/40 bg-[#D4AF37]/15 text-xs font-semibold text-[#D4AF37]">
              {(admin?.full_name || "A").charAt(0).toUpperCase()}
            </div>
            <div className="min-w-0 flex-1">
              <div className="truncate text-xs font-medium text-[#F5F5F5]">
                {admin?.full_name || "Administrator"}
              </div>
              <div className="truncate text-[11px] text-[#A1A1AA]">{admin?.email}</div>
            </div>
          </div>
        ) : null}
        <button
          type="button"
          onClick={handleLogout}
          className="flex w-full items-center justify-center gap-2 rounded-md border border-neutral-800 bg-[#171717] px-3 py-2 text-xs font-medium text-[#A1A1AA] hover:border-rose-500/40 hover:text-rose-400 transition-colors"
        >
          <LogOut size={15} />
          {(!collapsed || mobile) && <span>Sign Out</span>}
        </button>
      </div>
    </div>
  );

  return (
    <AdminFilterCtx.Provider value={{ range, setRange, startDate, setStartDate, endDate, setEndDate, queryParams }}>
      <div id="admin-console" className="flex min-h-screen bg-[#090909] text-[#F5F5F5]">
        {/* Desktop Sidebar */}
        <aside
          className={`hidden lg:block shrink-0 transition-all duration-200 ${
            collapsed ? "w-16" : "w-64"
          }`}
        >
          <div className="sticky top-0 h-screen">
            <SidebarContent />
          </div>
        </aside>

        {/* Mobile Drawer */}
        {mobileOpen && (
          <div className="fixed inset-0 z-50 flex lg:hidden" role="dialog" aria-modal="true" aria-label="Admin navigation">
            <button
              type="button"
              aria-label="Close navigation"
              onClick={() => setMobileOpen(false)}
              className="fixed inset-0 bg-black/70"
            />
            <div className="relative z-10 w-64 max-w-[80vw]">
              <SidebarContent mobile />
            </div>
          </div>
        )}

        {/* Main Content */}
        <div className="flex min-w-0 flex-1 flex-col">
          <header className="sticky top-0 z-30 flex flex-wrap items-center justify-between gap-3 border-b border-neutral-800/90 bg-[#090909]/95 px-4 py-3 backdrop-blur sm:px-6">
            <div className="flex items-center gap-3">
              <button
                type="button"
                onClick={() => setMobileOpen(true)}
                className="rounded-md border border-neutral-800 bg-[#101010] p-2 text-[#A1A1AA] hover:text-[#F5F5F5] lg:hidden"
                aria-label="Open navigation"
              >
                <Menu size={18} />
              </button>
              <div>
                <h1 className="text-base font-semibold tracking-tight text-[#F5F5F5] sm:text-lg">
                  {pageTitle}
                </h1>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-3">
              {showDateRange && (
                <DateRangeBar
                  value={range}
                  onChange={setRange}
                  startDate={startDate}
                  endDate={endDate}
                  onCustomChange={(s, e) => {
                    setStartDate(s);
                    setEndDate(e);
                  }}
                />
              )}

              {/* Notification Bell */}
              {canSeeNotifications && <div className="relative">
                <button
                  type="button"
                  onClick={() => {
                    const opening = !notifOpen;
                    setNotifOpen(opening);
                    if (opening) loadNotifications();
                  }}
                  className="relative rounded-md border border-neutral-800 bg-[#101010] p-2 text-[#A1A1AA] transition-colors hover:border-[#D4AF37]/40 hover:text-[#D4AF37] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#D4AF37]"
                  aria-label={`Administrator notifications, ${unreadCount} unread`}
                  aria-expanded={notifOpen}
                  aria-controls="admin-notification-panel"
                >
                  <Bell size={16} />
                  {unreadCount > 0 && (
                    <span className="absolute -right-1 -top-1 flex h-4 w-4 items-center justify-center rounded-full bg-[#D4AF37] text-[10px] font-bold text-[#090909]">
                      {unreadCount > 9 ? "9+" : unreadCount}
                    </span>
                  )}
                </button>

                {notifOpen && (
                  <section
                    id="admin-notification-panel"
                    aria-label="Administrator notifications"
                    className="absolute right-0 z-50 mt-2 w-80 max-w-[calc(100vw-2rem)] rounded-lg border border-neutral-800 bg-[#171717] p-3 shadow-2xl"
                  >
                    <div className="mb-2 flex items-center justify-between gap-3 border-b border-neutral-800 pb-2">
                      <span className="text-xs font-semibold text-[#F5F5F5]">Notifications</span>
                      <button
                        type="button"
                        onClick={markAllNotificationsRead}
                        disabled={!unreadCount || notificationActionId === "all"}
                        className="text-[11px] text-[#D4AF37] hover:underline disabled:cursor-not-allowed disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#D4AF37]"
                      >
                        Mark all read
                      </button>
                      <button
                        type="button"
                        onClick={() => setNotifOpen(false)}
                        aria-label="Close notifications"
                        className="rounded p-1 text-[#A1A1AA] hover:text-[#F5F5F5] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#D4AF37]"
                      >
                        <X size={14} />
                      </button>
                    </div>
                    {notificationError ? (
                      <p role="alert" className="py-4 text-center text-xs text-rose-300">{notificationError}</p>
                    ) : notifications.length === 0 ? (
                      <p className="py-4 text-center text-xs text-[#A1A1AA]">No notifications yet.</p>
                    ) : (
                      <ul className="max-h-80 space-y-2 overflow-y-auto" aria-label="Recent notifications">
                        {notifications.map((notification) => (
                          <li
                            key={notification.id}
                            className={`rounded border border-neutral-800 bg-[#101010] p-2.5 text-xs ${
                              notification.is_read ? "opacity-75" : "border-l-2 border-l-[#D4AF37]"
                            }`}
                          >
                            <div className="flex items-center justify-between gap-2">
                              <span className="capitalize text-[#D4AF37]">{notification.category}</span>
                              <StatusBadge status={notification.severity} />
                            </div>
                            <button
                              type="button"
                              onClick={() => openNotification(notification)}
                              className="mt-2 block w-full text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#D4AF37]"
                            >
                              <span className="block font-semibold text-[#F5F5F5]">{notification.title}</span>
                              <span className="mt-1 block break-words text-[#A1A1AA]">{notification.message}</span>
                              <time className="mt-1.5 block text-[10px] text-[#A1A1AA]">
                                {fmtDateTime(notification.created_at)}
                              </time>
                            </button>
                            {!notification.is_read && (
                              <button
                                type="button"
                                disabled={notificationActionId === notification.id}
                                onClick={() => markNotificationRead(notification.id)}
                                className="mt-2 text-[11px] text-[#D4AF37] hover:underline disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#D4AF37]"
                              >
                                Mark as read
                              </button>
                            )}
                          </li>
                        ))}
                      </ul>
                    )}
                    <NavLink
                      to="/admin/notifications"
                      onClick={() => setNotifOpen(false)}
                      className="mt-3 block border-t border-neutral-800 pt-3 text-center text-xs font-medium text-[#D4AF37] hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#D4AF37]"
                    >
                      View notification history
                    </NavLink>
                  </section>
                )}
              </div>}
            </div>
          </header>

          <main className="flex-1 p-4 sm:p-6">
            <Outlet />
          </main>
        </div>
      </div>
    </AdminFilterCtx.Provider>
  );
}
