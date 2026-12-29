import { lazy, Suspense } from "react";
import { Navigate, Route, Routes, useLocation } from "react-router-dom";
import { Toaster } from "react-hot-toast";
import { Loader2 } from "lucide-react";
import { useAuth } from "./AuthContext";
import { AdminAuthProvider, useAdminAuth } from "./admin/AdminAuthContext";
import { SubscriptionProvider } from "./SubscriptionContext";

const AppLayout = lazy(() => import("./components/AppLayout"));
const Login = lazy(() => import("./pages/Login"));
const Register = lazy(() => import("./pages/Register"));
const Dashboard = lazy(() => import("./pages/Dashboard"));
const EditorPage = lazy(() => import("./pages/EditorPage"));
const LibraryPage = lazy(() => import("./pages/LibraryPage"));
const FavoritesPage = lazy(() => import("./pages/FavoritesPage"));
const UpscalerPage = lazy(() => import("./pages/UpscalerPage"));
const SettingsPage = lazy(() => import("./pages/SettingsPage"));
const AboutPage = lazy(() => import("./pages/AboutPage"));
const AdminLayout = lazy(() => import("./admin/components/AdminLayout"));
const AdminLogin = lazy(() => import("./admin/pages/AdminLogin"));
const AdminOverview = lazy(() => import("./admin/pages/AdminConsoleOverview"));
const AdminUsers = lazy(() => import("./admin/pages/AdminUsers"));
const AdminUserDetail = lazy(() => import("./admin/pages/AdminUserDetail"));
const AdminRecordingAnalytics = lazy(() => import("./admin/pages/AdminRecordingAnalytics"));
const AdminResolutionAnalytics = lazy(() => import("./admin/pages/AdminResolutionAnalytics"));
const AdminSubscriptions = lazy(() => import("./admin/pages/AdminSubscriptions"));
const AdminRevenue = lazy(() => import("./admin/pages/AdminRevenueOverview"));
const AdminActivity = lazy(() => import("./admin/pages/AdminActivity"));
const AdminAuditActivity = lazy(() => import("./admin/pages/AdminAuditActivity"));
const AdminNotifications = lazy(() => import("./admin/pages/AdminNotifications"));
const AdminHealth = lazy(() => import("./admin/pages/AdminHealth"));
const AdminSettings = lazy(() => import("./admin/pages/AdminSettings"));
const AdminActivate = lazy(() => import("./admin/pages/AdminActivate"));

const Splash = () => (
  <div
    className="grid min-h-screen place-items-center"
    style={{ backgroundColor: "var(--app-background)" }}
  >
    <Loader2 className="animate-spin" style={{ color: "var(--accent-color)" }} size={32} />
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
      <SubscriptionProvider>
        <Toaster
        position="top-right"
        toastOptions={{
          style: {
            background: "var(--card-background)",
            color: "var(--primary-text)",
            border: "1px solid var(--accent-border)",
          },
        }}
      />
      <Suspense fallback={<Splash />}>
        <Routes>
          {/* Admin Routes (completely separate auth & layout) */}
          <Route path="/admin/login" element={<AdminGuest><AdminLogin /></AdminGuest>} />
          <Route path="/admin/activate" element={<AdminActivate />} />
          <Route path="/admin" element={<AdminProtected><AdminLayout /></AdminProtected>}>
            <Route index element={<Navigate to="/admin/dashboard" replace />} />
            <Route path="dashboard" element={<AdminOverview />} />
            <Route path="users" element={<AdminUsers />} />
            <Route path="users/activity" element={<AdminActivity />} />
            <Route path="users/premium" element={<AdminSubscriptions />} />
            <Route path="users/:userId" element={<AdminUserDetail />} />
            <Route path="recordings" element={<AdminRecordingAnalytics />} />
            <Route path="recording-library" element={<Navigate to="/admin/recordings" replace />} />
            <Route path="recordings/directory" element={<Navigate to="/admin/recordings" replace />} />
            <Route path="recording-analytics" element={<Navigate to="/admin/recordings" replace />} />
            <Route path="analytics" element={<AdminResolutionAnalytics />} />
            <Route path="subscriptions" element={<Navigate to="/admin/users/premium" replace />} />
            <Route path="revenue" element={<AdminRevenue />} />
            <Route path="administrator-activity" element={<AdminAuditActivity />} />
            <Route path="activity" element={<Navigate to="/admin/administrator-activity" replace />} />
            <Route path="notifications" element={<AdminNotifications />} />
            <Route path="system-activity" element={<AdminHealth />} />
            <Route path="health" element={<Navigate to="/admin/system-activity" replace />} />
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
            <Route path="/about" element={<AboutPage />} />
          </Route>
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </Suspense>
      </SubscriptionProvider>
    </AdminAuthProvider>
  );
}
