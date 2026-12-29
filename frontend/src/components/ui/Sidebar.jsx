import { useState } from "react";
import { Link, NavLink, useLocation } from "react-router-dom";
import { Home, Scissors, Library as LibraryIcon, Heart, Sparkles, Settings, Info, LogOut, Menu, X, Crown } from "lucide-react";
import { useAuth } from "../../AuthContext";
import { useSubscription } from "../../SubscriptionContext";
import { Button } from "./Button";
import { Logo } from "../ui";

const NAV_ITEMS = [
  { to: "/", label: "Home", icon: Home },
  { to: "/editor", label: "Editor", icon: Scissors },
  { to: "/library", label: "Library", icon: LibraryIcon },
  { to: "/favorites", label: "Favorites", icon: Heart },
  { to: "/upscaler", label: "AI Upscaler", icon: Sparkles },
  { to: "/settings", label: "Settings", icon: Settings },
  { to: "/about", label: "About", icon: Info },
];

export default function Sidebar({ collapsed, setCollapsed, mobileOpen, setMobileOpen }) {
  const { logout, user } = useAuth();
  const { isPremium, openUpgradeModal } = useSubscription();
  const location = useLocation();

  const handleSignOut = async () => {
    setMobileOpen(false);
    await logout();
  };

  return (
    <>
      {/* Desktop fixed sidebar */}
      <aside
        style={{ backgroundColor: "var(--sidebar-background)", borderColor: "var(--border-color)" }}
        className={`hidden md:fixed md:inset-y-0 md:left-0 z-40 h-screen flex-col border-r transition-all duration-300 md:flex ${collapsed ? "w-16" : "w-64"}`}
      >
        <div className={`flex h-14 items-center border-b border-[#303030] ${collapsed ? "justify-center px-2" : "gap-3 px-4"}`}>
          <Link to="/" className="flex items-center justify-center w-8 h-8 shrink-0">
            <Logo size={24} label="" />
          </Link>
          {!collapsed && <span className="text-lg font-extrabold tracking-tight text-white truncate">VertexRecord</span>}
        </div>

        <nav aria-label="Main navigation" className="flex flex-1 flex-col gap-1 px-2 py-4 overflow-y-auto">
          {NAV_ITEMS.map(({ to, label, icon: Icon }) => {
            return (
              <NavLink
                key={to}
                to={to}
                end={to === "/"}
                title={collapsed ? label : undefined}
                className={({ isActive: active }) =>
                  `flex w-full items-center gap-3 rounded-[10px] py-2.5 text-sm font-medium transition-all duration-200 ${
                    collapsed ? "justify-center px-2" : "px-3"
                  } ${
                    active
                      ? "bg-[#F5D66E]/15 border-l-2 border-[#F5D66E] text-[#F5D66E] shadow-[0_0_12px_rgba(245,214,110,0.15)]"
                      : "text-[#A3A3A3] hover:bg-[#292929] hover:text-white hover:border-[#303030]/50 border border-transparent"
                  }`
                }
              >
                <Icon size={18} className="shrink-0" />
                {!collapsed && <span>{label}</span>}
              </NavLink>
            );
          })}
        </nav>

        <div className="mt-auto border-t border-[#303030] py-4 px-2 space-y-2">
          <button
            type="button"
            onClick={() => openUpgradeModal("Vertex Pro Features")}
            title={collapsed ? (isPremium ? "Pro Active" : "Upgrade to Pro") : undefined}
            className={`flex w-full items-center gap-3 rounded-[10px] py-2.5 text-sm font-semibold transition-all duration-200 ${
              isPremium
                ? "bg-[#F5D66E]/15 text-[#F5D66E] border border-[#F5D66E]/30"
                : "bg-[#F5D66E] text-[#080808] hover:bg-[#d9b54a]"
            } ${collapsed ? "justify-center px-2" : "px-3"}`}
          >
            <Crown size={16} className="shrink-0" />
            {!collapsed && <span>{isPremium ? "Pro Plan Active" : "Upgrade to Pro"}</span>}
          </button>
          <button
            type="button"
            onClick={handleSignOut}
            title={collapsed ? "Sign Out" : undefined}
            className={`flex w-full items-center gap-3 rounded-[10px] py-2.5 text-sm font-medium transition-all duration-200 text-[#A3A3A3] hover:bg-[#292929] hover:text-white ${
              collapsed ? "justify-center px-2" : "px-3"
            }`}
          >
            <LogOut size={16} className="shrink-0" />
            {!collapsed && <span>Sign Out</span>}
          </button>
        </div>
      </aside>

      {/* Mobile overlay */}
      {mobileOpen && (
        <div
          onClick={() => setMobileOpen(false)}
          className="fixed inset-0 z-50 bg-black/60 backdrop-blur-sm md:hidden"
          aria-hidden="true"
        />
      )}

      {/* Mobile sidebar */}
      {mobileOpen && (
        <aside
          style={{ backgroundColor: "var(--sidebar-background)", borderColor: "var(--border-color)" }}
          className="fixed left-0 top-0 z-[51] flex h-full w-72 flex-col border-r shadow-2xl transform transition-transform duration-300 translate-x-0 md:hidden"
        >
          <div className="flex items-center justify-between h-14 px-4 border-b border-[#303030]">
            <Link to="/" className="flex items-center gap-2">
              <Logo size={24} label="VertexRecord" />
            </Link>
            <button
              type="button"
              onClick={() => setMobileOpen(false)}
              className="rounded-[8px] p-1.5 text-[#A3A3A3] hover:bg-[#292929] hover:text-white"
              aria-label="Close navigation"
            >
              <X size={20} />
            </button>
          </div>

          <nav aria-label="Mobile navigation" className="flex flex-1 flex-col gap-1 px-2 py-4 overflow-y-auto">
            {NAV_ITEMS.map(({ to, label, icon: Icon }) => {
              const isActive = location.pathname === to || (to !== "/" && location.pathname.startsWith(to));
              return (
                <NavLink
                  key={to}
                  to={to}
                  end={to === "/"}
                  onClick={() => setMobileOpen(false)}
                  className={({ isActive: active }) =>
                    `flex w-full items-center gap-3 rounded-[10px] px-3 py-2.5 text-sm font-medium transition-all duration-200 ${
                      active
                        ? "bg-[#F5D66E]/15 border-l-2 border-[#F5D66E] text-[#F5D66E]"
                        : "text-[#A3A3A3] hover:bg-[#292929] hover:text-white"
                    }`
                  }
                >
                  <Icon size={18} className="shrink-0" />
                  <span>{label}</span>
                </NavLink>
              );
            })}
          </nav>

          <div className="mt-auto border-t border-[#303030] py-4 px-3">
            <button
              type="button"
              onClick={() => { setMobileOpen(false); handleSignOut(); }}
              className="flex w-full items-center gap-3 rounded-[10px] px-3 py-2.5 text-sm font-medium transition-all duration-200 text-[#A3A3A3] hover:bg-[#292929] hover:text-white"
            >
              <LogOut size={16} className="shrink-0" />
              <span>Sign Out</span>
            </button>
          </div>
        </aside>
      )}
    </>
  );
}
