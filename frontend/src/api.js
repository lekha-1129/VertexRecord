import axios from "axios";
import { supabase } from "./supabase";

export const api = axios.create({ baseURL: import.meta.env.VITE_API_URL || "http://localhost:8000/api" });

api.interceptors.request.use(async (cfg) => {
  let token = localStorage.getItem("vc_token");
  if (!token && supabase) {
    try {
      const { data } = await supabase.auth.getSession();
      token = data?.session?.access_token || "";
    } catch {
      token = "";
    }
  }
  if (token) cfg.headers.Authorization = `Bearer ${token}`;
  return cfg;
});

api.interceptors.response.use(
  (r) => r,
  (err) => {
    if (!supabase && err.response?.status === 401 && localStorage.getItem("vc_token")) {
      localStorage.removeItem("vc_token");
      window.location.href = "/login";
    }
    return Promise.reject(err);
  }
);

export const errMsg = (e) => {
  if (!e.response) return "Cannot reach the server. Check your connection and try again.";
  const d = e.response.data?.detail || e.response.data?.error?.message;
  if (typeof d === "string") return d;
  if (Array.isArray(d)) return d.map((x) => x.msg.replace("Value error, ", "")).join(". ");
  return "Something went wrong. Please try again.";
};
