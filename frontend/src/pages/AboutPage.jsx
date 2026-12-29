import { motion } from "framer-motion";
import { Building2, Cpu, Globe, Layers, Mail, MapPin, ShieldCheck } from "lucide-react";

const CAPABILITIES = [
  {
    icon: Layers,
    title: "Enterprise & Custom ERP",
    desc: "Tailored enterprise-grade software and custom ERP systems engineered for reliability and scale.",
  },
  {
    icon: Globe,
    title: "Cloud-Native SaaS Platforms",
    desc: "Scalable web platforms and modern SaaS products built with clean, resilient cloud architectures.",
  },
  {
    icon: Cpu,
    title: "AI-Powered Automation",
    desc: "Intelligent workflows and media processing pipelines designed to accelerate modern teams.",
  },
  {
    icon: ShieldCheck,
    title: "Security-First Engineering",
    desc: "Robust security architectures and privacy-focused engineering across every product we ship.",
  },
];

export default function AboutPage() {
  return (
    <motion.div initial={{ opacity: 0, y: 16 }} animate={{ opacity: 1, y: 0 }} className="space-y-8">
      <div className="flex flex-col gap-5 rounded-[16px] border border-[#303030] bg-[#202020] p-6 sm:p-8 md:flex-row md:items-center md:justify-between">
        <div className="flex items-start gap-5">
          <img
            src="/jm-logo.png"
            alt="JM Vertex Technologies"
            className="h-16 w-16 shrink-0 rounded-2xl border border-[#F5D66E]/35 bg-white object-contain p-1.5 shadow-lg"
          />
          <div className="space-y-2">
            <div className="inline-flex items-center gap-2 rounded-full border border-[#F5D66E]/30 bg-[#F5D66E]/10 px-3 py-1 text-[11px] font-bold uppercase tracking-wider text-[#F5D66E]">
              <Building2 size={12} />
              About the Company
            </div>
            <h1 className="text-2xl font-extrabold tracking-tight text-white sm:text-3xl">
              JM Vertex Technologies Private Limited
            </h1>
            <p className="text-xs font-bold uppercase tracking-widest text-[#F5D66E]">
              Think Vertex · Build Feature
            </p>
          </div>
        </div>

        <div className="flex flex-wrap gap-3 text-xs text-[#A3A3A3]">
          <span className="inline-flex items-center gap-1.5 rounded-xl border border-[#303030] bg-[#161616] px-3.5 py-2">
            <MapPin size={14} className="text-[#F5D66E]" />
            Tamil Nadu, India
          </span>
          <a
            href="https://jmvertextechnologies.com"
            target="_blank"
            rel="noreferrer"
            className="inline-flex items-center gap-1.5 rounded-xl border border-[#303030] bg-[#161616] px-3.5 py-2 text-[#E5E5E5] hover:border-[#F5D66E]/50 hover:text-[#F5D66E] transition-colors"
          >
            <Globe size={14} className="text-[#F5D66E]" />
            jmvertextechnologies.com
          </a>
        </div>
      </div>

      <section className="rounded-[16px] border border-[#303030] bg-[#202020] p-6 space-y-4">
        <h2 className="text-lg font-bold text-white">Who We Are</h2>
        <p className="text-sm leading-relaxed text-[#A3A3A3]">
          JM Vertex Technologies Private Limited is an Indian software and product engineering company headquartered in Tamil Nadu, India. We partner with businesses and creators to build enterprise-grade software, custom ERP systems, scalable web platforms, cloud-native SaaS applications, AI-powered automation, and security-first architectures.
        </p>
      </section>

      <section className="grid gap-4 sm:grid-cols-2">
        {CAPABILITIES.map(({ icon: Icon, title, desc }) => (
          <div
            key={title}
            className="rounded-[14px] border border-[#303030] bg-[#202020] p-5 hover:border-[#F5D66E]/40 transition-colors"
          >
            <div className="mb-3 inline-flex rounded-xl bg-[#F5D66E]/10 p-2.5 text-[#F5D66E]">
              <Icon size={18} />
            </div>
            <h3 className="text-sm font-bold text-white">{title}</h3>
            <p className="mt-1.5 text-xs leading-relaxed text-[#A3A3A3]">{desc}</p>
          </div>
        ))}
      </section>

      <section className="rounded-[16px] border border-[#303030] bg-[#202020] p-6">
        <h2 className="text-lg font-bold text-white">Contact &amp; Support</h2>
        <p className="mt-1 text-sm text-[#737373]">
          Have questions about JM Vertex Technologies or need assistance with VertexRecord? Reach out to our team:
        </p>
        <div className="mt-4 grid gap-4 sm:grid-cols-2">
          <a
            href="mailto:info@jmvertextechnologies.com"
            className="flex items-center gap-3 rounded-xl border border-[#303030] bg-[#161616] p-4 hover:border-[#F5D66E]/50 transition-colors"
          >
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[#F5D66E]/15 text-[#F5D66E]">
              <Mail size={18} />
            </div>
            <div>
              <div className="text-xs font-semibold uppercase tracking-wider text-[#737373]">General Inquiries</div>
              <div className="mt-0.5 text-sm font-bold text-white">info@jmvertextechnologies.com</div>
            </div>
          </a>
          <a
            href="mailto:support@jmvertextechnologies.com"
            className="flex items-center gap-3 rounded-xl border border-[#303030] bg-[#161616] p-4 hover:border-[#F5D66E]/50 transition-colors"
          >
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[#F5D66E]/15 text-[#F5D66E]">
              <Mail size={18} />
            </div>
            <div>
              <div className="text-xs font-semibold uppercase tracking-wider text-[#737373]">Technical Support</div>
              <div className="mt-0.5 text-sm font-bold text-white">support@jmvertextechnologies.com</div>
            </div>
          </a>
        </div>
      </section>
    </motion.div>
  );
}
