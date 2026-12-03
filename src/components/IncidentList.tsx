import { useState, useCallback } from "react";
import { type Key } from "react";
import { motion, AnimatePresence } from "motion/react";
import { format } from "date-fns";
import { es } from "date-fns/locale";
import { AlertTriangle, ExternalLink, Clock, ChevronDown, ChevronUp, Zap } from "lucide-react";

interface Incident {
  id: string;
  fecha_incidente: string;
  compania_nombre: string;
  num_fallecidos: number;
  num_heridos: number;
  tipo: string;
  fuente_url: string;
  fuentes_urls?: string[];
  image_url?: string;
}

const TIPOS_LABELS: { [key: string]: string } = {
  muerte_siniestro: "🩸 Siniestro fatal",
  pasarse_rojo: "🚦 Semáforo en rojo",
  pasarse_pare: "🛑 No respetó el PARE",
  subirse_vereda: "🏞️ Se subió a la vereda",
  dejar_fuera_parada: "🚏 Dejó pasajeros fuera de parada",
  dejar_carril_central: "⚠️ Dejó pasajeros en carril central",
  exceso_velocidad: "💨 Exceso de velocidad",
  agresion: "👊 Agresión a pasajeros",
  otra: "🔍 Otra infracción",
};

const TIPO_COLORS: { [key: string]: string } = {
  muerte_siniestro: "bg-red-500/20 text-red-400 border-red-500/30",
  pasarse_rojo: "bg-orange-500/20 text-orange-400 border-orange-500/30",
  pasarse_pare: "bg-orange-500/20 text-orange-400 border-orange-500/30",
  subirse_vereda: "bg-yellow-500/20 text-yellow-400 border-yellow-500/30",
  dejar_fuera_parada: "bg-blue-500/20 text-blue-400 border-blue-500/30",
  dejar_carril_central: "bg-purple-500/20 text-purple-400 border-purple-500/30",
  exceso_velocidad: "bg-cyan-500/20 text-cyan-400 border-cyan-500/30",
  agresion: "bg-pink-500/20 text-pink-400 border-pink-500/30",
  otra: "bg-zinc-500/20 text-zinc-400 border-zinc-500/30",
};

function IncidentCard({
  incident,
  index,
  onOpenLink,
}: {
  incident: Incident;
  index: number;
  onOpenLink: (url: string) => void;
  key?: Key;
}) {
  const [expanded, setExpanded] = useState(false);
  const fechaStr = incident.fecha_incidente
    ? format(new Date(incident.fecha_incidente + "T12:00:00"), "PPP", { locale: es })
    : "Fecha desconocida";

  return (
    <motion.div
      initial={{ opacity: 0, y: 16 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ delay: index * 0.07, type: "spring", stiffness: 180, damping: 22 }}
      className="group relative bg-zinc-900/70 backdrop-blur-sm border border-zinc-800 rounded-2xl overflow-hidden hover:border-zinc-600 transition-all duration-300 hover:shadow-xl hover:shadow-red-600/5"
    >
      {incident.image_url && (
        <div className="relative w-full h-44 md:h-40 bg-zinc-800 overflow-hidden shrink-0">
          <img
            src={incident.image_url}
            alt="Evidencia del incidente"
            className="w-full h-full object-cover opacity-75 group-hover:opacity-100 group-hover:scale-105 transition-all duration-500 origin-center"
            referrerPolicy="no-referrer"
            loading="lazy"
            onError={(e) => {
              (e.target as HTMLImageElement).style.display = "none";
            }}
          />
          <div className="absolute inset-0 bg-gradient-to-t from-zinc-900/80 to-transparent" />
          <div className="absolute bottom-3 left-4">
            <span className={`text-[9px] whitespace-nowrap font-black uppercase px-2.5 py-1 rounded-full border backdrop-blur-sm ${
              TIPO_COLORS[incident.tipo] || TIPO_COLORS.otra
            }`}>
              {TIPOS_LABELS[incident.tipo] || incident.tipo.replace(/_/g, " ")}
            </span>
          </div>
        </div>
      )}

      <div className="p-5 md:p-6 flex flex-col gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <span className="flex items-center gap-1.5 text-[11px] font-bold font-mono text-zinc-500 uppercase bg-black/60 border border-zinc-800 px-2.5 py-1 rounded-full">
            <Clock size={10} />
            {fechaStr}
          </span>
          {!incident.image_url && (
            <span className={`text-[9px] whitespace-nowrap font-black uppercase px-2.5 py-1 rounded-full border backdrop-blur-sm ${
              TIPO_COLORS[incident.tipo] || TIPO_COLORS.otra
            }`}>
              {TIPOS_LABELS[incident.tipo] || incident.tipo.replace(/_/g, " ")}
            </span>
          )}
        </div>

        <h4 className="text-xl md:text-2xl font-black text-white uppercase italic tracking-tight leading-tight">
          {incident.compania_nombre || "Operadora No Identificada"}
        </h4>

        <div className="flex flex-wrap gap-5">
          <div className="flex items-center gap-2.5">
            <span className="relative flex h-2.5 w-2.5">
              <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-red-400 opacity-75"></span>
              <span className="relative inline-flex rounded-full h-2.5 w-2.5 bg-red-500 shadow-[0_0_8px_rgba(239,68,68,0.8)]"></span>
            </span>
            <span className="text-xs text-zinc-300 font-black uppercase tracking-wide">
              {incident.num_fallecidos} fallecidos
            </span>
          </div>
          <div className="flex items-center gap-2.5">
            <span className="relative flex h-2.5 w-2.5">
              <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-orange-400 opacity-75"></span>
              <span className="relative inline-flex rounded-full h-2.5 w-2.5 bg-orange-500 shadow-[0_0_8px_rgba(249,115,22,0.8)]"></span>
            </span>
            <span className="text-xs text-zinc-300 font-black uppercase tracking-wide">
              {incident.num_heridos} heridos
            </span>
          </div>
        </div>

        <motion.div
          initial={false}
          animate={{ height: expanded ? "auto" : 0, opacity: expanded ? 1 : 0 }}
          transition={{ duration: 0.25 }}
          className="overflow-hidden space-y-2 pt-2"
        >
          <div className="text-[10px] text-zinc-500 uppercase font-black tracking-widest border-b border-zinc-800/80 pb-1">
            Fuentes de información ({Array.isArray(incident.fuentes_urls) ? incident.fuentes_urls.length : 1}):
          </div>
          {Array.isArray(incident.fuentes_urls) && incident.fuentes_urls.length > 0 ? (
            incident.fuentes_urls.map((url, uidx) => {
              // Extract domain for display
              let displayDomain = url;
              try { displayDomain = new URL(url).hostname.replace(/^www\./, ""); } catch {}
              return (
                <a
                  key={uidx}
                  href={url}
                  target="_blank"
                  rel="noreferrer"
                  onClick={(e) => {
                    e.preventDefault();
                    onOpenLink(url);
                  }}
                  className="flex items-center gap-1.5 text-[11px] text-zinc-400 hover:text-zinc-200 transition-colors py-0.5 no-underline font-mono"
                >
                  <span className="w-4 h-4 rounded bg-zinc-800 flex items-center justify-center text-[9px] font-bold text-zinc-500 shrink-0 font-sans border border-zinc-700/50">
                    {uidx + 1}
                  </span>
                  <span className="font-bold text-zinc-500 mr-1 shrink-0">[{displayDomain}]:</span>
                  <span className="truncate hover:underline">{url}</span>
                </a>
              );
            })
          ) : (
            <a
              href={incident.fuente_url}
              target="_blank"
              rel="noreferrer"
              onClick={(e) => {
                e.preventDefault();
                onOpenLink(incident.fuente_url);
              }}
              className="text-[11px] text-zinc-500 hover:text-zinc-300 break-all font-mono transition-colors block"
            >
              {incident.fuente_url}
            </a>
          )}
        </motion.div>

        <div className="flex items-center gap-2 pt-2 border-t border-zinc-800/60">
          <button
            onClick={(e) => {
              e.preventDefault();
              onOpenLink(incident.fuente_url);
            }}
            className="shrink-0 px-4 py-2 bg-zinc-800 hover:bg-white hover:text-black text-white border border-zinc-700/60 text-[10px] font-black uppercase rounded-xl flex items-center gap-2 transition-all self-start"
          >
            <Zap size={12} />
            Ver Noticia
          </button>
          <button
            onClick={() => setExpanded(!expanded)}
            className="px-3 py-2 text-[10px] text-zinc-500 hover:text-zinc-300 uppercase font-bold flex items-center gap-1.5 transition-colors"
          >
            {expanded ? <ChevronUp size={13} /> : <ChevronDown size={13} />}
            {expanded ? "Menos" : "Más"}
          </button>
        </div>
      </div>
    </motion.div>
  );
}

export default function IncidentList({ incidents }: { incidents: Incident[] }) {
  const [openUrl, setOpenUrl] = useState<string | null>(null);

  const handleOpenLink = useCallback((url: string) => {
    setOpenUrl(url);
    window.open(url, "_blank", "noopener,noreferrer");
  }, []);

  return (
    <div className="space-y-5">
      <h3 className="text-zinc-400 font-black uppercase tracking-[0.15em] text-xs flex items-center gap-2.5">
        <AlertTriangle size={16} className="text-orange-500" />
        Últimos Registros
      </h3>
      <div className="grid gap-4">
        {incidents.length > 0 ? (
          incidents.map((incident, i) => (
            <IncidentCard key={incident.id} incident={incident} index={i} onOpenLink={handleOpenLink} />
          ))
        ) : (
          <div className="p-10 border border-dashed border-zinc-800 rounded-2xl text-center text-zinc-600 text-sm font-mono uppercase tracking-wider">
            No hay incidentes reportados recientemente
          </div>
        )}
      </div>
    </div>
  );
}