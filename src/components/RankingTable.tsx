import { motion } from "motion/react";

interface Company {
  id: string;
  nombre: string;
  contador_muertes: number;
  contador_heridos: number;
  contador_incidentes: number;
}

const MEDALS = ["🥇", "🥈", "🥉"];

export default function RankingTable({ companies }: { companies: Company[] }) {
  const maxMuertes = Math.max(...companies.map((c) => c.contador_muertes), 1);

  return (
    <div className="bg-zinc-900/60 backdrop-blur border border-zinc-800 rounded-2xl overflow-hidden">
      <div className="p-5 bg-gradient-to-r from-zinc-800/80 to-zinc-900/80 border-b border-zinc-700/50 flex items-center gap-3">
        <div className="w-2.5 h-2.5 bg-red-500 rounded-full animate-pulse shadow-[0_0_12px_rgba(239,68,68,0.7)]" />
        <h3 className="text-white font-black uppercase tracking-tight text-sm">
          Ranking de Operadoras
        </h3>
      </div>
      <div className="overflow-x-auto">
        <table className="w-full text-left">
          <thead>
            <tr className="text-zinc-500 text-[10px] uppercase font-bold border-b border-zinc-800/80">
              <th className="px-5 py-3 tracking-widest">Puesto</th>
              <th className="px-5 py-3 tracking-widest">Operadora</th>
              <th className="px-5 py-3 text-right tracking-widest">Fallecidos</th>
              <th className="px-5 py-3 text-right tracking-widest">Heridos</th>
              <th className="px-5 py-3 text-right tracking-widest">Incidentes</th>
            </tr>
          </thead>
          <tbody>
            {companies.map((company, index) => (
              <motion.tr
                key={company.id}
                initial={{ opacity: 0, x: -24 }}
                animate={{ opacity: 1, x: 0 }}
                transition={{ delay: index * 0.07, type: "spring", stiffness: 200, damping: 20 }}
                className={`group border-b border-zinc-800/40 transition-colors ${
                  index === 0
                    ? "bg-red-950/10 hover:bg-red-950/20"
                    : index === 1
                    ? "bg-zinc-900/50 hover:bg-white/[0.03]"
                    : index === 2
                    ? "bg-zinc-900/30 hover:bg-white/[0.02]"
                    : "hover:bg-white/[0.015]"
                }`}
              >
                <td className="px-5 py-4">
                  <span className="text-xl">{index < 3 ? MEDALS[index] : `#${index + 1}`}</span>
                </td>
                <td className="px-5 py-4">
                  <span className="font-black uppercase text-white text-sm tracking-tight">
                    {company.nombre}
                  </span>
                </td>
                <td className="px-5 py-4 text-right">
                  <span className="bg-red-500/15 text-red-400 px-3 py-1.5 rounded-lg font-black font-mono text-sm border border-red-500/20 group-hover:border-red-500/40 transition-colors">
                    {company.contador_muertes}
                  </span>
                </td>
                <td className="px-5 py-4 text-right">
                  <span className="bg-orange-500/15 text-orange-400 px-3 py-1.5 rounded-lg font-black font-mono text-sm border border-orange-500/20 group-hover:border-orange-500/40 transition-colors">
                    {company.contador_heridos}
                  </span>
                </td>
                <td className="px-5 py-4 text-right">
                  <span className="text-zinc-400 font-black text-sm">{company.contador_incidentes}</span>
                </td>
              </motion.tr>
            ))}
            {companies.length === 0 && (
              <tr>
                <td colSpan={5} className="px-5 py-14 text-center text-zinc-600 italic text-sm font-mono uppercase">
                  Sin datos registrados aún.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
      {companies.length > 0 && (
        <div className="p-4 border-t border-zinc-800/50 bg-zinc-900/40">
          <div className="space-y-2">
            {companies.slice(0, 5).map((company, i) => (
              <div key={company.id} className="flex items-center gap-3">
                <span className="text-[10px] text-zinc-600 w-4 font-mono">{i + 1}</span>
                <div className="flex-1 h-1.5 bg-zinc-800 rounded-full overflow-hidden">
                  <motion.div
                    initial={{ width: 0 }}
                    animate={{ width: `${(company.contador_muertes / maxMuertes) * 100}%` }}
                    transition={{ delay: 0.3 + i * 0.1, duration: 0.6, ease: "easeOut" }}
                    className={`h-full rounded-full ${
                      i === 0
                        ? "bg-gradient-to-r from-red-600 to-red-400"
                        : i === 1
                        ? "bg-gradient-to-r from-zinc-600 to-zinc-400"
                        : i === 2
                        ? "bg-gradient-to-r from-amber-700 to-amber-500"
                        : "bg-gradient-to-r from-zinc-700 to-zinc-500"
                    }`}
                  />
                </div>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}