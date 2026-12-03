/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState, useEffect, useCallback } from "react";
import { motion, AnimatePresence } from "motion/react";
import ToastContainer from "./components/Toast";
import {
  Ghost,
  Skull,
  ShieldAlert,
  Plus,
  X,
  List,
  TrendingUp,
  Info,
  ArrowUpRight,
} from "lucide-react";
import { Link } from "react-router-dom";
import Odometer from "./components/Odometer";
import RankingTable from "./components/RankingTable";
import IncidentList from "./components/IncidentList";
import Charts from "./components/Charts";
import { SkeletonCard, SkeletonIncident, SkeletonChart, SkeletonRow } from "./components/Skeleton";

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

interface Incident {
  id: string;
  fecha_incidente: string;
  compania_nombre: string;
  num_fallecidos: number;
  num_heridos: number;
  tipo: string;
  fuente_url: string;
  image_url?: string;
}

const API_BASE = typeof window !== "undefined" ? "" : "http://localhost:7001";
const POLL_INTERVAL = 15000;

export default function App() {
  const [stats, setStats] = useState<Stats>({
    total_muertes: 0,
    total_heridos: 0,
    total_incidentes: 0,
  });
  const [ranking, setRanking] = useState<Company[]>([]);
  const [recentIncidents, setRecentIncidents] = useState<Incident[]>([]);
  const [showReportForm, setShowReportForm] = useState(false);
  const [loading, setLoading] = useState(true);
  const [isScraping, setIsScraping] = useState(false);

  // Form state
  const [formData, setFormData] = useState({
    fecha_incidente: "",
    compania_nombre: "",
    num_fallecidos: 0,
    num_heridos: 0,
    tipo: "muerte_siniestro",
    fuente_url: "",
    image_url: "",
    placa_bus: "",
  });

  const [formErrors, setFormErrors] = useState<Record<string, string>>({});

  const fetchData = useCallback(async () => {
    try {
      const [statsRes, rankingRes, incidentsRes] = await Promise.all([
        fetch(`${API_BASE}/api/stats`),
        fetch(`${API_BASE}/api/ranking/companias`),
        fetch(`${API_BASE}/api/incidentes`),
      ]);

      if (!statsRes.ok || !rankingRes.ok || !incidentsRes.ok) {
        throw new Error(`API error: ${statsRes.status} ${rankingRes.status} ${incidentsRes.status}`);
      }

      const [statsData, rankingData, incidentsData] = await Promise.all([
        statsRes.json(),
        rankingRes.json(),
        incidentsRes.json(),
      ]);

      if (statsData && typeof statsData === "object") {
        setStats({
          total_muertes: statsData.total_muertes ?? 0,
          total_heridos: statsData.total_heridos ?? 0,
          total_incidentes: statsData.total_incidentes ?? 0,
        });
      }

      setRanking(Array.isArray(rankingData) ? rankingData : []);
      setRecentIncidents(Array.isArray(incidentsData) ? incidentsData : []);
      setLoading(false);
    } catch (error) {
      console.error("Error fetching data:", error);
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchData();
    const interval = setInterval(fetchData, POLL_INTERVAL);
    return () => clearInterval(interval);
  }, [fetchData]);

  const validateForm = () => {
    const errors: Record<string, string> = {};
    if (!formData.fecha_incidente) errors.fecha_incidente = "La fecha es obligatoria";
    if (!formData.fuente_url) errors.fuente_url = "La fuente es obligatoria";
    if (!/^https?:\/\/.+/.test(formData.fuente_url)) {
      errors.fuente_url = "Debe ser una URL válida";
    }
    if (formData.num_fallecidos < 0) errors.num_fallecidos = "No puede ser negativo";
    if (formData.num_heridos < 0) errors.num_heridos = "No puede ser negativo";
    if (formData.image_url && !/^https?:\/\/.+/.test(formData.image_url)) {
      errors.image_url = "Debe ser una URL válida";
    }
    setFormErrors(errors);
    return Object.keys(errors).length === 0;
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!validateForm()) return;

    try {
      const res = await fetch(`${API_BASE}/api/incidentes`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(formData),
      });

      if (!res.ok) {
        const body = await res.json().catch(() => ({}));
        throw new Error(body.error || `HTTP ${res.status}`);
      }

      setShowReportForm(false);
      fetchData();
      setFormData({
        fecha_incidente: "",
        compania_nombre: "",
        num_fallecidos: 0,
        num_heridos: 0,
        tipo: "muerte_siniestro",
        fuente_url: "",
        image_url: "",
        placa_bus: "",
      });
      setFormErrors({});
    } catch (error) {
      console.error("Error submitting incident:", error);
    }
  };

  const handleScrape = async () => {
    setIsScraping(true);
    try {
      const res = await fetch(`${API_BASE}/api/scrape`, {
        method: "POST",
      });

      if (!res.ok) throw new Error(`HTTP ${res.status}`);

      const data = await res.json();
      fetchData();
    } catch (err) {
      console.error("Error scraping:", err);
    } finally {
      setIsScraping(false);
    }
  };

  return (
    <div className="min-h-screen bg-black text-white font-sans selection:bg-red-500 selection:text-white noise-overlay">
      {/* Header */}
      <header className="sticky top-0 z-40 border-b border-zinc-800/80 bg-black/85 backdrop-blur-xl">
        <div className="max-w-6xl mx-auto px-6 py-4 flex flex-wrap items-center justify-between gap-4">
          <Link to="/" className="flex items-center gap-3 no-underline">
            <motion.div
              whileHover={{ rotate: [0, -5, 5, 0] }}
              transition={{ duration: 0.4 }}
              className="w-9 h-9 bg-red-600 flex items-center justify-center rounded-lg shadow-lg shadow-red-600/30"
            >
              <Skull size={18} className="text-white" />
            </motion.div>
            <div>
              <h1 className="text-base font-black tracking-tighter uppercase italic leading-none">
                El Contador de Vidas Perdidas
              </h1>
              <p className="text-[9px] text-zinc-500 font-black uppercase tracking-[0.2em]">
                Contraloría Ciudadana • Quito
              </p>
            </div>
          </Link>

          <div className="flex items-center gap-3">
            <motion.button
              whileHover={{ scale: 1.05 }}
              whileTap={{ scale: 0.95 }}
              onClick={handleScrape}
              disabled={isScraping}
              className="bg-zinc-800/80 hover:bg-zinc-700 disabled:opacity-50 text-white px-4 py-2 rounded-full font-black text-[10px] uppercase flex items-center gap-2 transition-all border border-zinc-700/60"
            >
              <ArrowUpRight size={13} className={isScraping ? "animate-pulse" : ""} />
              {isScraping ? "Scrapeando…" : "Ejecutar Scraper"}
            </motion.button>
            <motion.button
              whileHover={{ scale: 1.03 }}
              whileTap={{ scale: 0.97 }}
              onClick={() => setShowReportForm(true)}
              className="bg-white hover:bg-zinc-100 text-black px-5 py-2 rounded-full font-black text-[10px] uppercase flex items-center gap-2 transition-all shadow-lg shadow-white/10"
            >
              <Plus size={15} strokeWidth={3} />
              Reportar Incidente
            </motion.button>
          </div>
        </div>
      </header>

      <main className="max-w-6xl mx-auto px-6 py-10 md:py-16 space-y-20">
        {/* Hero Section */}
        <section className="text-center space-y-10">
          <motion.div
            initial={{ opacity: 0, y: 24 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.5 }}
            className="space-y-5"
          >
            <motion.span
              initial={{ scale: 0.9 }}
              animate={{ scale: 1 }}
              className="inline-flex items-center gap-2 bg-red-600/10 text-red-400 px-5 py-2 rounded-full text-[10px] font-black uppercase tracking-[0.2em] border border-red-500/20 shadow-lg shadow-red-600/10"
            >
              <Ghost size={12} />
              Víctimas del Transporte Público en Quito
            </motion.span>

            <h2 className="text-3xl md:text-6xl font-black italic uppercase leading-[1.1] tracking-tight">
              Cada imprudencia suma. <br />
              <span className="text-zinc-600">Cada muerte también.</span>
            </h2>

            <p className="text-zinc-500 text-sm font-mono max-w-lg mx-auto leading-relaxed">
              Registro ciudadano de siniestros y víctimas del transporte público en la ciudad de Quito.
              Los datos provienen de fuentes verificadas y reportes ciudadanos.
            </p>
          </motion.div>

          {loading ? (
            <div className="grid grid-cols-1 md:grid-cols-3 gap-8 py-10">
              <SkeletonCard />
              <SkeletonCard />
              <SkeletonCard />
            </div>
          ) : (
            <motion.div
              initial={{ opacity: 0, y: 12 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ delay: 0.2 }}
              className="grid grid-cols-1 md:grid-cols-3 gap-6 md:gap-8 py-8 border-y border-zinc-900"
            >
              <Odometer value={stats.total_muertes} label="Vidas Perdidas" />
              <Odometer value={stats.total_heridos} label="Personas Heridas" />
              <Odometer value={stats.total_incidentes} label="Siniestros Registrados" />
            </motion.div>
          )}
        </section>

        {/* Dashboard Grid */}
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-12">
          {/* Left / Middle */}
          <div className="lg:col-span-2 space-y-10">
            {loading ? (
              <div className="space-y-5">
                <SkeletonIncident />
                <SkeletonIncident />
                <SkeletonIncident />
              </div>
            ) : (
              <IncidentList incidents={recentIncidents} />
            )}
          </div>

          {/* Right Sidebar */}
          <div className="space-y-10">
            {loading ? (
              <div className="space-y-2">
                <SkeletonRow />
                <SkeletonRow />
                <SkeletonRow />
                <SkeletonRow />
                <SkeletonRow />
              </div>
            ) : (
              <RankingTable companies={ranking} />
            )}

            <div className="bg-gradient-to-br from-zinc-900/80 to-zinc-950/80 p-6 rounded-2xl border border-zinc-800/60 space-y-4 backdrop-blur-sm">
              <h4 className="font-black uppercase text-[10px] text-zinc-500 tracking-[0.2em] flex items-center gap-2.5">
                <Info size={14} className="text-zinc-600" /> Metodología
              </h4>
              <p className="text-sm text-zinc-400 leading-relaxed">
                Este contador se alimenta de noticias verificadas, reportes de la AMT y denuncias
                ciudadanas con evidencia. Los datos son anonimizados parcialmente para los
                conductores y atribuidos directamente a las operadoras responsables.
              </p>
              <div className="pt-4 border-t border-zinc-800/60 flex items-center justify-between">
                <span className="text-[9px] text-zinc-600 uppercase font-black tracking-widest">
                  Última Actualización:
                </span>
                <span className="text-[9px] text-red-500 uppercase font-black tracking-widest animate-pulse">
                  En Vivo
                </span>
              </div>
            </div>
          </div>
        </div>

        {/* Charts */}
        {!loading && ranking.length > 0 && <Charts ranking={ranking} stats={stats} />}
      </main>

      {/* Footer */}
      <footer className="border-t border-zinc-900 py-10 mt-20">
        <div className="max-w-6xl mx-auto px-6 text-center space-y-5">
          <p className="text-zinc-600 text-xs font-black uppercase tracking-[0.15em]">
            © 2026 El Contador de Vidas Perdidas • Justicia Vial para Quito
          </p>
          <div className="flex flex-wrap justify-center gap-5">
            {["Twitter", "TikTok", "WhatsApp", "Metodología"].map((link) => (
              <a
                key={link}
                href="#"
                className="text-[10px] text-zinc-600 hover:text-zinc-300 uppercase font-black tracking-widest transition-colors no-underline"
              >
                {link}
              </a>
            ))}
            <Link
              to="/admin"
              className="text-[10px] text-red-500/80 hover:text-red-400 uppercase font-black tracking-widest transition-colors"
            >
              [Panel Admin]
            </Link>
          </div>
        </div>
      </footer>

      {/* Report Modal */}
      <AnimatePresence>
        {showReportForm && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="fixed inset-0 z-50 flex items-center justify-center p-5 bg-black/90 backdrop-blur-md"
            onClick={() => setShowReportForm(false)}
          >
            <motion.div
              initial={{ scale: 0.93, y: 20 }}
              animate={{ scale: 1, y: 0 }}
              exit={{ scale: 0.93, y: 20 }}
              transition={{ type: "spring", stiffness: 260, damping: 22 }}
              onClick={(e) => e.stopPropagation()}
              className="bg-zinc-900 border border-zinc-800 w-full max-w-xl rounded-2xl overflow-hidden shadow-2xl max-h-[90vh] overflow-y-auto"
            >
              <div className="p-6 border-b border-zinc-800/80 flex items-center justify-between bg-zinc-800/30">
                <h3 className="font-black italic uppercase text-lg tracking-tight">
                  Denunciar Incidente
                </h3>
                <button
                  onClick={() => setShowReportForm(false)}
                  className="p-2 hover:bg-zinc-800 rounded-full transition-colors text-zinc-500 hover:text-white"
                >
                  <X size={18} />
                </button>
              </div>

              <form onSubmit={handleSubmit} className="p-6 space-y-5">
                <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
                  <div className="space-y-1.5">
                    <label className="text-[10px] font-black uppercase text-zinc-500 tracking-wider">
                      Fecha del Incidente *
                    </label>
                    <input
                      type="date"
                      required
                      value={formData.fecha_incidente}
                      onChange={(e) =>
                        setFormData({ ...formData, fecha_incidente: e.target.value })
                      }
                      className={`w-full bg-zinc-800 border rounded-lg p-2.5 text-sm text-white focus:ring-2 focus:ring-red-500 outline-none transition-all ${
                        formErrors.fecha_incidente
                          ? "border-red-500/60"
                          : "border-zinc-700"
                      }`}
                    />
                    {formErrors.fecha_incidente && (
                      <p className="text-red-400 text-[10px]">{formErrors.fecha_incidente}</p>
                    )}
                  </div>
                  <div className="space-y-1.5">
                    <label className="text-[10px] font-black uppercase text-zinc-500 tracking-wider">
                      Operadora
                    </label>
                    <input
                      type="text"
                      placeholder="Catar, Metrobús, etc."
                      value={formData.compania_nombre}
                      onChange={(e) =>
                        setFormData({ ...formData, compania_nombre: e.target.value })
                      }
                      className="w-full bg-zinc-800 border border-zinc-700 rounded-lg p-2.5 text-sm text-white focus:ring-2 focus:ring-red-500 outline-none transition-all"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
                  <div className="space-y-1.5">
                    <label className="text-[10px] font-black uppercase text-zinc-500 tracking-wider">
                      Fallecidos
                    </label>
                    <input
                      type="number"
                      min="0"
                      value={formData.num_fallecidos}
                      onChange={(e) =>
                        setFormData({
                          ...formData,
                          num_fallecidos: parseInt(e.target.value) || 0,
                        })
                      }
                      className={`w-full bg-zinc-800 border rounded-lg p-2.5 text-sm text-white focus:ring-2 focus:ring-red-500 outline-none transition-all ${
                        formErrors.num_fallecidos
                          ? "border-red-500/60"
                          : "border-zinc-700"
                      }`}
                    />
                  </div>
                  <div className="space-y-1.5">
                    <label className="text-[10px] font-black uppercase text-zinc-500 tracking-wider">
                      Heridos
                    </label>
                    <input
                      type="number"
                      min="0"
                      value={formData.num_heridos}
                      onChange={(e) =>
                        setFormData({
                          ...formData,
                          num_heridos: parseInt(e.target.value) || 0,
                        })
                      }
                      className={`w-full bg-zinc-800 border rounded-lg p-2.5 text-sm text-white focus:ring-2 focus:ring-red-500 outline-none transition-all ${
                        formErrors.num_heridos
                          ? "border-red-500/60"
                          : "border-zinc-700"
                      }`}
                    />
                  </div>
                </div>

                <div className="space-y-1.5">
                  <label className="text-[10px] font-black uppercase text-zinc-500 tracking-wider">
                    Tipo de Incidente *
                  </label>
                  <select
                    value={formData.tipo}
                    onChange={(e) =>
                      setFormData({ ...formData, tipo: e.target.value })
                    }
                    className="w-full bg-zinc-800 border border-zinc-700 rounded-lg p-2.5 text-sm text-white focus:ring-2 focus:ring-red-500 outline-none transition-all uppercase"
                  >
                    <option value="muerte_siniestro">🩸 Siniestro fatal</option>
                    <option value="pasarse_rojo">🚦 Semáforo en rojo</option>
                    <option value="pasarse_pare">🛑 No respetó el PARE</option>
                    <option value="subirse_vereda">🏞️ Se subió a la vereda</option>
                    <option value="dejar_fuera_parada">🚏 Dejó pasajeros fuera de parada</option>
                    <option value="dejar_carril_central">⚠️ Dejó pasajeros en carril central</option>
                    <option value="exceso_velocidad">💨 Exceso de velocidad</option>
                    <option value="agresion">👊 Agresión a pasajeros</option>
                    <option value="otra">🔍 Otra infracción</option>
                  </select>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
                  <div className="space-y-1.5">
                    <label className="text-[10px] font-black uppercase text-zinc-500 tracking-wider">
                      Fuente URL (Noticia/Video) *
                    </label>
                    <input
                      type="url"
                      required
                      placeholder="https://elcomercio.com/..."
                      value={formData.fuente_url}
                      onChange={(e) =>
                        setFormData({ ...formData, fuente_url: e.target.value })
                      }
                      className={`w-full bg-zinc-800 border rounded-lg p-2.5 text-sm text-white focus:ring-2 focus:ring-red-500 outline-none transition-all ${
                        formErrors.fuente_url
                          ? "border-red-500/60"
                          : "border-zinc-700"
                      }`}
                    />
                    {formErrors.fuente_url && (
                      <p className="text-red-400 text-[10px]">{formErrors.fuente_url}</p>
                    )}
                  </div>
                  <div className="space-y-1.5">
                    <label className="text-[10px] font-black uppercase text-zinc-500 tracking-wider">
                      URL Evidencia (Opcional)
                    </label>
                    <input
                      type="url"
                      placeholder="https://imgur.com/foto.jpg"
                      value={formData.image_url}
                      onChange={(e) =>
                        setFormData({ ...formData, image_url: e.target.value })
                      }
                      className={`w-full bg-zinc-800 border rounded-lg p-2.5 text-sm text-white focus:ring-2 focus:ring-red-500 outline-none transition-all ${
                        formErrors.image_url
                          ? "border-red-500/60"
                          : "border-zinc-700"
                      }`}
                    />
                    {formErrors.image_url && (
                      <p className="text-red-400 text-[10px]">{formErrors.image_url}</p>
                    )}
                  </div>
                </div>

                <div className="space-y-1.5">
                  <label className="text-[10px] font-black uppercase text-zinc-500 tracking-wider">
                    Placa Bus (Opcional)
                  </label>
                  <input
                    type="text"
                    placeholder="PCC-1234"
                    value={formData.placa_bus}
                    onChange={(e) =>
                      setFormData({ ...formData, placa_bus: e.target.value.toUpperCase() })
                    }
                    className="w-full bg-zinc-800 border border-zinc-700 rounded-lg p-2.5 text-sm text-white focus:ring-2 focus:ring-red-500 outline-none transition-all uppercase"
                  />
                </div>

                <button
                  type="submit"
                  className="w-full bg-gradient-to-r from-red-600 to-red-700 hover:from-red-500 hover:to-red-600 text-white font-black uppercase py-4 rounded-xl transition-all active:scale-[0.98] shadow-lg shadow-red-600/20"
                >
                  Registrar en el Contador
                </button>

                <p className="text-center text-[10px] text-zinc-600 font-mono uppercase">
                  * Campos obligatorios — Los reportes requieren verificación del administrador
                </p>
              </form>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>

      <ToastContainer />
    </div>
  );
}