import { useEffect, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { adminApi, adminErrMsg } from "../adminApi";

export default function AdminActivate() {
  const navigate = useNavigate();
  const [token] = useState(() => new URLSearchParams(window.location.hash.slice(1)).get("token") || "");
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState("");
  const [complete, setComplete] = useState(false);

  useEffect(() => {
    if (window.location.hash) {
      window.history.replaceState(
        window.history.state,
        "",
        `${window.location.pathname}${window.location.search}`,
      );
    }
  }, []);

  const handleSubmit = async (event) => {
    event.preventDefault();
    setError("");
    if (!token) {
      setError("This activation link is missing its token.");
      return;
    }
    if (password !== confirmPassword) {
      setError("The passwords do not match.");
      return;
    }

    setSubmitting(true);
    try {
      await adminApi.post("/admin/administrators/activate", { token, password });
      setComplete(true);
    } catch (err) {
      setError(adminErrMsg(err));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <main id="admin-activation" className="grid min-h-screen place-items-center bg-[#090909] px-4 py-10 text-[#F5F5F5]">
      <section className="w-full max-w-md rounded-lg border border-neutral-800 bg-[#171717] p-6 sm:p-8">
        <div className="mb-6">
          <div className="text-sm font-semibold tracking-wide">VertexRecord</div>
          <p className="mt-1 text-[10px] font-medium uppercase tracking-widest text-[#D4AF37]">Administrator activation</p>
        </div>
        {complete ? (
          <div role="status">
            <h1 className="text-lg font-semibold">Account activated</h1>
            <p className="mt-2 text-sm text-[#A1A1AA]">Your administrator account is ready. Sign in with your email and new password.</p>
            <button
              type="button"
              onClick={() => navigate("/admin/login", { replace: true })}
              className="mt-6 min-h-10 w-full rounded-md bg-[#D4AF37] px-4 py-2 text-sm font-semibold text-[#090909] hover:bg-[#B89645] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white"
            >
              Go to administrator sign in
            </button>
          </div>
        ) : (
          <>
            <h1 className="text-lg font-semibold">Set your password</h1>
            <p className="mt-2 text-sm text-[#A1A1AA]">
              This one-time activation link expires after 48 hours.
            </p>
            <form onSubmit={handleSubmit} className="mt-6 space-y-4">
              <div>
                <label htmlFor="admin-activation-password" className="mb-1.5 block text-sm font-medium text-[#A1A1AA]">
                  New password
                </label>
                <input
                  id="admin-activation-password"
                  type="password"
                  value={password}
                  onChange={(event) => setPassword(event.target.value)}
                  autoComplete="new-password"
                  minLength={8}
                  maxLength={64}
                  required
                  className="min-h-11 w-full rounded-md border border-neutral-800 bg-[#101010] px-3 text-sm text-[#F5F5F5] focus:border-[#D4AF37] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#D4AF37]"
                />
                <p className="mt-1.5 text-xs text-[#A1A1AA]">8–64 characters, including upper/lowercase, a number, and a symbol.</p>
              </div>
              <div>
                <label htmlFor="admin-activation-confirm" className="mb-1.5 block text-sm font-medium text-[#A1A1AA]">
                  Confirm password
                </label>
                <input
                  id="admin-activation-confirm"
                  type="password"
                  value={confirmPassword}
                  onChange={(event) => setConfirmPassword(event.target.value)}
                  autoComplete="new-password"
                  required
                  className="min-h-11 w-full rounded-md border border-neutral-800 bg-[#101010] px-3 text-sm text-[#F5F5F5] focus:border-[#D4AF37] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#D4AF37]"
                />
              </div>
              {error && <p role="alert" className="text-sm text-rose-300">{error}</p>}
              <button
                type="submit"
                disabled={submitting}
                className="min-h-11 w-full rounded-md bg-[#D4AF37] px-4 py-2 text-sm font-semibold text-[#090909] hover:bg-[#B89645] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white disabled:cursor-not-allowed disabled:opacity-50"
              >
                {submitting ? "Activating..." : "Activate account"}
              </button>
            </form>
            <p className="mt-5 text-center text-xs text-[#A1A1AA]">
              Already activated? <Link to="/admin/login" className="text-[#D4AF37] hover:underline">Sign in</Link>
            </p>
          </>
        )}
      </section>
    </main>
  );
}
