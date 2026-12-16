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
  if (!e?.response) return "Cannot reach the backend server.";
  const d = e.response.data?.detail || e.response.data?.error?.message;
  if (typeof d === "string") return d;
  if (Array.isArray(d)) return d.map((x) => x.msg?.replace("Value error, ", "") || String(x)).join(". ");
  return "Request failed. Please try again.";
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
