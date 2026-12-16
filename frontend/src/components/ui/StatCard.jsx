import { Play, Clock, Download, Eye } from "lucide-react";

const STATS = [
  { label: "Total Recordings", value: "0", icon: Play, color: "text-[#F5D66E]" },
  { label: "Total Duration", value: "00:00", icon: Clock, color: "text-[#A3A3A3]" },
  { label: "Total Views", value: "0", icon: Eye, color: "text-[#A3A3A3]" },
  { label: "Total Downloads", value: "0", icon: Download, color: "text-[#A3A3A3]" },
];

export default function StatCard({ recordings = [], totalDuration = 0 }) {
  const totalRecordings = recordings.length;
  const totalSeconds = recordings.reduce((sum, r) => sum + (r.duration_seconds || 0), 0);
  const h = Math.floor(totalSeconds / 3600);
  const m = Math.floor((totalSeconds % 3600) / 60);
  const s = totalSeconds % 60;
  const durationStr = h ? `${h}:${String(m).padStart(2,"0")}:${String(s).padStart(2,"0")}` : `${String(m).padStart(2,"0")}:${String(s).padStart(2,"0")}`;

  const data = [
    { label: "Total Recordings", value: String(totalRecordings), icon: Play, color: "text-[#F5D66E]" },
    { label: "Total Duration", value: durationStr, icon: Clock, color: "text-[#A3A3A3]" },
    { label: "Total Views", value: "0", icon: Eye, color: "text-[#A3A3A3]" },
    { label: "Total Downloads", value: "0", icon: Download, color: "text-[#A3A3A3]" },
  ];

  return (
    <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
      {data.map((stat) => (
        <div
          key={stat.label}
          className="rounded-[12px] border border-[#303030] bg-[#202020] p-5 hover:border-[#F5D66E]/40 transition-colors duration-200"
        >
          <div className="flex items-center justify-between mb-2">
            <div className="rounded-[8px] p-2 bg-[#F5D66E]/10 text-[#F5D66E]">
              <stat.icon size={16} />
            </div>
          </div>
          <p className="text-xs font-semibold text-[#737373] uppercase tracking-wider">{stat.label}</p>
          <p className="mt-1 text-2xl font-extrabold text-white tabular-nums">{stat.value}</p>
        </div>
      ))}
    </div>
  );
}
