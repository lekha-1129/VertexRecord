import { motion } from "framer-motion";
import { Loader2 } from "lucide-react";

export function Button({ children, variant = "primary", className = "", disabled, loading, onClick, ...p }) {
  const base = "inline-flex items-center justify-center gap-2 rounded-[10px] font-semibold text-sm transition-all duration-200 disabled:opacity-50 disabled:cursor-not-allowed";
  const styles = {
    primary: "bg-[#F5D66E] text-[#080808] hover:bg-[#d9b54a] hover:scale-[1.02] active:scale-[0.98] shadow-lg shadow-[#F5D66E]/30",
    ghost: "border border-[#303030] bg-[#292929] text-[#A3A3A3] hover:bg-[#F5D66E]/10 hover:text-white hover:border-[#F5D66E]/40",
    danger: "border border-[#525252]/30 bg-[#292929] text-[#A3A3A3] hover:bg-[#3a1f1f]/40 hover:border-rose-400/50 hover:text-rose-300",
    outline: "border border-[#303030] bg-transparent text-[#A3A3A3] hover:bg-[#292929] hover:text-white",
  };
  return (
    <motion.button
      whileHover={{ scale: disabled || loading ? 1 : 1.02 }}
      whileTap={{ scale: 0.97 }}
      disabled={disabled || loading}
      onClick={onClick}
      className={`${base} ${styles[variant]} ${className}`}
      {...p}
    >
      {loading && <Loader2 size={16} className="animate-spin" />}
      {children}
    </motion.button>
  );
}
