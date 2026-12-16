import { createContext, useContext, useEffect, useState } from "react";
import { ADMIN_TOKEN_KEY, adminApi } from "./adminApi";

const AdminAuthCtx = createContext(null);
export const useAdminAuth = () => useContext(AdminAuthCtx);

export function AdminAuthProvider({ children }) {
  const [admin, setAdmin] = useState(null);
  const [loading, setLoading] = useState(!!localStorage.getItem(ADMIN_TOKEN_KEY));

  useEffect(() => {
    const token = localStorage.getItem(ADMIN_TOKEN_KEY);
    if (!token) {
      setLoading(false);
      return;
    }
    adminApi
      .get("/admin/auth/me")
      .then((res) => setAdmin(res.data))
      .catch(() => {
        localStorage.removeItem(ADMIN_TOKEN_KEY);
        setAdmin(null);
      })
      .finally(() => setLoading(false));
  }, []);

  const login = async (email, password) => {
    const res = await adminApi.post("/admin/auth/login", { email, password });
    localStorage.setItem(ADMIN_TOKEN_KEY, res.data.access_token);
    setAdmin(res.data.admin);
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
  };

  return (
    <AdminAuthCtx.Provider value={{ admin, loading, login, logout }}>
      {children}
    </AdminAuthCtx.Provider>
  );
}
