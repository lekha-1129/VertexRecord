import { createContext, useContext, useEffect, useState } from "react";
import { NavLink, Outlet, useLocation, useNavigate } from "react-router-dom";
import {
  Activity,
  Bell,
  ChevronLeft,
  ChevronRight,
  Crown,
  DollarSign,
  Film,
  HeartPulse,
  LayoutDashboard,
  LogOut,
  Menu,
  Monitor,
  Settings,
  Shield,
  Users,
  X,
} from "lucide-react";
import { useAdminAuth } from "../AdminAuthContext";
import { adminApi } from "../adminApi";
import { DateRangeBar, fmtDateTime, StatusBadge } from "./AdminUI";

const AdminFilterCtx = createContext(null);
export const useAdminDateFilter = () => useContext(AdminFilterCtx);

const NAV_ITEMS = [
  { to: "/admin/dashboard", label: "Overview", icon: LayoutDashboard },
  { to: "/admin/users", label: "User Management", icon: Users },
  { to: "/admin/recordings", label: "Recording Analytics", icon: Film },
  { to: "/admin/analytics", label: "Resolution Analytics", icon: Monitor },
  { to: "/admin/subscriptions", label: "Premium Members", icon: Crown },
  { to: "/admin/revenue", label: "Revenue & Payments", icon: DollarSign },
  { to: "/admin/activity", label: "Activity Logs", icon: Activity },
  { to: "/admin/health", label: "System Health", icon: HeartPulse },
  { to: "/admin/settings", label: "Settings", icon: Settings },
];

export default function AdminLayout() {
  const { admin, logout } = useAdminAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const [collapsed, setCollapsed] = useState(false);
  const [mobileOpen, setMobileOpen] = useState(false);
  const [range, setRange] = useState("30d");
  const [startDate, setStartDate] = useState("");
  const [endDate, setEndDate] = useState("");
  const [notifOpen, setNotifOpen] = useState(false);
  const [notifications, setNotifications] = useState([]);

  const currentNav = NAV_ITEMS.find((n) => location.pathname.startsWith(n.to)) || NAV_ITEMS[0];

  useEffect(() => {
    setMobileOpen(false);
  }, [location.pathname]);

  useEffect(() => {
    adminApi
      .get("/admin/notifications", { params: { limit: 10 } })
      .then((res) => setNotifications(res.data?.items || []))
      .catch(() => {});
  }, [location.pathname]);

  const handleLogout = async () => {
    await logout();
    navigate("/admin/login", { replace: true });
  };

  const queryParams =
    range === "custom"
      ? { start_date: startDate || undefined, end_date: endDate || undefined }
      : { range };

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
            className="rounded p-1 text-[#A1A1AA] hover:text-[#F5F5F5]"
          >
            <X size={18} />
          </button>
        )}
      </div>

      <nav className="flex-1 space-y-1 overflow-y-auto px-2.5 py-4">
        {NAV_ITEMS.map((item) => {
          const Icon = item.icon;
          return (
            <NavLink
              key={item.to}
              to={item.to}
              className={({ isActive }) =>
                `group relative flex items-center gap-3 rounded-md px-3 py-2.5 text-xs font-medium transition-colors ${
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
                  {(!collapsed || mobile) && <span className="truncate">{item.label}</span>}
                </>
              )}
            </NavLink>
          );
        })}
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
      <div className="flex min-h-screen bg-[#090909] text-[#F5F5F5]">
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
          <div className="fixed inset-0 z-50 flex lg:hidden">
            <div className="fixed inset-0 bg-black/70" onClick={() => setMobileOpen(false)} />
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
                  {currentNav.label}
                </h1>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-3">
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

              {/* Notification Bell */}
              <div className="relative">
                <button
                  type="button"
                  onClick={() => setNotifOpen((o) => !o)}
                  className="relative rounded-md border border-neutral-800 bg-[#101010] p-2 text-[#A1A1AA] hover:border-[#D4AF37]/40 hover:text-[#D4AF37] transition-colors"
                  aria-label="Admin notifications"
                >
                  <Bell size={16} />
                  {notifications.length > 0 && (
                    <span className="absolute -right-1 -top-1 flex h-4 w-4 items-center justify-center rounded-full bg-[#D4AF37] text-[10px] font-bold text-[#090909]">
                      {notifications.length > 9 ? "9+" : notifications.length}
                    </span>
                  )}
                </button>

                {notifOpen && (
                  <div className="absolute right-0 mt-2 w-80 rounded-lg border border-neutral-800 bg-[#171717] p-3 shadow-2xl z-50">
                    <div className="mb-2 flex items-center justify-between border-b border-neutral-800 pb-2">
                      <span className="text-xs font-semibold text-[#F5F5F5]">Alerts & Notifications</span>
                      <button
                        type="button"
                        onClick={() => setNotifOpen(false)}
                        className="text-[#A1A1AA] hover:text-[#F5F5F5]"
                      >
                        <X size={14} />
                      </button>
                    </div>
                    {notifications.length === 0 ? (
                      <p className="py-4 text-center text-xs text-[#A1A1AA]">No critical alerts.</p>
                    ) : (
                      <div className="max-h-72 space-y-2 overflow-y-auto">
                        {notifications.map((n) => (
                          <div key={n.id} className="rounded border border-neutral-800 bg-[#101010] p-2.5 text-xs">
                            <div className="flex items-center justify-between gap-2">
                              <StatusBadge status={n.severity} />
                              <span className="text-[10px] text-[#A1A1AA]">{fmtDateTime(n.created_at)}</span>
                            </div>
                            <p className="mt-1.5 text-[#F5F5F5]">{n.description}</p>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                )}
              </div>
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
