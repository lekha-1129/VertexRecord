import { useState } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import { Eye, EyeOff, Loader2, Lock, Mail, Shield } from "lucide-react";
import toast from "react-hot-toast";
import { useAdminAuth } from "../AdminAuthContext";
import { adminErrMsg } from "../adminApi";

export default function AdminLogin() {
  const { login, authError, retryAuthentication, loading: authLoading } = useAdminAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPw, setShowPw] = useState(false);
  const [capsLockOn, setCapsLockOn] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState("");

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError("");
    if (!email.trim() || !password) {
      setError("Please enter your administrator email and password.");
      return;
    }
    setSubmitting(true);
    try {
      await login(email.trim(), password);
      toast.success("Signed in to VertexRecord Admin");
      const target = location.state?.from?.pathname || "/admin/dashboard";
      navigate(target, { replace: true });
    } catch (err) {
      setError(adminErrMsg(err));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div id="admin-login" className="flex min-h-screen items-center justify-center bg-[#090909] px-4 py-12 text-[#F5F5F5]">
      <div className="w-full max-w-md rounded-lg border border-neutral-800 bg-[#121212] p-8 shadow-2xl">
        <div className="flex flex-col items-center text-center">
          <img
            src="/jm-logo.png"
            alt="JM Logo"
            className="h-12 w-12 rounded-lg border border-[#D4AF37]/40 bg-white object-contain p-1 shadow-md"
          />
          <h1 className="mt-4 text-xl font-semibold tracking-tight text-[#F5F5F5]">
            Administrator sign in
          </h1>
          <p className="mt-1 text-sm text-[#A1A1AA]">
            Secure access to the VertexRecord administration console.
          </p>
        </div>

        <form onSubmit={handleSubmit} aria-busy={submitting} className="mt-8 space-y-4">
          {authError && (
            <div role="alert" className="rounded-md border border-amber-500/30 bg-amber-500/5 px-3.5 py-3 text-sm text-amber-100">
              <p>{adminErrMsg(authError)} Your saved session is still available; sign in again or retry verification.</p>
              <button
                type="button"
                onClick={retryAuthentication}
                disabled={authLoading}
                className="mt-3 min-h-10 rounded-md border border-amber-300/40 px-3 font-medium text-amber-100 hover:bg-amber-200/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#D4AF37] disabled:opacity-50"
              >
                {authLoading ? "Checking session..." : "Retry session check"}
              </button>
            </div>
          )}
          {error && (
            <div id="admin-login-error" role="alert" aria-live="assertive" className="rounded-md border border-rose-500/30 bg-rose-950/30 px-3.5 py-3 text-sm text-rose-300">
              {error}
            </div>
          )}

          <div>
            <label htmlFor="admin-login-email" className="mb-1.5 block text-sm font-medium text-[#A1A1AA]">
              Administrator Email
            </label>
            <div className="relative">
              <Mail size={15} className="absolute left-3 top-1/2 -translate-y-1/2 text-[#A1A1AA]" />
              <input
                id="admin-login-email"
                type="email"
                autoComplete="email"
                required
                value={email}
                onChange={(e) => {
                  setEmail(e.target.value);
                  setError("");
                }}
                placeholder="admin@vertexrecord.io"
                aria-describedby={error ? "admin-login-error" : undefined}
                className="min-h-11 w-full rounded-md border border-neutral-800 bg-[#171717] py-2.5 pl-9 pr-3 text-base text-[#F5F5F5] placeholder-neutral-600 transition-colors focus:border-[#D4AF37] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#D4AF37]"
              />
            </div>
          </div>

          <div>
            <label htmlFor="admin-login-password" className="mb-1.5 block text-sm font-medium text-[#A1A1AA]">
              Password
            </label>
            <div className="relative">
              <Lock size={15} className="absolute left-3 top-1/2 -translate-y-1/2 text-[#A1A1AA]" />
              <input
                id="admin-login-password"
                type={showPw ? "text" : "password"}
                autoComplete="current-password"
                value={password}
                onChange={(e) => {
                  setPassword(e.target.value);
                  setError("");
                }}
                onKeyDown={(event) => setCapsLockOn(event.getModifierState("CapsLock"))}
                onKeyUp={(event) => setCapsLockOn(event.getModifierState("CapsLock"))}
                onBlur={() => setCapsLockOn(false)}
                placeholder="••••••••••••"
                aria-describedby={[error ? "admin-login-error" : "", capsLockOn ? "caps-lock-hint" : ""].filter(Boolean).join(" ") || undefined}
                className="min-h-11 w-full rounded-md border border-neutral-800 bg-[#171717] py-2.5 pl-9 pr-12 text-base text-[#F5F5F5] placeholder-neutral-600 transition-colors focus:border-[#D4AF37] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#D4AF37]"
              />
              <button
                type="button"
                onClick={() => setShowPw((s) => !s)}
                className="absolute right-1 top-1/2 flex min-h-10 min-w-10 -translate-y-1/2 items-center justify-center rounded text-[#A1A1AA] hover:text-[#F5F5F5] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#D4AF37]"
                aria-label={showPw ? "Hide password" : "Show password"}
                aria-pressed={showPw}
              >
                {showPw ? <EyeOff size={17} /> : <Eye size={17} />}
              </button>
            </div>
            {capsLockOn && <p id="caps-lock-hint" role="status" className="mt-2 text-sm text-amber-200">Caps Lock is on.</p>}
          </div>

          <button
            type="submit"
            disabled={submitting}
            className="mt-2 flex min-h-11 w-full items-center justify-center gap-2 rounded-md bg-[#D4AF37] px-4 py-2.5 text-sm font-semibold text-[#090909] transition-colors hover:bg-[#B89645] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white disabled:cursor-not-allowed disabled:opacity-60"
          >
            {submitting && <Loader2 size={16} className="animate-spin" />}
            {submitting ? "Signing in..." : "Sign in to Admin Console"}
          </button>
        </form>

        <p className="mt-6 text-center text-sm text-neutral-400">
          Authorized administrators only. All sessions are audited.
        </p>
      </div>
    </div>
  );
}
