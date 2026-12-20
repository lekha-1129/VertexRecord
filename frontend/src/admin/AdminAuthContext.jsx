import { createContext, useContext, useEffect, useState } from "react";
import { ADMIN_TOKEN_KEY, adminApi } from "./adminApi";

const AdminAuthCtx = createContext(null);
export const useAdminAuth = () => useContext(AdminAuthCtx);

export function AdminAuthProvider({ children }) {
  const [admin, setAdmin] = useState(null);
  const [authError, setAuthError] = useState(null);
  const [loading, setLoading] = useState(!!localStorage.getItem(ADMIN_TOKEN_KEY));
  const [authCheckVersion, setAuthCheckVersion] = useState(0);

  useEffect(() => {
    const token = localStorage.getItem(ADMIN_TOKEN_KEY);
    if (!token) {
      setAdmin(null);
      setAuthError(null);
      setLoading(false);
      return;
    }
    setLoading(true);
    adminApi
      .get("/admin/auth/me")
      .then((res) => {
        setAdmin(res.data);
        setAuthError(null);
      })
      .catch((err) => {
        setAdmin(null);
        if (err.response?.status === 401) {
          localStorage.removeItem(ADMIN_TOKEN_KEY);
          setAuthError(null);
        } else {
          setAuthError(err);
        }
      })
      .finally(() => setLoading(false));
  }, [authCheckVersion]);

  const login = async (email, password) => {
    const res = await adminApi.post("/admin/auth/login", { email, password });
    localStorage.setItem(ADMIN_TOKEN_KEY, res.data.access_token);
    setAdmin(res.data.admin);
    setAuthError(null);
    return res.data.admin;
  };

  const logout = async () => {
    try {
      await adminApi.post("/admin/auth/logout");
    } catch {
      // Ignore network errors during logout
    }
    localStorage.removeItem(ADMIN_TOKEN_KEY);
    setAdmin(null);
    setAuthError(null);
  };

  return (
    <AdminAuthCtx.Provider
      value={{
        admin,
        loading,
        authError,
        retryAuthentication: () => setAuthCheckVersion((version) => version + 1),
        login,
        logout,
      }}
    >
      {children}
    </AdminAuthCtx.Provider>
  );
}
