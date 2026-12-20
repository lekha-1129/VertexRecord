import { useEffect, useRef } from "react";
import { AlertTriangle, ArrowDownRight, ArrowUpRight, Calendar, Download, Loader2, RefreshCw, X } from "lucide-react";

export function fmtBytes(bytes) {
  const b = Number(bytes) || 0;
  if (b < 1024) return `${b} B`;
  const units = ["KB", "MB", "GB", "TB"];
  let idx = -1;
  let val = b;
  do {
    val /= 1024;
    idx++;
  } while (val >= 1024 && idx < units.length - 1);
  return `${val.toFixed(1)} ${units[idx]}`;
}

export function fmtDuration(seconds) {
  const s = Math.max(0, Math.round(Number(seconds) || 0));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = s % 60;
  const pad = (n) => String(n).padStart(2, "0");
  return h > 0 ? `${h}h ${pad(m)}m` : `${m}m ${pad(sec)}s`;
}

export function fmtCurrency(cents, currency = "USD") {
  const amount = (Number(cents) || 0) / 100;
  return new Intl.NumberFormat("en-US", {
    style: "currency",
    currency: currency || "USD",
    minimumFractionDigits: 2,
  }).format(amount);
}

export function fmtDateTime(iso) {
  if (!iso) return "—";
  try {
    return new Date(iso).toLocaleString(undefined, {
      year: "numeric",
      month: "short",
      day: "numeric",
      hour: "2-digit",
      minute: "2-digit",
    });
  } catch {
    return iso;
  }
}

export function fmtNumber(n) {
  return new Intl.NumberFormat("en-US").format(Number(n) || 0);
}

export function StatCard({ title, value, subtitle, growth, icon: Icon, highlight = false, loading = false }) {
  if (loading) {
    return (
      <div className="rounded-lg border border-neutral-800 bg-[#171717] p-5 animate-pulse">
        <div className="h-3 w-24 rounded bg-neutral-800" />
        <div className="mt-4 h-7 w-28 rounded bg-neutral-800" />
        <div className="mt-3 h-3 w-32 rounded bg-neutral-800" />
      </div>
    );
  }

  const hasGrowth = typeof growth === "number" && !Number.isNaN(growth);
  const positive = growth >= 0;

  return (
    <div
      className={`rounded-lg border p-5 transition-colors ${
        highlight
          ? "border-[#D4AF37]/40 bg-[#171717]"
          : "border-neutral-800/90 bg-[#171717] hover:border-neutral-700"
      }`}
    >
      <div className="flex items-start justify-between gap-3">
        <span className="text-xs font-medium uppercase tracking-wider text-[#A1A1AA]">{title}</span>
        {Icon && (
          <div className="rounded-md border border-[#D4AF37]/25 bg-[#D4AF37]/10 p-1.5 text-[#D4AF37]">
            <Icon size={16} />
          </div>
        )}
      </div>
      <div className={`mt-3 text-2xl font-semibold tracking-tight ${highlight ? "text-[#D4AF37]" : "text-[#F5F5F5]"}`}>
        {value}
      </div>
      <div className="mt-2 flex items-center justify-between gap-2 text-xs">
        <span className="text-[#A1A1AA] truncate">{subtitle || "\u00A0"}</span>
        {hasGrowth && (
          <span
            className={`inline-flex items-center gap-0.5 font-medium ${
              positive ? "text-emerald-400" : "text-rose-400"
            }`}
          >
            {positive ? <ArrowUpRight size={13} /> : <ArrowDownRight size={13} />}
            {Math.abs(growth)}%
          </span>
        )}
      </div>
    </div>
  );
}

export function Panel({ title, subtitle, action, children, className = "" }) {
  return (
    <section className={`rounded-lg border border-neutral-800/90 bg-[#171717] ${className}`}>
      {(title || action) && (
        <header className="flex flex-wrap items-center justify-between gap-3 border-b border-neutral-800/80 px-5 py-4">
          <div>
            <h2 className="text-lg font-semibold tracking-tight text-[#F5F5F5]">{title}</h2>
            {subtitle && <p className="mt-1 text-sm text-[#A1A1AA]">{subtitle}</p>}
          </div>
          {action && <div className="flex items-center gap-2">{action}</div>}
        </header>
      )}
      <div className="p-5">{children}</div>
    </section>
  );
}

export function StatusBadge({ status, label }) {
  const s = String(status || "").toLowerCase();
  let cls = "border-neutral-700 bg-neutral-800/80 text-neutral-300";
  if (["active", "accepted", "sent", "succeeded", "connected", "operational", "available", "healthy", "premium"].includes(s)) {
    cls = "border-[#D4AF37]/40 bg-[#D4AF37]/10 text-[#D4AF37]";
  } else if (["suspended", "failed", "critical", "disconnected", "unavailable", "error"].includes(s)) {
    cls = "border-rose-500/30 bg-rose-500/10 text-rose-400";
  } else if (["cancelled", "expired", "warning", "pending", "refunded", "configured_unverified", "unmonitored", "not_configured", "degraded"].includes(s)) {
    cls = "border-amber-500/30 bg-amber-500/10 text-amber-300";
  }
  return (
    <span className={`inline-flex items-center rounded border px-2 py-0.5 text-[11px] font-medium capitalize ${cls}`}>
      {label || status || "—"}
    </span>
  );
}

export function EmptyState({ title = "No data available", message = "No records match the current filters." }) {
  return (
    <div className="flex flex-col items-center justify-center rounded-md border border-dashed border-neutral-800 py-12 px-4 text-center">
      <p className="text-sm font-medium text-[#F5F5F5]">{title}</p>
      <p className="mt-1 max-w-md text-xs text-[#A1A1AA]">{message}</p>
    </div>
  );
}

export function ErrorState({ message, onRetry, title = "Unable to load data", retryLabel = "Retry" }) {
  return (
    <div role="alert" className="flex flex-col items-center justify-center rounded-lg border border-rose-500/30 bg-rose-950/15 py-10 px-4 text-center">
      <AlertTriangle className="text-rose-400" size={24} />
      <p className="mt-2 text-base font-medium text-[#F5F5F5]">{title}</p>
      <p className="mt-1 text-sm text-[#A1A1AA]">{message}</p>
      {onRetry && (
        <button
          type="button"
          onClick={onRetry}
          className="mt-4 min-h-10 rounded-md border border-[#D4AF37]/40 bg-[#D4AF37]/10 px-4 py-2 text-sm font-medium text-[#D4AF37] hover:bg-[#D4AF37]/20 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#D4AF37] transition-colors"
        >
          {retryLabel}
        </button>
      )}
    </div>
  );
}

export function ExportButton({ onClick, loading = false, label = "Export CSV" }) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={loading}
      className="inline-flex items-center gap-1.5 rounded-md border border-[#D4AF37]/40 bg-[#D4AF37]/10 px-3 py-1.5 text-xs font-medium text-[#D4AF37] hover:bg-[#D4AF37]/20 disabled:opacity-50 transition-colors"
    >
      {loading ? <Loader2 size={13} className="animate-spin" /> : <Download size={13} />}
      {label}
    </button>
  );
}

export function RefreshControl({ onRefresh, loading = false, lastUpdated }) {
  return (
    <div className="flex flex-wrap items-center justify-end gap-3">
      <span className="text-[11px] text-[#A1A1AA]" aria-live="polite">
        {lastUpdated ? `Updated ${fmtDateTime(lastUpdated)}` : "Not refreshed yet"}
      </span>
      <button
        type="button"
        onClick={onRefresh}
        disabled={loading}
        aria-label="Refresh data"
        className="inline-flex min-h-10 items-center gap-2 rounded-md border border-neutral-800 bg-[#101010] px-3 text-xs font-medium text-[#F5F5F5] hover:border-[#D4AF37]/50 hover:text-[#D4AF37] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#D4AF37] disabled:cursor-not-allowed disabled:opacity-50"
      >
        <RefreshCw size={14} className={loading ? "animate-spin" : ""} />
        Refresh
      </button>
    </div>
  );
}

export function DateRangeBar({ value, onChange, startDate, endDate, onCustomChange }) {
  const presets = [
    { id: "today", label: "Today" },
    { id: "7d", label: "7D" },
    { id: "30d", label: "30D" },
    { id: "90d", label: "90D" },
    { id: "all", label: "All" },
    { id: "custom", label: "Custom" },
  ];

  return (
    <div className="flex flex-wrap items-center gap-2">
      <div className="inline-flex items-center rounded-md border border-neutral-800 bg-[#101010] p-0.5">
        {presets.map((p) => {
          const active = value === p.id;
          return (
            <button
              key={p.id}
              type="button"
              onClick={() => onChange(p.id)}
              aria-pressed={active}
              className={`rounded px-2.5 py-1 text-xs font-medium transition-colors ${
                active
                  ? "bg-[#D4AF37] text-[#090909]"
                  : "text-[#A1A1AA] hover:text-[#F5F5F5]"
              }`}
            >
              {p.label}
            </button>
          );
        })}
      </div>
      {value === "custom" && (
        <div className="flex items-center gap-1.5 text-xs">
          <Calendar size={13} className="text-[#D4AF37]" />
          <input
            type="date"
            value={startDate}
            onChange={(e) => onCustomChange(e.target.value, endDate)}
            aria-label="Start date"
            className="rounded border border-neutral-800 bg-[#101010] px-2 py-1 text-xs text-[#F5F5F5] focus:border-[#D4AF37] focus:outline-none"
          />
          <span className="text-[#A1A1AA]">to</span>
          <input
            type="date"
            value={endDate}
            onChange={(e) => onCustomChange(startDate, e.target.value)}
            aria-label="End date"
            className="rounded border border-neutral-800 bg-[#101010] px-2 py-1 text-xs text-[#F5F5F5] focus:border-[#D4AF37] focus:outline-none"
          />
        </div>
      )}
    </div>
  );
}

export function ConfirmModal({ open, title, message, confirmLabel = "Confirm", danger = false, loading = false, onConfirm, onCancel }) {
  const cancelButtonRef = useRef(null);
  const dialogRef = useRef(null);
  const onCancelRef = useRef(onCancel);
  const loadingRef = useRef(loading);

  useEffect(() => {
    onCancelRef.current = onCancel;
  }, [onCancel]);

  useEffect(() => {
    loadingRef.current = loading;
  }, [loading]);

  useEffect(() => {
    if (!open) return undefined;
    const previousFocus = document.activeElement;
    cancelButtonRef.current?.focus();
    const handleKeyDown = (event) => {
      if (event.key === "Escape" && !loadingRef.current) {
        onCancelRef.current?.();
        return;
      }
      if (event.key !== "Tab") return;
      const focusable = dialogRef.current?.querySelectorAll(
        'button:not(:disabled), [href], input:not(:disabled), select:not(:disabled), textarea:not(:disabled), [tabindex]:not([tabindex="-1"])'
      );
      if (!focusable?.length) {
        event.preventDefault();
        return;
      }
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => {
      window.removeEventListener("keydown", handleKeyDown);
      if (previousFocus instanceof HTMLElement && previousFocus.isConnected) previousFocus.focus();
    };
  }, [open]);

  if (!open) return null;
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4">
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="confirm-modal-title"
        aria-describedby="confirm-modal-message"
        ref={dialogRef}
        className="w-full max-w-md rounded-lg border border-neutral-800 bg-[#171717] p-6 shadow-2xl"
      >
        <div className="flex items-start justify-between gap-3">
          <h3 id="confirm-modal-title" className="text-base font-semibold text-[#F5F5F5]">{title}</h3>
          <button
            type="button"
            onClick={onCancel}
            aria-label="Close confirmation dialog"
            className="rounded text-[#A1A1AA] hover:text-[#F5F5F5] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#D4AF37]"
          >
            <X size={18} />
          </button>
        </div>
        <p id="confirm-modal-message" className="mt-2 text-sm text-[#A1A1AA]">{message}</p>
        <div className="mt-6 flex justify-end gap-2">
          <button
            type="button"
            onClick={onCancel}
            ref={cancelButtonRef}
            disabled={loading}
            className="min-h-10 rounded-md border border-neutral-700 bg-transparent px-4 py-2 text-xs font-medium text-[#F5F5F5] hover:bg-neutral-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#D4AF37]"
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={onConfirm}
            disabled={loading}
            className={`inline-flex min-h-10 items-center gap-1.5 rounded-md px-4 py-2 text-xs font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white ${
              danger
                ? "bg-rose-600 text-white hover:bg-rose-500"
                : "bg-[#D4AF37] text-[#090909] hover:bg-[#B89645]"
            }`}
          >
            {loading && <Loader2 size={13} className="animate-spin" />}
            {confirmLabel}
          </button>
        </div>
      </div>
    </div>
  );
}

export function Pagination({ page, totalPages, total, onPageChange }) {
  if (totalPages <= 1) return null;
  return (
    <div className="mt-4 flex flex-wrap items-center justify-between gap-2 border-t border-neutral-800 pt-4 text-xs text-[#A1A1AA]">
      <span>
        Page <strong className="text-[#F5F5F5]">{page}</strong> of{" "}
        <strong className="text-[#F5F5F5]">{totalPages}</strong> ({fmtNumber(total)} total)
      </span>
      <div className="flex items-center gap-2">
        <button
          type="button"
          disabled={page <= 1}
          onClick={() => onPageChange(page - 1)}
          className="rounded border border-neutral-800 bg-[#101010] px-3 py-1 text-[#F5F5F5] hover:border-[#D4AF37]/50 disabled:opacity-40"
        >
          Previous
        </button>
        <button
          type="button"
          disabled={page >= totalPages}
          onClick={() => onPageChange(page + 1)}
          className="rounded border border-neutral-800 bg-[#101010] px-3 py-1 text-[#F5F5F5] hover:border-[#D4AF37]/50 disabled:opacity-40"
        >
          Next
        </button>
      </div>
    </div>
  );
}
