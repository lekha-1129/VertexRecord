import { motion } from "framer-motion";
import { Loader2 } from "lucide-react";

export function Button({ children, variant = "primary", className = "", disabled, loading, onClick, style, ...p }) {
  const base = "inline-flex items-center justify-center gap-2 rounded-[10px] font-semibold text-sm transition-all duration-200 disabled:opacity-50 disabled:cursor-not-allowed";
  const styles = {
    primary: "hover:scale-[1.02] active:scale-[0.98] shadow-lg",
    ghost: "border hover:brightness-105",
    danger: "border border-[#525252]/30 hover:bg-[#3a1f1f]/40 hover:border-rose-400/50 hover:text-rose-300",
    outline: "border bg-transparent",
  };
  const variantVars = {
    primary: {
      backgroundColor: "var(--accent-color)",
      color: "var(--accent-contrast)",
      boxShadow: "0 6px 20px rgba(var(--accent-rgb), 0.25)",
    },
    ghost: {
      backgroundColor: "var(--secondary-background)",
      borderColor: "var(--border-color)",
      color: "var(--secondary-text)",
    },
    danger: {
      backgroundColor: "var(--secondary-background)",
      color: "var(--secondary-text)",
    },
    outline: {
      borderColor: "var(--border-color)",
      color: "var(--secondary-text)",
    },
  };
  return (
    <motion.button
      whileHover={{ scale: disabled || loading ? 1 : 1.02 }}
      whileTap={{ scale: 0.97 }}
      disabled={disabled || loading}
      onClick={onClick}
      style={{ ...variantVars[variant], ...style }}
      className={`${base} ${styles[variant]} ${className}`}
      {...p}
    >
      {loading && <Loader2 size={16} className="animate-spin" />}
      {children}
    </motion.button>
  );
}
