import { useEffect, useCallback, useState } from "react";
import { motion, AnimatePresence } from "motion/react";
import { toast } from "../components/Toast";
import {
  Settings,
  Check,
  X,
  AlertTriangle,
  Trash2,
  ShieldCheck,
  Image as ImageIcon,
  Link as LinkIcon,
  ArrowLeft,
  Star,
  MoreVertical,
  ChevronDown,
  AlertCircle,
  Loader2,
} from "lucide-react";
import { Link, useNavigate } from "react-router-dom";

const ADMIN_PASSWORD = import.meta.env.VITE_ADMIN_PASSWORD ?? "";

interface Incident {
  id: string;
  fecha_incidente: string;
  compania_nombre: string;
  num_fallecidos: number;
  num_heridos: number;
  tipo: string;
  fuente_url: string;
  image_url?: string;
  placa_bus?: string;
  estado_verificacion: string;
  fecha_registro?: any;
  es_duplicado?: boolean;
  duplicado_de?: string | null;
}

interface DuplicateGroup {
  key: string;
  fecha: string;
  compania: string;
  muertes: number;
  heridos: number;
  tipo: string;
  count: number;
  incidents: Incident[];
}

export default function Admin() {
  const [incidents, setIncidents] = useState<Incident[]>([]);
  const [dupes, setDupes] = useState<DuplicateGroup[]>([]);
  const [loading, setLoading] = useState(true);
  const [dupesLoading, setDupesLoading] = useState(true);
  const [authenticated, setAuthenticated] = useState(false);
  const [password, setPassword] = useState("");
  const [authError, setAuthError] = useState(false);
  const [expandedIncId, setExpandedIncId] = useState<string | null>(null);
  const [operadoras, setOperadoras] = useState<Array<{ id: string; nombre: string }>>([]);

  // Huecos search window (days)
  const [diasBusqueda, setDiasBusqueda] = useState(7);
  const [showDupes, setShowDupes] = useState(true);
  const [markingDup, setMarkingDup] = useState<string | null>(null);
  const [extracting, setExtracting] = useState<string | null>(null);

  const navigate = useNavigate();

  // Load normalization data (operadoras nombre list) from the JSON file served statically
  useEffect(() => {
    fetch("/api/admin/normalizacion", { headers: { "x-admin-password": ADMIN_PASSWORD } })
      .then((r) => (r.ok ? r.json() : { operadoras: [] }))
      .then((data) => setOperadoras((data.operadoras || []).map((d: any) => ({ id: d.id, nombre: d.nombre }))))
      .catch(() => setOperadoras([]));
  }, []);

  const fetchIncidents = useCallback(async () => {
    try {
      const res = await fetch("/api/admin/incidentes", {
        headers: { "x-admin-password": ADMIN_PASSWORD },
      });
      if (!res.ok) throw new Error(`http ${res.status}`);
      const data = await res.json();
      setIncidents(Array.isArray(data) ? data : []);
    } catch (e: any) {
      toast(e?.message || "Error", "error");
    } finally {
      setLoading(false);
    }
  }, []);

  const fetchDupes = useCallback(async () => {
    setDupesLoading(true);
    try {
      const res = await fetch(`/api/admin/duplicados?dias=${diasBusqueda}`, {
        headers: { "x-admin-password": ADMIN_PASSWORD },
      });
      if (!res.ok) throw new Error(`http ${res.status}`);
      const data = await res.json();
      setDupes(data.duplicados || []);
    } catch (e: any) {
      console.error(e);
    } finally {
      setDupesLoading(false);
    }
  }, [diasBusqueda]);

  useEffect(() => {
    if (authenticated) {
      fetchIncidents();
      fetchDupes();
    }
  }, [authenticated, fetchIncidents, fetchDupes]);

  useEffect(() => {
    const ok = sessionStorage.getItem("admin_authed");
    if (ok === "1") setAuthenticated(true);
  }, []);

  const handleLogin = () => {
    if (password === ADMIN_PASSWORD) {
      setAuthenticated(true);
      sessionStorage.setItem("admin_authed", "1");
      setAuthError(false);
    } else {
      setAuthError(true);
      toast("Contraseña incorrecta", "error");
    }
  };

  const handleLogout = () => {
    setAuthenticated(false);
    sessionStorage.removeItem("admin_authed");
    setPassword("");
    toast("Sesión cerrada", "info");
  };

  const handleUpdate = async (id: string, updates: Partial<Incident>) => {
    try {
      const res = await fetch(`/api/admin/incidentes/${id}`, {
        method: "PUT",
        headers: { "Content-Type": "application/json", "x-admin-password": ADMIN_PASSWORD },
        body: JSON.stringify(updates),
      });
      if (!res.ok) throw new Error(`http ${res.status}`);
      toast("Cambios guardados", "success");
      fetchIncidents();
      // Refresh dups too (counts may have changed)
      fetchDupes();
    } catch (e: any) {
      toast("Error: " + (e?.message || "desconocido"), "error");
    }
  };

  const handleMarkDup = async (id: string) => {
    if (!expandedIncId) {
      toast("Primero expande un incidente y selecciona el padre del duplicado", "warning");
      return;
    }
    const parentInc = incidents.find((i) => i.id === expandedIncId);
    setMarkingDup(id);
    try {
      const res = await fetch(`/api/admin/incidentes/${id}/mark-dup`, {
        method: "POST",
        headers: { "Content-Type": "application/json", "x-admin-password": ADMIN_PASSWORD },
        body: JSON.stringify({ parent_id: expandedIncId, tipo: parentInc?.tipo || "" }),
      });
      if (!res.ok) throw new Error(`http ${res.status}`);
      toast("Marcado como duplicado", "success");
      fetchIncidents();
      fetchDupes();
    } catch {
      toast("Error al marcar duplicado", "error");
    } finally {
      setMarkingDup(null);
    }
  };

  const handleVerify = (id: string) => handleUpdate(id, { estado_verificacion: "verificado", es_duplicado: false });

  const handleReject = async (id: string) => {
    if (!window.confirm("Eliminar este incidente? Esta accion es irreversible.")) return;
    try {
      const res = await fetch(`/api/admin/incidentes/${id}`, {
        method: "DELETE",
        headers: { "x-admin-password": ADMIN_PASSWORD },
      });
      if (!res.ok) throw new Error(`http ${res.status}`);
      toast("Eliminado", "info");
      fetchIncidents();
      fetchDupes();
    } catch {
      toast("Error al eliminar", "error");
    }
  };

  // Extract image from news URL
  const handleExtractImage = async (id: string, url: string) => {
    if (!url || extracting === id) return;
    setExtracting(id);
    try {
      const res = await fetch("/api/admin/extract-image", {
        method: "POST",
        headers: { "Content-Type": "application/json", "x-admin-password": ADMIN_PASSWORD },
        body: JSON.stringify({ url }),
      });
      if (!res.ok) throw new Error(`http ${res.status}`);
      const data = await res.json();
      if (data.image_url) handleUpdate(id, { image_url: data.image_url });
      toast(data.image_url ? "Imagen extraída" : "Sin imagen encontrada", data.image_url ? "success" : "warning");
    } catch {
      toast("Error al extraer imagen", "error");
    } finally {
      setExtracting(null);
    }
  };

  // ── Login gate ───────────────────────────────────────────────────────────
  if (!authenticated) {
    return (
      <div className="min-h-screen bg-black text-white font-sans p-8 flex items-center justify-center">
        <motion.div initial={{ opacity: 0, y: 24 }} animate={{ opacity: 1, y: 0 }} className="w-full max-w-sm">
          <div className="bg-zinc-900 border border-zinc-800 rounded-2xl p-8 space-y-6">
            <div className="text-center space-y-3">
              <div className="w-14 h-14 mx-auto bg-red-600/10 border border-red-500/20 rounded-2xl flex items-center justify-center">
                <ShieldCheck size={28} className="text-red-500" />
              </div>
              <h1 className="text-xl font-black uppercase italic">Panel de Moderacion</h1>
              <p className="text-zinc-500 text-xs uppercase font-bold tracking-wider">
                Ingresa contraseña de administrador
              </p>
            </div>
            <div className="space-y-3">
              <input
                type="password"
                placeholder="Contraseña"
                value={password}
                onChange={(e) => { setPassword(e.target.value); setAuthError(false); }}
                onKeyDown={(e) => e.key === "Enter" && handleLogin()}
                className={`w-full bg-black border rounded-xl p-3 text-white text-center font-mono tracking-[0.4em] text-lg outline-none focus:ring-2 focus:ring-red-500 transition-all ${authError ? "border-red-500/60" : "border-zinc-800"}`}
              />
              {authError && <p className="text-red-400 text-xs text-center font-bold uppercase">Contraseña incorrecta</p>}
              <button onClick={handleLogin} className="w-full bg-red-600 hover:bg-red-700 text-white font-black uppercase py-3 rounded-xl transition-all active:scale-[0.98]">
                Acceder
              </button>
              <Link to="/" className="block text-center text-[10px] text-zinc-600 hover:text-zinc-400 uppercase tracking-wider no-underline">
                ← Volver al inicio
              </Link>
            </div>
          </div>
        </motion.div>
      </div>
    );
  }

  const pendingCount = incidents.filter((i) => i.estado_verificacion !== "verificado" && i.estado_verificacion !== "duplicado").length;
  const dupCount        = incidents.filter((i) => i.estado_verificacion === "duplicado").length;
  const verifiedCount   = incidents.filter((i) => i.estado_verificacion === "verificado").length;

  return (
    <div className="min-h-screen bg-black text-white font-sans p-6 md:p-10">
      <div className="max-w-6xl mx-auto space-y-8">
        {/* Header */}
        <div className="flex items-center gap-4 border-b border-zinc-800 pb-6">
          <Link to="/" className="p-2.5 hover:bg-zinc-800 rounded-full transition-colors no-underline">
            <ArrowLeft size={22} className="text-zinc-500" />
          </Link>
          <Settings size={22} className="text-zinc-600" />
          <h1 className="text-2xl font-black uppercase italic tracking-tight">Panel de Moderación</h1>
          <button onClick={handleLogout} className="ml-auto text-[10px] text-red-500/70 hover:text-red-400 uppercase font-black tracking-wider">
            Cerrar Sesión
          </button>
        </div>

        {/* Stats bar */}
        <div className="grid grid-cols-4 gap-3">
          {[
            [verifiedCount, "✓ Verificados", "text-green-400", "bg-green-500/10 border-green-500/20"],
            [pendingCount,  "⏳ Pendientes", "text-orange-400", "bg-orange-500/10 border-orange-500/20"],
            [dupes.length,  `🔁 Huecos (${diasBusqueda}d)`, "text-yellow-400", "bg-yellow-500/10 border-yellow-500/20"],
            [incidents.length, "📋 Total", "text-zinc-300", "bg-zinc-500/10 border-zinc-500/20"],
          ].map(([num, label, color, style]) => (
            <div key={label as string} className={`rounded-xl border p-4 text-center ${style}`}>
              <div className={`text-2xl font-black font-mono tracking-tighter ${color}`}>{String(num)}</div>
              <div className="text-[9px] text-zinc-600 uppercase font-black tracking-widest mt-0.5">{label as string}</div>
            </div>
          ))}
        </div>

        {/* ── DUPES SECTION ─────────────────── */}
        <motion.section initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} className="space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="text-zinc-500 font-black uppercase tracking-[0.15em] text-[10px] flex items-center gap-2">
              <AlertCircle size={14} className="text-yellow-500" />
              Huecos Detectados
            </h2>
            <div className="flex items-center gap-2">
              <button
                onClick={() => setShowDupes(!showDupes)}
                className="text-[10px] text-zinc-500 hover:text-zinc-300 uppercase font-black"
              >
                {showDupes ? "Ocultar" : "Mostrar"}
              </button>
              <select
                value={diasBusqueda}
                onChange={(e) => { setDiasBusqueda(parseInt(e.target.value)); setShowDupes(true); setDupesLoading(true); }}
                className="bg-zinc-900 border border-zinc-800 rounded-lg p-1.5 text-xs text-zinc-400"
              >
                <option value={3}>3 días</option>
                <option value={7}>7 días</option>
                <option value={30}>30 días</option>
                <option value={90}>90 días</option>
              </select>
              <button onClick={fetchDupes} className="p-1.5 bg-zinc-800 hover:bg-zinc-700 rounded-lg text-zinc-400 hover:text-white text-[9px] uppercase">
                ↺
              </button>
            </div>
          </div>

          {showDupes && (
            <AnimatePresence>
              {dupesLoading ? (
                <div className="text-center py-8 text-zinc-600 text-xs uppercase font-mono">Analizando...</div>
              ) : dupes.length === 0 ? (
                <div className="bg-zinc-900/40 border border-zinc-800/60 rounded-2xl p-8 text-center text-zinc-600 text-xs uppercase font-mono">
                  Sin huecos detectados en los últimos {diasBusqueda} días
                </div>
              ) : (
                <div className="space-y-3">
                  {dupes.map((grupo, gi) => (
                    <motion.div
                      key={grupo.key}
                      initial={{ opacity: 0, y: 8 }}
                      animate={{ opacity: 1, y: 0 }}
                      transition={{ delay: gi * 0.05 }}
                      className="bg-yellow-500/5 border border-yellow-500/15 rounded-2xl p-5 backdrop-blur-sm"
                    >
                      <div className="flex items-start justify-between mb-3">
                        <div>
                          <div className="text-sm font-black uppercase text-yellow-400">{grupo.compania}</div>
                          <div className="text-[10px] text-zinc-500 font-mono mt-0.5">{grupo.fecha} · {grupo.tipo}</div>
                        </div>
                        <div className="flex items-center gap-2">
                          <span className="bg-yellow-500/15 text-yellow-400 border border-yellow-500/20 px-2 py-1 rounded-lg text-[10px] font-black">{grupo.count} noticias iguales</span>
                          <span className="text-[10px] text-zinc-600 font-bold">⏱ Ult {diasBusqueda}d</span>
                        </div>
                      </div>
                      <div className="grid grid-cols-2 gap-2">
                        {grupo.incidents.map((inc) => (
                          <div key={inc.id} className="text-xs bg-zinc-900/60 border border-zinc-800/60 rounded-xl p-3 space-y-1">
                            <div className="text-zinc-400 font-mono truncate" title={inc.fuente_url}>
                              <LinkIcon size={10} className="inline mr-1" />
                              {inc.fuente_url.substring(0, 50)}...
                            </div>
                            <div className="flex items-center justify-between">
                              <span className="text-[10px] text-zinc-600">{inc.estado}</span>
                              <button
                                onClick={() => { setExpandedIncId(inc.id); navigate("/", { state: { highlightId: inc.id } }); }}
                                className="text-[10px] text-yellow-400 hover:text-yellow-300 uppercase font-black"
                              >
                                Ver en dashboard →
                              </button>
                            </div>
                          </div>
                        ))}
                      </div>
                    </motion.div>
                  ))}
                </div>
              )}
            </AnimatePresence>
          )}
        </motion.section>

        {/* ── INCIDENTS LIST ────────────────── */}
        {loading ? (
          <div className="space-y-4">
            {[...Array(8)].map((_, i) => (
              <div key={i} className="bg-zinc-900/30 border border-zinc-800 rounded-2xl p-6 animate-pulse space-y-4">
                <div className="flex gap-2"><div className="h-4 w-28 bg-zinc-800 rounded" /><div className="h-4 w-24 bg-zinc-800 rounded" /></div>
                <div className="h-6 w-3/4 bg-zinc-800 rounded" />
                <div className="h-8 bg-zinc-800 rounded" />
                <div className="flex justify-end"><div className="h-8 w-28 bg-zinc-800 rounded-lg" /></div>
              </div>
            ))}
          </div>
        ) : (
          <div className="space-y-4">
            {incidents.map((inc) => (
              <motion.div
                key={inc.id}
                layout
                initial={{ opacity: 0, y: 10 }}
                animate={{ opacity: 1, y: 0 }}
                className={`rounded-2xl border backdrop-blur-sm transition-all ${
                  inc.estado_verificacion === "verificado"
                    ? "bg-zinc-950/50 border-green-500/15"
                    : inc.estado_verificacion === "duplicado"
                    ? "bg-yellow-500/5 border-yellow-500/15"
                    : "bg-zinc-950/30 border-red-500/15"
                } ${expandedIncId === inc.id ? "ring-1 ring-red-500/30" : ""}`}
              >
                {/* Card Header */}
                <div className="p-5 flex flex-col md:flex-row gap-4 md:items-start md:justify-between">
                  <div className="flex-1 space-y-3">
                    {/* Tags */}
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-[10px] font-bold font-mono px-2.5 py-0.5 bg-black/60 border border-zinc-800 rounded-lg">
                        {inc.fecha_incidente}
                      </span>
                      <span className={`text-[9px] font-black uppercase px-2 py-0.5 rounded-lg ${
                        inc.estado_verificacion === "verificado"
                          ? "bg-green-500/15 text-green-400 border border-green-500/20"
                          : inc.estado_verificacion === "duplicado"
                          ? "bg-yellow-500/15 text-yellow-400 border border-yellow-500/20"
                          : "bg-red-500/15 text-red-400 border border-red-500/20"
                      }`}>
                        {inc.estado_verificacion === "verificado" ? "✓ Verificado" : inc.estado_verificacion === "duplicado" ? "⬥ Duplicado" : "⏳ Pendiente"}
                      </span>
                      <span className="text-[10px] font-black uppercase px-2 py-0.5 bg-zinc-800 rounded-lg text-zinc-400">{inc.tipo}</span>
                      {inc.es_duplicado && inc.duplicado_de && (
                        <span
                          className="text-[9px] font-black uppercase px-2 py-0.5 rounded-lg bg-yellow-500/10 text-yellow-400 border border-yellow-500/20 cursor-help hover:border-yellow-400/40 truncate max-w-[200px]"
                          title={`Padre: ${inc.duplicado_de}`}
                        >
                          Duplicado de: {inc.duplicado_de.substring(0, 8)}
                        </span>
                      )}
                      <button
                        onClick={() => setExpandedIncId(expandedIncId === inc.id ? null : inc.id)}
                        className="ml-auto text-[10px] text-zinc-500 hover:text-white uppercase font-bold p-1"
                      >
                        {expandedIncId === inc.id ? "▲" : "▼"}
                      </button>
                    </div>

                    {/* Company */}
                    <h3 className="text-xl font-black text-white uppercase italic tracking-tight flex items-center gap-2">
                      <Star size={14} className="text-yellow-500" /> {inc.compania_nombre}
                    </h3>

                    {/* Stats row */}
                    <div className="flex gap-6 text-xs text-zinc-400 font-bold uppercase">
                      <span className="flex items-center gap-1.5">
                        <span className="w-1.5 h-1.5 bg-red-500 rounded-full" /> {inc.num_fallecidos} fallecidos
                      </span>
                      <span className="flex items-center gap-1.5">
                        <span className="w-1.5 h-1.5 bg-orange-500 rounded-full" /> {inc.num_heridos} heridos
                      </span>
                      {inc.placa_bus && <span className="text-zinc-500">Placa: {inc.placa_bus}</span>}
                    </div>
                  </div>

                  {/* Image + Actions */}
                  <div className="flex flex-col items-end gap-2 shrink-0 self-end">
                    {inc.image_url && (
                      <div className="w-20 h-20 rounded-xl overflow-hidden bg-black shrink-0">
                        <img src={inc.image_url} alt="ev" className="w-full h-full object-cover" referrerPolicy="no-referrer" />
                      </div>
                    )}
                    {/* Actions row */}
                    <div className="flex gap-1.5 flex-wrap justify-end">
                      {inc.estado_verificacion !== "verificado" && (
                        <button onClick={() => handleVerify(inc.id)} className="p-2 bg-green-500/15 text-green-400 rounded-xl hover:bg-green-500/25" title="Verificar">
                          <Check size={14} />
                        </button>
                      )}
                      <button
                        onClick={() => handleUpdate(inc.id, { estado_verificacion: inc.estado_verificacion === "verificado" ? "no_verificado" : "verificado" })}
                        className={inc.estado_verificacion === "verificado" ? "p-2 bg-orange-500/15 text-orange-400 rounded-xl hover:bg-orange-500/25" : "p-2 bg-orange-500/15 text-orange-400 rounded-xl hover:bg-orange-500/25"}
                        title={inc.estado_verificacion === "verificado" ? "Desverificar" : "Verificar"}
                      >
                        <Check size={14} />
                      </button>
                      <button onClick={() => handleReject(inc.id)} className="p-2 bg-red-500/15 text-red-400 rounded-xl hover:bg-red-500/25" title="Eliminar">
                        <Trash2 size={14} />
                      </button>
                      <button
                        onClick={() => setExpandedIncId(expandedIncId === inc.id ? null : inc.id)}
                        className="p-2 bg-zinc-800 text-zinc-400 rounded-xl hover:bg-zinc-700 hover:text-white"
                        title="Más opciones"
                      >
                        <MoreVertical size={14} />
                      </button>
                    </div>
                  </div>
                </div>

                {/* ── Expanded: full edit form ─────────────────── */}
                <AnimatePresence>
                  {expandedIncId === inc.id && (
                    <motion.div
                      initial={{ height: 0, opacity: 0 }}
                      animate={{ height: "auto", opacity: 1 }}
                      exit={{ height: 0, opacity: 0 }}
                      transition={{ duration: 0.25, ease: "easeInOut" }}
                      className="overflow-hidden"
                    >
                      <div className="border-t border-zinc-800/60 p-5 space-y-4">
                        <p className="text-[9px] text-zinc-600 uppercase font-black tracking-widest">Forzar atributos</p>

                        {/* Operadora dropdown */}
                        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                          <div className="space-y-1">
                            <label className="text-[9px] font-black text-zinc-600 uppercase tracking-wider">Operadora</label>
                            <div className="relative">
                              <select
                                defaultValue={inc.compania_nombre}
                                className="w-full bg-black border border-zinc-800 rounded-lg p-2 text-sm font-black text-white focus:border-red-500 outline-none transition-colors appearance-none"
                                onChange={(e) => handleUpdate(inc.id, { compania_nombre: e.target.value })}
                              >
                                <option value="">— Mantener —</option>
                                {operadoras.map((op) => (
                                  <option key={op.id} value={op.nombre}>{op.nombre}</option>
                                ))}
                              </select>
                              <ChevronDown size={14} className="absolute right-2.5 top-1/2 -translate-y-1/2 text-zinc-600 pointer-events-none" />
                            </div>
                          </div>

                          {/* Tipo dropdown */}
                          <div className="space-y-1">
                            <label className="text-[9px] font-black text-zinc-600 uppercase tracking-wider">Tipo de incidente</label>
                            <select
                              defaultValue={inc.tipo}
                              className="w-full bg-black border border-zinc-800 rounded-lg p-2 text-sm font-black text-white focus:border-red-500 outline-none transition-colors"
                              onChange={(e) => handleUpdate(inc.id, { tipo: e.target.value })}
                            >
                              <option value="muerte_siniestro">Siniestro fatal</option>
                              <option value="pasarse_rojo">Semáforo en rojo</option>
                              <option value="pasarse_pare">No respetó el PARE</option>
                              <option value="subirse_vereda">Se subió a la vereda</option>
                              <option value="dejar_fuera_parada">Dejó pasajeros fuera de parada</option>
                              <option value="dejar_carril_central">Dejó pasajeros en carril central</option>
                              <option value="exceso_velocidad">Exceso de velocidad</option>
                              <option value="agresion">Agresión a pasajeros</option>
                              <option value="otra">Otra infracción</option>
                            </select>
                          </div>
                        </div>

                        {/* Fallecidos / Heridos / Placa */}
                        <div className="grid grid-cols-3 gap-4">
                          <div className="space-y-1">
                            <label className="text-[9px] font-black text-zinc-600 uppercase">Fallecidos</label>
                            <input
                              type="number"
                              min="0"
                              defaultValue={inc.num_fallecidos}
                              className="w-full bg-black border border-zinc-800 rounded-lg p-2 text-sm font-black text-white focus:border-red-500 outline-none"
                              onBlur={(e) => { const v = parseInt(e.target.value) || 0; if (v !== inc.num_fallecidos) handleUpdate(inc.id, { num_fallecidos: v }); }}
                            />
                          </div>
                          <div className="space-y-1">
                            <label className="text-[9px] font-black text-zinc-600 uppercase">Heridos</label>
                            <input
                              type="number"
                              min="0"
                              defaultValue={inc.num_heridos}
                              className="w-full bg-black border border-zinc-800 rounded-lg p-2 text-sm font-black text-white focus:border-red-500 outline-none"
                              onBlur={(e) => { const v = parseInt(e.target.value) || 0; if (v !== inc.num_heridos) handleUpdate(inc.id, { num_heridos: v }); }}
                            />
                          </div>
                          <div className="space-y-1">
                            <label className="text-[9px] font-black text-zinc-600 uppercase">Placa</label>
                            <input
                              type="text"
                              placeholder="PCC-1234"
                              defaultValue={inc.placa_bus || ""}
                              className="w-full bg-black border border-zinc-800 rounded-lg p-2 text-sm font-black uppercase text-white focus:border-red-500 outline-none"
                              onBlur={(e) => { if (e.target.value !== (inc.placa_bus || "")) handleUpdate(inc.id, { placa_bus: e.target.value.toUpperCase() }); }}
                            />
                          </div>
                        </div>

                        {/* Fuente / Image */}
                        <div className="space-y-3">
                          <div>
                            <label className="text-[9px] font-black text-zinc-600 uppercase flex items-center gap-1.5 mb-1">
                              <LinkIcon size={10} /> Fuente URL
                            </label>
                            <div className="flex gap-2">
                              <input
                                type="url"
                                defaultValue={inc.fuente_url}
                                className="flex-1 bg-black border border-zinc-800 rounded-lg p-2 text-xs font-mono text-blue-400 focus:border-red-500 outline-none"
                                onBlur={(e) => { if (e.target.value !== inc.fuente_url) handleUpdate(inc.id, { fuente_url: e.target.value }); }}
                              />
                              <button
                                onClick={() => handleExtractImage(inc.id, inc.fuente_url)}
                                disabled={extracting === inc.id}
                                className="shrink-0 px-3 py-2 bg-zinc-800 hover:bg-zinc-700 rounded-lg text-[10px] font-black uppercase flex items-center gap-1.5 transition-colors disabled:opacity-50"
                              >
                                {extracting === inc.id ? <Loader2 size={12} className="animate-spin" /> : <ImageIcon size={12} />}
                                Extraer foto
                              </button>
                            </div>
                          </div>
                          {inc.image_url && (
                            <div className="flex items-center gap-3 p-3 bg-black/50 rounded-xl border border-zinc-800">
                              <ImageIcon size={14} className="text-zinc-600 shrink-0" />
                              <input
                                type="url"
                                defaultValue={inc.image_url}
                                className="flex-1 bg-transparent border-none outline-none text-[10px] font-mono text-zinc-400"
                                onBlur={(e) => { if (e.target.value !== inc.image_url) handleUpdate(inc.id, { image_url: e.target.value }); }}
                              />
                            </div>
                          )}
                        </div>

                        {/* Duplicate actions */}
                        <div className="flex gap-2 pt-2 border-t border-zinc-800/60">
                          <button
                            onClick={() => { handleMarkDup(inc.id); }}
                            disabled={markingDup === inc.id || inc.estado_verificacion === "duplicado"}
                            className="flex items-center gap-2 px-4 py-2 bg-yellow-500/10 hover:bg-yellow-500/20 text-yellow-400 rounded-xl border border-yellow-500/20 text-[11px] font-black uppercase transition-all disabled:opacity-40"
                          >
                            {markingDup === inc.id ? <Loader2 size={13} className="animate-spin" /> : <Star size={13} />}
                            Marcar duplicado
                          </button>
                          {inc.estado_verificacion === "duplicado" && (
                            <button
                              onClick={() => handleUpdate(inc.id, { es_duplicado: false, estado_verificacion: "no_verificado", duplicado_de: null })}
                              className="px-4 py-2 bg-blue-500/10 hover:bg-blue-500/20 text-blue-400 rounded-xl border border-blue-500/20 text-[11px] font-black uppercase transition-all"
                            >
                              Desmarcar
                            </button>
                          )}
                        </div>
                      </div>
                    </motion.div>
                  )}
                </AnimatePresence>
              </motion.div>
            ))}
            {incidents.length === 0 && <p className="text-center text-zinc-600 py-14 font-mono uppercase text-sm">No hay incidentes.</p>}
          </div>
        )}
      </div>
    </div>
  );
}