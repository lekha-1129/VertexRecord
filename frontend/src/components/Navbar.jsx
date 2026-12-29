import { useState } from "react";
import { Link, NavLink, useNavigate } from "react-router-dom";
import { Home, Info, Library as LibraryIcon, LogOut, Menu, Scissors, Sparkles, X } from "lucide-react";
import { useAuth } from "../AuthContext";
import { Logo } from "./ui";

const NAV_ITEMS = [
  { to: "/", label: "Home", icon: Home, end: true },
  { to: "/editor", label: "Editor", icon: Scissors, end: false },
  { to: "/library", label: "Library", icon: LibraryIcon, end: true },
  { to: "/upscaler", label: "AI Upscaler", icon: Sparkles, end: true },
  { to: "/about", label: "About", icon: Info, end: true },
];

export default function Navbar() {
  const { logout } = useAuth();
  const navigate = useNavigate();
  const [mobileOpen, setMobileOpen] = useState(false);

  const handleSignOut = async () => {
    setMobileOpen(false);
    await logout();
    navigate("/login", { replace: true });
  };

  const navLinkClass = ({ isActive }) =>
    `inline-flex items-center gap-2 rounded-xl px-3.5 py-2 text-sm font-semibold transition-all duration-150 ${
      isActive
        ? "bg-indigo-500/20 text-white ring-1 ring-indigo-400/40 shadow-sm shadow-indigo-500/10"
        : "text-slate-300 hover:bg-white/10 hover:text-white"
    }`;

  return (
    <header className="sticky top-0 z-30 border-b border-white/10 bg-ink-950/75 backdrop-blur-xl">
      <div className="mx-auto flex max-w-6xl items-center justify-between gap-4 px-5 py-3 md:grid md:grid-cols-[1fr_auto_1fr]">
        {/* Left: VertexRecord logo / application title */}
        <div className="flex items-center justify-self-start">
          <Link to="/" onClick={() => setMobileOpen(false)} className="rounded-xl focus:outline-none focus:ring-2 focus:ring-indigo-400/50">
            <Logo size={32} label="VertexRecord" />
          </Link>
        </div>

        {/* Center: Desktop navigation links */}
        <nav aria-label="Main navigation" className="hidden items-center gap-1.5 md:flex">
          {NAV_ITEMS.map(({ to, label, icon: Icon, end }) => (
            <NavLink key={to} to={to} end={end} className={navLinkClass}>
              <Icon size={16} className="shrink-0" />
              <span>{label}</span>
            </NavLink>
          ))}
        </nav>

        {/* Right: Sign Out + Mobile menu toggle */}
        <div className="flex items-center gap-2 justify-self-end">
          <button
            type="button"
            onClick={handleSignOut}
            className="inline-flex items-center gap-2 rounded-xl border border-white/10 px-3.5 py-2 text-sm font-semibold text-slate-300 transition hover:bg-white/10 hover:text-white"
          >
            <LogOut size={16} className="shrink-0" />
            <span>Sign Out</span>
          </button>

          <button
            type="button"
            onClick={() => setMobileOpen((prev) => !prev)}
            aria-label={mobileOpen ? "Close navigation menu" : "Open navigation menu"}
            aria-expanded={mobileOpen}
            className="inline-flex items-center justify-center rounded-xl border border-white/10 p-2 text-slate-300 transition hover:bg-white/10 hover:text-white md:hidden"
          >
            {mobileOpen ? <X size={18} /> : <Menu size={18} />}
          </button>
        </div>
      </div>

      {/* Responsive mobile navigation menu */}
      {mobileOpen && (
        <nav
          aria-label="Mobile navigation"
          className="border-t border-white/10 bg-ink-950/95 px-5 py-3 md:hidden"
        >
          <div className="flex flex-col gap-1.5">
            {NAV_ITEMS.map(({ to, label, icon: Icon, end }) => (
              <NavLink
                key={to}
                to={to}
                end={end}
                onClick={() => setMobileOpen(false)}
                className={navLinkClass}
              >
                <Icon size={16} className="shrink-0" />
                <span>{label}</span>
              </NavLink>
            ))}
          </div>
        </nav>
      )}
    </header>
  );
}
