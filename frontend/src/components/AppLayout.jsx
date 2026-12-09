import { useState } from "react";
import { Outlet } from "react-router-dom";
import Navbar from "./Navbar";

export default function AppLayout() {
  const [refreshKey, setRefreshKey] = useState(0);
  const bumpRefresh = () => setRefreshKey((k) => k + 1);

  return (
    <div className="relative min-h-screen">
      <div className="pointer-events-none fixed inset-0 overflow-hidden">
        <div className="absolute -top-40 left-1/4 h-96 w-96 animate-blob rounded-full bg-indigo-600/20 blur-3xl" />
        <div className="absolute bottom-0 right-0 h-96 w-96 animate-blob rounded-full bg-violet-600/15 blur-3xl [animation-delay:5s]" />
      </div>
      <Navbar />
      <main className="relative mx-auto max-w-6xl px-5 py-8">
        <Outlet context={{ refreshKey, bumpRefresh }} />
      </main>
    </div>
  );
}
