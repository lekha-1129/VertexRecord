import { createContext, useCallback, useContext, useEffect, useState } from "react";
import { Check, Crown, HardDrive, ShieldCheck, Sparkles, X, Zap } from "lucide-react";
import toast from "react-hot-toast";
import { api, errMsg } from "./api";
import { useAuth } from "./AuthContext";

const FREE_STORAGE_BYTES = 500 * 1024 * 1024;
const PRO_STORAGE_BYTES = 10 * 1024 * 1024 * 1024;
const PRO_STATUS_CACHE_KEY = "vr_pro_status_cache";

const SubscriptionContext = createContext(null);

function loadRazorpayScript() {
  return new Promise((resolve, reject) => {
    if (typeof window !== "undefined" && window.Razorpay) {
      resolve(window.Razorpay);
      return;
    }
    const existing = document.querySelector('script[src="https://checkout.razorpay.com/v1/checkout.js"]');
    if (existing) {
      existing.addEventListener("load", () => resolve(window.Razorpay));
      existing.addEventListener("error", () => reject(new Error("Failed to load Razorpay checkout")));
      return;
    }
    const script = document.createElement("script");
    script.src = "https://checkout.razorpay.com/v1/checkout.js";
    script.async = true;
    script.onload = () => resolve(window.Razorpay);
    script.onerror = () => reject(new Error("Failed to load Razorpay checkout"));
    document.body.appendChild(script);
  });
}

function formatPlanPrice(priceCents, currency = "INR") {
  const amount = (Number(priceCents) || 0) / 100;
  try {
    return new Intl.NumberFormat(currency === "INR" ? "en-IN" : "en-US", {
      style: "currency",
      currency,
      maximumFractionDigits: amount % 1 === 0 ? 0 : 2,
    }).format(amount);
  } catch {
    return `${currency} ${amount}`;
  }
}

const PRO_BENEFITS = [
  { icon: Sparkles, label: "4K AI Image & Video Upscaling" },
  { icon: ShieldCheck, label: "Hide Notifications During Recording" },
  { icon: HardDrive, label: "10 GB Expanded Recording Storage" },
  { icon: Zap, label: "120 FPS Ultra-Smooth Recording" },
];

export function SubscriptionProvider({ children }) {
  const { user } = useAuth();
  const [isPremium, setIsPremium] = useState(false);
  const [subscription, setSubscription] = useState(null);
  const [storageLimitBytes, setStorageLimitBytes] = useState(FREE_STORAGE_BYTES);
  const [plans, setPlans] = useState([]);
  const [keyId, setKeyId] = useState("");
  const [loading, setLoading] = useState(false);
  const [upgradeModalOpen, setUpgradeModalOpen] = useState(false);
  const [upgradeFeatureLabel, setUpgradeFeatureLabel] = useState("");
  const [selectedPlanCode, setSelectedPlanCode] = useState("pro_monthly");
  const [paying, setPaying] = useState(false);

  const refreshSubscription = useCallback(async () => {
    try {
      const plansRes = await api.get("/payments/plans");
      if (plansRes.data) {
        setPlans(plansRes.data.plans || []);
        setKeyId(plansRes.data.key_id || "");
      }
    } catch {
      // Ignore if backend is temporarily unreachable
    }

    if (!user) {
      setIsPremium(false);
      setSubscription(null);
      setStorageLimitBytes(FREE_STORAGE_BYTES);
      localStorage.removeItem(PRO_STATUS_CACHE_KEY);
      return;
    }

    setLoading(true);
    try {
      const res = await api.get("/payments/me");
      const premium = Boolean(res.data?.is_premium);
      const limit = Number(res.data?.storage_limit_bytes) || (premium ? PRO_STORAGE_BYTES : FREE_STORAGE_BYTES);
      setIsPremium(premium);
      setSubscription(res.data?.subscription || null);
      setStorageLimitBytes(limit);
      localStorage.setItem(
        PRO_STATUS_CACHE_KEY,
        JSON.stringify({ userId: user.id, isPremium: premium, storageLimitBytes: limit })
      );
    } catch {
      // Keep default free tier if offline
    } finally {
      setLoading(false);
    }
  }, [user]);

  useEffect(() => {
    refreshSubscription();
  }, [refreshSubscription]);

  const openUpgradeModal = useCallback((featureLabel = "") => {
    setUpgradeFeatureLabel(featureLabel);
    setUpgradeModalOpen(true);
  }, []);

  const closeUpgradeModal = useCallback(() => {
    if (!paying) setUpgradeModalOpen(false);
  }, [paying]);

  const startCheckout = async () => {
    if (!user) {
      toast.error("Please sign in first to upgrade to Pro");
      return;
    }
    setPaying(true);
    try {
      const [RazorpayCtor, orderRes] = await Promise.all([
        loadRazorpayScript(),
        api.post("/payments/create-order", {
          plan_code: selectedPlanCode,
          email: user.email,
          full_name: user.user_metadata?.full_name || user.full_name || user.email?.split("@")[0],
        }),
      ]);

      const { order_id, amount, currency, key_id, plan } = orderRes.data;
      const rzp = new RazorpayCtor({
        key: key_id || keyId,
        amount,
        currency,
        name: "JM VertexRecord",
        description: plan?.name || "Vertex Pro Subscription",
        image: `${window.location.origin}/jm-logo.png`,
        order_id,
        prefill: {
          name: user.user_metadata?.full_name || user.full_name || "",
          email: user.email || "",
        },
        theme: { color: "#F5D66E" },
        modal: {
          ondismiss: () => setPaying(false),
        },
        handler: async (response) => {
          try {
            await api.post("/payments/verify", {
              razorpay_order_id: response.razorpay_order_id,
              razorpay_payment_id: response.razorpay_payment_id,
              razorpay_signature: response.razorpay_signature,
              plan_code: selectedPlanCode,
              email: user.email,
              full_name: user.user_metadata?.full_name || user.full_name || user.email?.split("@")[0],
            });
            await refreshSubscription();
            setUpgradeModalOpen(false);
            toast.success("Welcome to VertexRecord Pro! All premium features unlocked.");
          } catch (err) {
            toast.error(errMsg(err));
          } finally {
            setPaying(false);
          }
        },
      });

      rzp.on("payment.failed", (resp) => {
        setPaying(false);
        toast.error(resp?.error?.description || "Payment failed. Please try again.");
      });

      rzp.open();
    } catch (err) {
      setPaying(false);
      toast.error(err?.message && !err.response ? err.message : errMsg(err));
    }
  };

  return (
    <SubscriptionContext.Provider
      value={{
        isPremium,
        subscription,
        storageLimitBytes,
        plans,
        keyId,
        loading,
        upgradeModalOpen,
        upgradeFeatureLabel,
        openUpgradeModal,
        closeUpgradeModal,
        refreshSubscription,
      }}
    >
      {children}

      {upgradeModalOpen && (
        <div
          onClick={closeUpgradeModal}
          className="fixed inset-0 z-[100] grid place-items-center bg-black/75 p-4 backdrop-blur-sm animate-fadeIn"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-lg rounded-[18px] border border-[#F5D66E]/35 bg-[#161616] p-6 text-white shadow-2xl"
          >
            <div className="flex items-start justify-between gap-4">
              <div className="flex items-center gap-3">
                <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-[#F5D66E]/15 text-[#F5D66E]">
                  <Crown size={22} />
                </div>
                <div>
                  <h2 className="text-lg font-extrabold tracking-tight">Upgrade to Vertex Pro</h2>
                  <p className="text-xs text-[#A3A3A3]">
                    {upgradeFeatureLabel
                      ? `Unlock ${upgradeFeatureLabel} and all Pro capabilities`
                      : "Unlock 4K upscaling, 120 FPS, notification hiding, and 10 GB storage"}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={closeUpgradeModal}
                disabled={paying}
                className="rounded-lg p-1.5 text-[#A3A3A3] hover:bg-[#292929] hover:text-white"
                aria-label="Close upgrade modal"
              >
                <X size={18} />
              </button>
            </div>

            <div className="mt-5 grid grid-cols-1 gap-2.5 sm:grid-cols-2">
              {PRO_BENEFITS.map(({ icon: Icon, label }) => (
                <div
                  key={label}
                  className="flex items-center gap-2.5 rounded-xl border border-[#2C2C2C] bg-[#1F1F1F] px-3 py-2.5 text-xs font-medium text-[#E5E5E5]"
                >
                  <Icon size={15} className="shrink-0 text-[#F5D66E]" />
                  <span>{label}</span>
                </div>
              ))}
            </div>

            <div className="mt-5 grid grid-cols-1 gap-3 sm:grid-cols-2">
              {(plans.length
                ? plans
                : [
                    { code: "pro_monthly", name: "Vertex Pro Monthly", billing_cycle: "monthly", price_cents: 49900, currency: "INR" },
                    { code: "pro_annual", name: "Vertex Pro Annual", billing_cycle: "annual", price_cents: 499900, currency: "INR" },
                  ]
              ).map((p) => {
                const active = selectedPlanCode === p.code;
                return (
                  <button
                    key={p.code}
                    type="button"
                    onClick={() => setSelectedPlanCode(p.code)}
                    className={`rounded-xl border p-4 text-left transition ${
                      active
                        ? "border-[#F5D66E] bg-[#F5D66E]/10"
                        : "border-[#303030] bg-[#1E1E1E] hover:border-[#F5D66E]/40"
                    }`}
                  >
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-bold uppercase tracking-wider text-[#A3A3A3]">
                        {p.billing_cycle}
                      </span>
                      {active && <Check size={16} className="text-[#F5D66E]" />}
                    </div>
                    <div className="mt-1 text-xl font-extrabold text-white">
                      {formatPlanPrice(p.price_cents, p.currency)}
                      <span className="text-xs font-normal text-[#A3A3A3]">
                        /{p.billing_cycle === "annual" ? "yr" : "mo"}
                      </span>
                    </div>
                    <div className="mt-0.5 text-xs text-[#A3A3A3]">{p.name}</div>
                  </button>
                );
              })}
            </div>

            <div className="mt-6 flex items-center justify-end gap-3">
              <button
                type="button"
                onClick={closeUpgradeModal}
                disabled={paying}
                className="rounded-[10px] border border-[#303030] bg-[#242424] px-4 py-2.5 text-sm font-semibold text-[#A3A3A3] hover:text-white disabled:opacity-50"
              >
                Maybe later
              </button>
              <button
                type="button"
                onClick={startCheckout}
                disabled={paying}
                className="inline-flex items-center gap-2 rounded-[10px] bg-[#F5D66E] px-5 py-2.5 text-sm font-bold text-[#080808] shadow-lg shadow-[#F5D66E]/25 hover:bg-[#d9b54a] disabled:opacity-50"
              >
                <Crown size={16} />
                {paying ? "Opening Razorpay..." : "Pay with Razorpay"}
              </button>
            </div>
          </div>
        </div>
      )}
    </SubscriptionContext.Provider>
  );
}

export function useSubscription() {
  const ctx = useContext(SubscriptionContext);
  if (!ctx) {
    return {
      isPremium: false,
      subscription: null,
      storageLimitBytes: FREE_STORAGE_BYTES,
      plans: [],
      keyId: "",
      loading: false,
      upgradeModalOpen: false,
      upgradeFeatureLabel: "",
      openUpgradeModal: () => {},
      closeUpgradeModal: () => {},
      refreshSubscription: async () => {},
    };
  }
  return ctx;
}
