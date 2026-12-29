import { createContext, useContext, useEffect, useState } from "react";
import { api } from "./api";
import { supabase } from "./supabase";

const Ctx = createContext(null);
export const useAuth = () => useContext(Ctx);

function mapSupabaseUser(sbUser) {
  if (!sbUser) return null;
  return {
    id: sbUser.id,
    email: sbUser.email,
    full_name: sbUser.user_metadata?.full_name || sbUser.email?.split("@")[0] || "",
    theme_preferences: sbUser.user_metadata?.theme_preferences || null,
  };
}

function throwAuthError(error) {
  const err = new Error(error.message);
  err.response = { data: { detail: error.message } };
  throw err;
}

export function AuthProvider({ children }) {
  const [user, setUser] = useState(null);
  const [loading, setLoading] = useState(!!supabase || !!localStorage.getItem("vc_token"));

  useEffect(() => {
    if (supabase) {
      supabase.auth.getSession().then(({ data: { session } }) => {
        if (session) {
          localStorage.setItem("vc_token", session.access_token);
          setUser(mapSupabaseUser(session.user));
        } else {
          localStorage.removeItem("vc_token");
          setUser(null);
        }
        setLoading(false);
      });

      const { data: { subscription } } = supabase.auth.onAuthStateChange((_event, session) => {
        if (session) {
          localStorage.setItem("vc_token", session.access_token);
          setUser(mapSupabaseUser(session.user));
        } else {
          localStorage.removeItem("vc_token");
          setUser(null);
        }
      });

      return () => subscription.unsubscribe();
    }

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

  const login = async (email, password) => {
    if (supabase) {
      const { data, error } = await supabase.auth.signInWithPassword({ email, password });
      if (error) throwAuthError(error);
      if (data.session) {
        localStorage.setItem("vc_token", data.session.access_token);
        setUser(mapSupabaseUser(data.user));
      }
      return;
    }
    setSession((await api.post("/auth/login", { email, password })).data);
  };

  const register = async (payload) => {
    if (supabase) {
      const { data, error } = await supabase.auth.signUp({
        email: payload.email,
        password: payload.password,
        options: { data: { full_name: payload.full_name } },
      });
      if (error) throwAuthError(error);
      if (data.session) {
        localStorage.setItem("vc_token", data.session.access_token);
        setUser(mapSupabaseUser(data.user));
      }
      return;
    }
    setSession((await api.post("/auth/register", payload)).data);
  };

  const logout = async () => {
    if (supabase) {
      await supabase.auth.signOut();
    }
    localStorage.removeItem("vc_token");
    setUser(null);
  };

  return <Ctx.Provider value={{ user, loading, login, register, logout }}>{children}</Ctx.Provider>;
}
