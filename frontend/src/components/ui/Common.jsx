import { motion } from "framer-motion";
import { Clapperboard, Search } from "lucide-react";
import { Button } from "./Button";

export function EmptyState({ icon: Icon = Clapperboard, title, subtitle, action, actionLabel }) {
  return (
    <div className="rounded-[16px] border border-[#303030] bg-[#202020] p-10 text-center">
      <motion.div
        animate={{ y: [0, -6, 0] }}
        transition={{ repeat: Infinity, duration: 2.4 }}
        className="inline-flex h-14 w-14 items-center justify-center rounded-full bg-[#F5D66E]/10 text-[#F5D66E] mb-4"
      >
        <Icon size={32} />
      </motion.div>
      <h3 className="text-lg font-bold text-white">{title}</h3>
      <p className="mt-2 text-sm text-[#737373] max-w-xs mx-auto">{subtitle}</p>
      {action && actionLabel && (
        <Button variant="primary" className="mt-6" onClick={action}>
          {actionLabel}
        </Button>
      )}
    </div>
  );
}

export function LoadingSkeleton({ className = "", h = "4", w = "full" }) {
  return (
    <div className={`skeleton ${className}`} style={{ height: h === "full" ? "auto" : h, width: w === "full" ? "100%" : w }} />
  );
}

export function PageLoading({ className = "" }) {
  return (
    <div className={`flex flex-col items-center justify-center gap-3 py-20 ${className}`}>
      <div className="h-8 w-8 border-4 border-[#303030] border-t-[#F5D66E] rounded-full animate-spin" />
      <p className="text-sm text-[#A3A3A3]">Loading...</p>
    </div>
  );
}

export function SearchBar({ value, onChange, placeholder = "Search...", className = "", id = "search-bar", name = "search" }) {
  return (
    <div className={`relative ${className}`}>
      <div className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-[#737373]">
        <Search size={16} />
      </div>
      <input
        id={id}
        name={name}
        type="search"
        value={value}
        onChange={onChange}
        placeholder={placeholder}
        className="input-field !pl-10"
      />
    </div>
  );
}

export function Modal({ open, onClose, title, className = "" }) {
  if (!open) return null;
  return (
    <div
      onClick={onClose}
      className="fixed inset-0 z-50 grid place-items-center bg-black/70 p-4 backdrop-blur-sm"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className={`rounded-[16px] border border-[#303030] bg-[#202020] p-6 shadow-2xl w-full max-w-lg animate-slideIn ${className}`}
      >
        {title && (
          <div className="flex items-center justify-between mb-6">
            <h3 className="text-lg font-bold text-white">{title}</h3>
            <button
              onClick={onClose}
              className="rounded-[8px] p-1.5 text-[#737373] hover:bg-[#292929] hover:text-white"
              aria-label="Close"
            >
              ✕
            </button>
          </div>
        )}
        {title && <div className="mb-4" />}
        {typeof title === "function" ? title({ onClose }) : null}
      </div>
    </div>
  );
}
