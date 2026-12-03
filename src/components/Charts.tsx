import { motion } from "motion/react";
import React from "react";
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";

interface Stats {
  total_muertes: number;
  total_heridos: number;
  total_incidentes: number;
}

interface Company {
  id: string;
  nombre: string;
  contador_muertes: number;
  contador_heridos: number;
  contador_incidentes: number;
}

const CustomTooltip = ({
  active,
  payload,
  label,
}: {
  active?: boolean;
  payload?: Array<{ value: number; name: string; color: string }>;
  label?: string;
}) => {
  if (active && payload && payload.length) {
    return (
      <div className="bg-zinc-950/95 backdrop-blur-md border border-zinc-700 p-4 rounded-xl shadow-2xl">
        <p className="text-white font-black uppercase text-xs mb-2 tracking-wider">{label}</p>
        {payload.map((entry, i) => (
          <p
            key={i}
            style={{ color: entry.color }}
            className="text-[10px] font-black uppercase tracking-wider flex items-center gap-2"
          >
            <span className="w-2 h-2 rounded-full" style={{ backgroundColor: entry.color }} />
            {entry.name}: {entry.value}
          </p>
        ))}
      </div>
    );
  }
  return null;
};

const DONUT_COLORS = ["#ef4444", "#f97316", "#eab308", "#22c55e", "#06b6d4", "#3b82f6", "#8b5cf6", "#ec4899"];

export default function Charts({ ranking, stats }: { ranking: Company[]; stats: Stats }) {
  if (!ranking || ranking.length === 0) return null;

  const top5 = ranking.slice(0, 5);

  return (
    <div className="grid grid-cols-1 lg:grid-cols-3 gap-8 mt-16">
      {/* Donut Chart */}
      <div className="bg-zinc-900/40 border border-zinc-800/60 rounded-2xl p-6 backdrop-blur-sm">
        <h3 className="text-zinc-500 font-black uppercase tracking-[0.15em] text-[10px] mb-6">
          Distribución de Muertes por Operadora
        </h3>
        <div className="h-64 w-full">
          <ResponsiveContainer width="100%" height="100%">
            <PieChart>
              <Pie data={top5} cx="50%" cy="50%" innerRadius={55} outerRadius={85} paddingAngle={3} dataKey="contador_muertes" nameKey="nombre" stroke="none">
                {top5.map((_, index) => (
                  <Cell key={`cell-${index}`} fill={DONUT_COLORS[index % DONUT_COLORS.length]} />
                ))}
              </Pie>
              <Tooltip content={<CustomTooltip />} wrapperStyle={{ outline: "none" }} cursor={{ fill: "transparent" }} />
            </PieChart>
          </ResponsiveContainer>
        </div>
        <div className="flex flex-wrap gap-x-3 gap-y-1.5 justify-center mt-3">
          {top5.map((c, i) => (
            <span key={c.id} className="flex items-center gap-1.5 text-[10px] text-zinc-500 uppercase font-bold">
              <span className="w-2.5 h-2.5 rounded-full" style={{ backgroundColor: DONUT_COLORS[i % DONUT_COLORS.length] }} />
              {c.nombre}
            </span>
          ))}
        </div>
      </div>

      {/* Bar Chart — Muertes */}
      <div className="bg-zinc-900/40 border border-zinc-800/60 rounded-2xl p-6 backdrop-blur-sm">
        <h3 className="text-zinc-500 font-black uppercase tracking-[0.15em] text-[10px] mb-6">
          Top 5 — Víctimas Fatales
        </h3>
        <div className="h-64 w-full">
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={top5} margin={{ top: 6, right: 6, left: -20, bottom: 0 }} layout="vertical">
              <CartesianGrid strokeDasharray="3 3" stroke="#27272a" horizontal={false} />
              <XAxis type="number" stroke="#52525b" fontSize={10} tickLine={false} axisLine={false} tickFormatter={(v: number) => `${v}`} />
              <YAxis type="category" dataKey="nombre" stroke="#52525b" fontSize={9} tickLine={false} axisLine={false} width={100} tick={{ fill: "#a1a1aa", fontWeight: 800, fontSize: 9 }} />
              <Tooltip content={<CustomTooltip />} wrapperStyle={{ outline: "none" }} cursor={{ fill: "#27272a", opacity: 0.5 }} />
              <Bar dataKey="contador_muertes" name="Fallecidos" radius={[0, 6, 6, 0]} barSize={14}>
                {top5.map((_, index) => (
                  <Cell key={`b-${index}`} fill={index === 0 ? "#ef4444" : "#52525b"} />
                ))}
              </Bar>
            </BarChart>
          </ResponsiveContainer>
        </div>
      </div>

      {/* Area Chart — Heridos */}
      <div className="bg-zinc-900/40 border border-zinc-800/60 rounded-2xl p-6 backdrop-blur-sm">
        <h3 className="text-zinc-500 font-black uppercase tracking-[0.15em] text-[10px] mb-6">
          Top 5 — Personas Heridas
        </h3>
        <div className="h-64 w-full">
          <ResponsiveContainer width="100%" height="100%">
            <AreaChart data={top5} margin={{ top: 6, right: 6, left: -20, bottom: 0 }}>
              <defs>
                <linearGradient id="colorHeridos2" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="5%" stopColor="#f97316" stopOpacity={0.9} />
                  <stop offset="95%" stopColor="#f97316" stopOpacity={0.05} />
                </linearGradient>
                <linearGradient id="colorMuertes2" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="5%" stopColor="#ef4444" stopOpacity={0.7} />
                  <stop offset="95%" stopColor="#ef4444" stopOpacity={0.02} />
                </linearGradient>
              </defs>
              <CartesianGrid strokeDasharray="3 3" stroke="#27272a" vertical={false} />
              <XAxis dataKey="nombre" stroke="#52525b" fontSize={9} tickLine={false} axisLine={false} />
              <YAxis stroke="#52525b" fontSize={10} tickLine={false} axisLine={false} />
              <Tooltip content={<CustomTooltip />} wrapperStyle={{ outline: "none" }} />
              <Area type="monotone" dataKey="contador_heridos" name="Heridos" stroke="#f97316" strokeWidth={2.5} fillOpacity={1} fill="url(#colorHeridos2)" />
              <Area type="monotone" dataKey="contador_muertes" name="Fallecidos" stroke="#ef4444" strokeWidth={2} fillOpacity={1} fill="url(#colorMuertes2)" />
            </AreaChart>
          </ResponsiveContainer>
        </div>
      </div>

      {/* Summary Stats */}
      {stats && (
        <motion.div className="lg:col-span-3 grid grid-cols-1 md:grid-cols-3 gap-4" initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.3, duration: 0.4 }}>
          {[
            {
              label: "Vidas Perdidas",
              value: stats.total_muertes ?? 0,
              color: "from-red-600 to-red-400",
              textColor: "text-red-400",
              icon: "💀",
            },
            {
              label: "Personas Heridas",
              value: stats.total_heridos ?? 0,
              color: "from-orange-600 to-orange-400",
              textColor: "text-orange-400",
              icon: "🚑",
            },
            {
              label: "Siniestros Registrados",
              value: stats.total_incidentes ?? 0,
              color: "from-yellow-600 to-yellow-400",
              textColor: "text-yellow-400",
              icon: "🔥",
            },
          ].map((stat, i) => (
            <div key={stat.label} className="bg-zinc-900/60 border border-zinc-800/60 rounded-2xl p-6 backdrop-blur-sm hover:border-zinc-700 transition-all">
              <div className="text-3xl mb-2">{stat.icon}</div>
              <div className={`text-3xl md:text-4xl font-black font-mono tracking-tighter bg-gradient-to-r ${stat.color} bg-clip-text text-transparent`}>
                {stat.value.toLocaleString("es-EC")}
              </div>
              <div className="text-zinc-500 font-bold uppercase text-[10px] tracking-widest mt-1">
                {stat.label}
              </div>
            </div>
          ))}
        </motion.div>
      )}
    </div>
  );
}
