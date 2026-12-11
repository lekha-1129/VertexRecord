import { useLocation } from "react-router-dom";
import { Bell, Menu, PanelLeft, User, X } from "lucide-react";
import { useAuth } from "../../AuthContext";

export default function Header({ onMenuToggle, onMobileMenuToggle, mobileOpen }) {
  const { logout, user } = useAuth();
  const location = useLocation();

  const handleSignOut = async () => {
    await logout();
  };

  return (
    <header className="sticky top-0 z-30 w-full border-b border-[#303030] bg-[#050505]/90 backdrop-blur-xl">
      <div className="flex w-full items-center justify-between gap-4 px-5 py-3">
        {/* Left: Menu toggle + Breadcrumb / page title */}
        <div className="flex items-center gap-3 overflow-hidden">
          {onMobileMenuToggle && (
            <button
              type="button"
              onClick={onMobileMenuToggle}
              aria-label={mobileOpen ? "Close navigation menu" : "Open navigation menu"}
              aria-expanded={mobileOpen}
              className="inline-flex items-center justify-center rounded-[10px] border border-[#303030] p-2 text-[#A3A3A3] transition hover:bg-[#292929] hover:text-white md:hidden"
            >
              {mobileOpen ? <X size={18} /> : <Menu size={18} />}
            </button>
          )}
          {onMenuToggle && (
            <button
              type="button"
              onClick={onMenuToggle}
              aria-label="Toggle sidebar"
              className="hidden md:inline-flex items-center justify-center rounded-[10px] border border-[#303030] p-1.5 text-[#A3A3A3] transition hover:bg-[#292929] hover:text-white"
            >
              <PanelLeft size={16} />
            </button>
          )}
          <span className="text-xs font-semibold text-[#737373] uppercase tracking-wider truncate">
            {location.pathname === "/" ? "Home" : location.pathname.replace("/", "").split("/")[0] || "Home"}
          </span>
        </div>

        {/* Right: Notifications, user profile */}
        <div className="flex items-center gap-3">
          <button
            type="button"
            aria-label="Notifications"
            className="relative p-2 text-[#A3A3A3] hover:bg-[#292929] hover:text-white transition rounded-[10px]"
          >
            <Bell size={18} className="shrink-0" />
          </button>

          <div className="flex items-center gap-3 pl-4 border-l border-[#303030]">
            <div className="text-right hidden sm:block">
              <p className="text-sm font-semibold text-white">{user?.full_name || "User"}</p>
              <p className="text-xs text-[#737373]">{user?.email || ""}</p>
            </div>
            <button
              type="button"
              onClick={handleSignOut}
              className="p-2 text-[#A3A3A3] hover:bg-[#292929] hover:text-white transition rounded-[10px]"
              aria-label="Account menu"
            >
              <User size={20} className="shrink-0" />
            </button>
          </div>
        </div>
      </div>
    </header>
  );
}
