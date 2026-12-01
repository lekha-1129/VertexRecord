import { createContext, useContext, useEffect, useState } from "react";
import { api } from "./api";

const Ctx = createContext(null);
export const useAuth = () => useContext(Ctx);

export function AuthProvider({ children }) {
  const [user, setUser] = useState(null);
  const [loading, setLoading] = useState(!!localStorage.getItem("vc_token"));

  useEffect(() => {
    if (!localStorage.getItem("vc_token")) return;
    api.get("/auth/me")
      .then((r) => setUser(r.data))
      .catch(() => localStorage.removeItem("vc_token"))
      .finally(() => setLoading(false));
  }, []);

  const setSession = (d) => {
    localStorage.setItem("vc_token", d.access_token);
    setUser(d.user);
  };
  const login = async (email, password) => setSession((await api.post("/auth/login", { email, password })).data);
  const register = async (payload) => setSession((await api.post("/auth/register", payload)).data);
  const logout = () => {
    localStorage.removeItem("vc_token");
    setUser(null);
  };

  return <Ctx.Provider value={{ user, loading, login, register, logout }}>{children}</Ctx.Provider>;
}
