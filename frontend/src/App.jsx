import { lazy, Suspense } from "react";
import { Navigate, Route, Routes, useLocation } from "react-router-dom";
import { Toaster } from "react-hot-toast";
import { Loader2 } from "lucide-react";
import { useAuth } from "./AuthContext";
import AppLayout from "./components/AppLayout";
import Login from "./pages/Login";
import Register from "./pages/Register";
import Dashboard from "./pages/Dashboard";
import EditorPage from "./pages/EditorPage";
import LibraryPage from "./pages/LibraryPage";
import FavoritesPage from "./pages/FavoritesPage";
import UpscalerPage from "./pages/UpscalerPage";
import SettingsPage from "./pages/SettingsPage";
import { AdminAuthProvider, useAdminAuth } from "./admin/AdminAuthContext";
import AdminLayout from "./admin/components/AdminLayout";
import AdminLogin from "./admin/pages/AdminLogin";

const AdminOverview = lazy(() => import("./admin/pages/AdminOverview"));
const AdminUsers = lazy(() => import("./admin/pages/AdminUsers"));
const AdminRecordings = lazy(() => import("./admin/pages/AdminRecordings"));
const AdminResolutions = lazy(() => import("./admin/pages/AdminResolutions"));
const AdminSubscriptions = lazy(() => import("./admin/pages/AdminSubscriptions"));
const AdminRevenue = lazy(() => import("./admin/pages/AdminRevenue"));
const AdminActivity = lazy(() => import("./admin/pages/AdminActivity"));
const AdminHealth = lazy(() => import("./admin/pages/AdminHealth"));
const AdminSettings = lazy(() => import("./admin/pages/AdminSettings"));

const Splash = () => (
  <div className="grid min-h-screen place-items-center bg-[#090909]">
    <Loader2 className="animate-spin text-[#D4AF37]" size={32} />
  </div>
);

function Protected({ children }) {
  const { user, loading } = useAuth();
  const location = useLocation();
  if (loading) return <Splash />;
  return user ? children : <Navigate to="/login" state={{ from: location }} replace />;
}

function Guest({ children }) {
  const { user, loading } = useAuth();
  const location = useLocation();
  if (loading) return <Splash />;
  const target = location.state?.from?.pathname || "/";
  return user ? <Navigate to={target} replace /> : children;
}

function AdminProtected({ children }) {
  const { admin, loading } = useAdminAuth();
  const location = useLocation();
  if (loading) return <Splash />;
  return admin ? children : <Navigate to="/admin/login" state={{ from: location }} replace />;
}

function AdminGuest({ children }) {
  const { admin, loading } = useAdminAuth();
  const location = useLocation();
  if (loading) return <Splash />;
  const target = location.state?.from?.pathname || "/admin/dashboard";
  return admin ? <Navigate to={target} replace /> : children;
}

export default function App() {
  return (
    <AdminAuthProvider>
      <Toaster
        position="top-right"
        toastOptions={{
          style: {
            background: "#171717",
            color: "#F5F5F5",
            border: "1px solid rgba(212,175,55,0.25)",
          },
        }}
      />
      <Suspense fallback={<Splash />}>
        <Routes>
          {/* Admin Routes (completely separate auth & layout) */}
          <Route path="/admin/login" element={<AdminGuest><AdminLogin /></AdminGuest>} />
          <Route path="/admin" element={<AdminProtected><AdminLayout /></AdminProtected>}>
            <Route index element={<Navigate to="/admin/dashboard" replace />} />
            <Route path="dashboard" element={<AdminOverview />} />
            <Route path="users" element={<AdminUsers />} />
            <Route path="recordings" element={<AdminRecordings />} />
            <Route path="analytics" element={<AdminResolutions />} />
            <Route path="subscriptions" element={<AdminSubscriptions />} />
            <Route path="revenue" element={<AdminRevenue />} />
            <Route path="activity" element={<AdminActivity />} />
            <Route path="health" element={<AdminHealth />} />
            <Route path="settings" element={<AdminSettings />} />
          </Route>

          {/* Existing User Routes */}
          <Route path="/login" element={<Guest><Login /></Guest>} />
          <Route path="/register" element={<Guest><Register /></Guest>} />
          <Route element={<Protected><AppLayout /></Protected>}>
            <Route path="/" element={<Dashboard />} />
            <Route path="/editor" element={<EditorPage />} />
            <Route path="/editor/:id" element={<EditorPage />} />
            <Route path="/library" element={<LibraryPage />} />
            <Route path="/upscaler" element={<UpscalerPage />} />
            <Route path="/favorites" element={<FavoritesPage />} />
            <Route path="/settings" element={<SettingsPage />} />
          </Route>
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </Suspense>
    </AdminAuthProvider>
  );
}
