import { motion } from "framer-motion";
import { Gauge, HardDrive, ShieldCheck } from "lucide-react";
import { Logo } from "./ui";

const points = [
  { icon: Gauge, t: "Seven quality levels", d: "From 144p to 4K, chosen before every recording." },
  { icon: HardDrive, t: "Saved in the app first", d: "Keep recordings in your library and download only when needed." },
  { icon: ShieldCheck, t: "Private by default", d: "Only you can open, download or delete your recordings." },
];

export default function AuthLayout({ title, subtitle, children, footer }) {
  return (
    <div className="relative flex min-h-screen overflow-hidden">
      <div className="pointer-events-none absolute inset-0">
        <div className="absolute -left-32 -top-32 h-[26rem] w-[26rem] animate-blob rounded-full bg-indigo-600/30 blur-3xl" />
        <div className="absolute -right-32 top-1/2 h-[26rem] w-[26rem] animate-blob rounded-full bg-violet-600/25 blur-3xl [animation-delay:4s]" />
        <div className="absolute bottom-0 left-1/3 h-72 w-72 animate-blob rounded-full bg-rose-500/10 blur-3xl [animation-delay:8s]" />
      </div>

      <motion.section initial={{ opacity: 0, x: -30 }} animate={{ opacity: 1, x: 0 }} transition={{ duration: 0.7 }}
        className="relative hidden flex-1 flex-col justify-center gap-10 px-16 lg:flex">
        <Logo size={44} />
        <div>
          <h1 className="max-w-md text-5xl font-extrabold leading-[1.1] tracking-tight">Record your screen. Share what matters.</h1>
          <p className="mt-4 max-w-md text-slate-400">The screen recorder built for Vertex Connect teams.</p>
        </div>
        <ul className="space-y-5">
          {points.map(({ icon: Icon, t, d }, i) => (
            <motion.li key={t} initial={{ opacity: 0, x: -16 }} animate={{ opacity: 1, x: 0 }} transition={{ delay: 0.35 + i * 0.15 }} className="flex gap-4">
              <span className="grid h-11 w-11 shrink-0 place-items-center rounded-xl bg-white/5 text-indigo-300"><Icon size={20} /></span>
              <span><b className="block">{t}</b><span className="text-sm text-slate-400">{d}</span></span>
            </motion.li>
          ))}
        </ul>
      </motion.section>

      <main className="relative flex flex-1 items-center justify-center p-5">
        <motion.div initial={{ opacity: 0, y: 28, scale: 0.97 }} animate={{ opacity: 1, y: 0, scale: 1 }} transition={{ type: "spring", damping: 22, stiffness: 140 }}
          className="glass w-full max-w-md p-8">
          <div className="mb-6 lg:hidden"><Logo /></div>
          <h2 className="text-2xl font-extrabold tracking-tight">{title}</h2>
          <p className="mb-6 mt-1 text-sm text-slate-400">{subtitle}</p>
          {children}
          <p className="mt-6 text-center text-sm text-slate-400">{footer}</p>
        </motion.div>
      </main>
    </div>
  );
}
