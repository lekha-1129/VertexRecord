import { useState } from "react";
import { Outlet } from "react-router-dom";
import Sidebar from "../components/ui/Sidebar";
import Header from "../components/ui/Header";

export default function AppLayout() {
  const [refreshKey, setRefreshKey] = useState(0);
  const [collapsed, setCollapsed] = useState(false);
  const [mobileOpen, setMobileOpen] = useState(false);
  const bumpRefresh = () => setRefreshKey((k) => k + 1);

  return (
    <div className="min-h-screen bg-[#080808] text-white">
      <Sidebar collapsed={collapsed} setCollapsed={setCollapsed} mobileOpen={mobileOpen} setMobileOpen={setMobileOpen} />
      <div className={`flex min-h-screen w-full flex-col transition-all duration-300 ${collapsed ? "md:pl-16" : "md:pl-64"}`}>
        <Header
          onMenuToggle={() => setCollapsed((p) => !p)}
          onMobileMenuToggle={() => setMobileOpen((p) => !p)}
          mobileOpen={mobileOpen}
        />
        <main className="mx-auto w-full max-w-7xl flex-1 px-4 py-8 sm:px-6">
          <Outlet context={{ refreshKey, bumpRefresh }} />
        </main>
      </div>
    </div>
  );
}
