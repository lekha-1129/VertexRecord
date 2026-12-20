import axios from "axios";

const ADMIN_TOKEN_KEY = "vc_admin_token";

export const adminApi = axios.create({
  baseURL: import.meta.env.VITE_API_URL || "http://localhost:8000/api",
});

adminApi.interceptors.request.use((cfg) => {
  const token = localStorage.getItem(ADMIN_TOKEN_KEY);
  if (token) {
    cfg.headers.Authorization = `Bearer ${token}`;
  }
  return cfg;
});

adminApi.interceptors.response.use(
  (res) => res,
  (err) => {
    if (err.response?.status === 401 && localStorage.getItem(ADMIN_TOKEN_KEY)) {
      localStorage.removeItem(ADMIN_TOKEN_KEY);
      if (window.location.pathname.startsWith("/admin") && window.location.pathname !== "/admin/login") {
        window.location.href = "/admin/login";
      }
    }
    return Promise.reject(err);
  }
);

export const adminErrMsg = (e) => {
  if (!e?.response) return "Unable to connect to the server. Check your connection and try again.";
  const d = e.response.data?.detail || e.response.data?.error?.message;
  if (e.response.status === 401) {
    if (e.config?.url?.includes("/admin/auth/login") && typeof d === "string") return d;
    return "Your administrator session expired. Sign in again.";
  }
  if (e.response.status >= 500) return "The server could not complete this request. Try again shortly.";
  if (typeof d === "string") return d;
  if (Array.isArray(d)) return d.map((x) => x.msg?.replace("Value error, ", "") || String(x)).join(". ");
  if (e.response.status === 403) return "You do not have permission to complete this action.";
  return "The request could not be completed. Please try again.";
};

export async function downloadAdminCsv(path, params = {}, filename = "export.csv") {
  const res = await adminApi.get(path, { params, responseType: "blob" });
  const url = window.URL.createObjectURL(new Blob([res.data], { type: "text/csv" }));
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  window.URL.revokeObjectURL(url);
}

export { ADMIN_TOKEN_KEY };
