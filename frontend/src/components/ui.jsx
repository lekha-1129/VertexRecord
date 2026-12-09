import { useState } from "react";
import { motion, AnimatePresence } from "framer-motion";
import { Eye, EyeOff, Check, X, Loader2 } from "lucide-react";
import { passwordRules } from "../validators";

export function Logo({ size = 36, label = "Vertex Connect" }) {
  return (
    <div className="flex items-center gap-3">
      <svg width={size} height={size} viewBox="0 0 40 40" fill="none">
        <rect width="40" height="40" rx="11" fill="url(#g)" />
        <path d="M10 12l10 17 10-17" stroke="#fff" strokeWidth="3.4" strokeLinecap="round" strokeLinejoin="round" />
        <circle cx="20" cy="12" r="2.6" fill="#ff6b6b" />
        <defs>
          <linearGradient id="g" x1="0" y1="0" x2="40" y2="40">
            <stop stopColor="#6366f1" />
            <stop offset="1" stopColor="#8b5cf6" />
          </linearGradient>
        </defs>
      </svg>
      <span className="text-lg font-extrabold tracking-tight">{label}</span>
    </div>
  );
}

export function Field({ label, icon: Icon, error, type = "text", ...props }) {
  const [show, setShow] = useState(false);
  const isPw = type === "password";
  return (
    <div>
      <label htmlFor={props.name} className="mb-1.5 block text-sm font-semibold text-slate-300">{label}</label>
      <div className="relative">
        {Icon && <Icon size={18} className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-500" />}
        <input
          id={props.name}
          type={isPw && show ? "text" : type}
          aria-invalid={!!error}
          className={`w-full rounded-xl border bg-white/5 py-3 text-sm outline-none transition placeholder:text-slate-500 focus:ring-2 ${
            Icon ? "pl-11" : "pl-4"
          } ${isPw ? "pr-11" : "pr-4"} ${
            error ? "border-rose-400/70 focus:ring-rose-400/30" : "border-white/10 focus:border-indigo-400 focus:ring-indigo-400/30"
          }`}
          {...props}
        />
        {isPw && (
          <button type="button" onClick={() => setShow(!show)} aria-label={show ? "Hide password" : "Show password"}
            className="absolute right-3 top-1/2 -translate-y-1/2 rounded-md p-1 text-slate-400 hover:text-white">
            {show ? <EyeOff size={18} /> : <Eye size={18} />}
          </button>
        )}
      </div>
      <AnimatePresence initial={false}>
        {error && (
          <motion.p key="e" role="alert" initial={{ opacity: 0, height: 0, y: -4 }} animate={{ opacity: 1, height: "auto", y: 0 }}
            exit={{ opacity: 0, height: 0 }} className="overflow-hidden pt-1.5 text-xs font-medium text-rose-300">
            {error}
          </motion.p>
        )}
      </AnimatePresence>
    </div>
  );
}

export function Button({ loading, children, variant = "primary", className = "", ...p }) {
  const styles = {
    primary: "bg-gradient-to-r from-indigo-500 to-violet-500 text-white shadow-lg shadow-indigo-500/25",
    danger: "bg-gradient-to-r from-rose-500 to-orange-500 text-white shadow-lg shadow-rose-500/25",
    ghost: "bg-white/5 text-slate-200 border border-white/10 hover:bg-white/10",
  };
  return (
    <motion.button whileHover={{ scale: p.disabled || loading ? 1 : 1.02 }} whileTap={{ scale: 0.97 }} disabled={loading || p.disabled}
      className={`inline-flex items-center justify-center gap-2 rounded-xl px-5 py-3 text-sm font-bold transition disabled:cursor-not-allowed disabled:opacity-50 ${styles[variant]} ${className}`} {...p}>
      {loading && <Loader2 size={16} className="animate-spin" />}
      {children}
    </motion.button>
  );
}

export function PasswordChecklist({ value }) {
  const passed = passwordRules.filter((r) => r.test(value)).length;
  const pct = (passed / passwordRules.length) * 100;
  const color = pct < 50 ? "bg-rose-400" : pct < 100 ? "bg-amber-400" : "bg-emerald-400";
  return (
    <div className="space-y-2.5 rounded-xl bg-white/[0.03] p-3">
      <div className="h-1.5 overflow-hidden rounded-full bg-white/10">
        <motion.div className={`h-full ${color}`} animate={{ width: `${pct}%` }} transition={{ type: "spring", stiffness: 160, damping: 20 }} />
      </div>
      <ul className="grid grid-cols-2 gap-x-3 gap-y-1">
        {passwordRules.map((r) => {
          const ok = r.test(value);
          return (
            <li key={r.id} className={`flex items-center gap-1.5 text-xs transition-colors ${ok ? "text-emerald-300" : "text-slate-500"}`}>
              <motion.span key={String(ok)} initial={{ scale: 0.4 }} animate={{ scale: 1 }}>
                {ok ? <Check size={13} /> : <X size={13} />}
              </motion.span>
              {r.label}
            </li>
          );
        })}
      </ul>
    </div>
  );
}
