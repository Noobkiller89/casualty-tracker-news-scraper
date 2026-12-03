import express from "express";
import path from "path";
import { fileURLToPath } from "url";
import { dirname } from "path";
import dotenv from "dotenv";
import fs from "fs";
import axios from "axios";
import * as cheerio from "cheerio";

console.error("[INIT] server.ts cargado, imports OK");

import { initializeApp } from "firebase/app";
import {
  getFirestore,
  collection,
  doc,
  getDoc,
  getDocs,
  query,
  orderBy,
  limit,
  where,
  runTransaction,
  serverTimestamp,
  getCountFromServer,
  startAfter,
} from "firebase/firestore";

dotenv.config();

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);

// Env
const API_PORT = parseInt(process.env.API_PORT || "7001", 10);
const ADMIN_PASSWORD = process.env.ADMIN_PASSWORD || "<your-own-password>";
const SCRAPER_INTERVAL_MS = parseInt(process.env.SCRAPER_INTERVAL || "3600000", 10);

// Firebase init
let config = {
  projectId: "gen-lang-client-0205333709",
  firestoreDatabaseId: "",
  apiKey: "",
  authDomain: "",
  storageBucket: "",
  messagingSenderId: "",
  appId: "",
};

try {
  const configFile = path.join(__dirname, "firebase-applet-config.json");
  if (fs.existsSync(configFile)) {
    config = JSON.parse(fs.readFileSync(configFile, "utf-8"));
  }
} catch (e) {
  console.error("Error reading firebase-applet-config.json", e);
}

const firebaseApp = initializeApp(config);
const db = getFirestore(firebaseApp, config.firestoreDatabaseId);

function logCron(message: string) {
  const ts = new Date().toLocaleTimeString("es-EC");
  console.log(`[${ts}] 🕐 ${message}`);
}

function logErr(message: string, err: unknown) {
  console.error(`[ERR] ${message}:`, err instanceof Error ? err.message : err);
}

// Cargar JSON de normalización desde src/data/
function loadNormalizationData() {
  try {
    // En desarrollo (tsx) __dirname apunta a la raíz, en producción (node dist-server/) apunta a dist-server
    // Intentar primero CWD/src/data (desarrollo), luego __dirname/src/data (compilado)
    const candidates = [
      path.join(process.cwd(), "src", "data"),
      path.join(__dirname, "src", "data"),
      path.join(__dirname, "..", "src", "data"),
    ];
    let dataDir: string | null = null;
    for (const candidate of candidates) {
      try {
        if (fs.existsSync(candidate)) { dataDir = candidate; break; }
      } catch { /* noop */ }
    }
    if (!dataDir) dataDir = candidates[0]; // fallback al primero
    const operadoras = JSON.parse(
      fs.readFileSync(path.join(dataDir, "operadoras.json"), "utf-8")
    );
    const tipos = JSON.parse(
      fs.readFileSync(path.join(dataDir, "tipos-incidente.json"), "utf-8")
    );
    const fuentes = JSON.parse(
      fs.readFileSync(path.join(dataDir, "fuentes.json"), "utf-8")
    );
    const placas = JSON.parse(
      fs.readFileSync(path.join(dataDir, "placas-conocidas.json"), "utf-8")
    );
    return { operadoras, tipos, fuentes, placas };
  } catch (e) {
    logErr("Failed to load normalization JSONs", e);
    return { operadoras: [], tipos: [], fuentes: [], placas: [] };
  }
}

// ── Deduplication helpers (module-level) ─────────────────────────────────────

/** Tracking parameters to strip from URLs during normalization */
const TRACKING_PARAMS = new Set([
  "utm_source", "utm_medium", "utm_campaign", "utm_term", "utm_content",
  "fbclid", "gclid", "dclid", "msclkid",
  "ref", "source", "ref_src", "ref_url",
  "__twitter_impression", "s", "t",
  "ncid", "ocid", "soc_src", "soc_trk",
  "_ga", "_gl", "mc_cid", "mc_eid",
]);

/** Spanish stopwords for title fingerprinting */
const STOPWORDS_ES = new Set([
  "el", "la", "los", "las", "un", "una", "unos", "unas",
  "de", "del", "al", "a", "en", "con", "por", "para",
  "y", "e", "o", "u", "que", "se", "su", "sus",
  "es", "fue", "son", "como", "más", "mas", "pero",
  "no", "sí", "si", "ya", "hay", "ha", "han",
  "este", "esta", "estos", "estas", "ese", "esa",
  "lo", "le", "les", "me", "nos", "te",
  "muy", "tan", "también", "entre", "sobre", "tras",
  "cuando", "donde", "sin", "desde", "hasta",
  "otro", "otra", "otros", "otras", "todo", "toda",
  "ser", "estar", "haber", "tener", "hacer",
  "deja", "tras", "según", "luego", "aún", "así",
]);

function normalizeUrl(url: string): string {
  try {
    const u = new URL(url);
    const scheme = u.protocol === "https:" || u.protocol === "http:" ? u.protocol : "https:";
    // Normalize www vs non-www
    const hostname = u.hostname.toLowerCase().replace(/^www\./, "");
    const path = u.pathname.replace(/\/+$/, "");
    // Strip tracking params and fragments
    const params = new URLSearchParams(u.search);
    const cleanParams: string[] = [];
    params.forEach((value, key) => {
      if (!TRACKING_PARAMS.has(key.toLowerCase()) && !key.toLowerCase().startsWith("utm_")) {
        cleanParams.push(`${key}=${value}`);
      }
    });
    cleanParams.sort();
    const search = cleanParams.length > 0 ? "?" + cleanParams.join("&") : "";
    // Ignore fragment/hash entirely
    return `${scheme}//${hostname}${path}${search}`.toLowerCase();
  } catch {
    return url.toLowerCase();
  }
}

function jaccardSimilarity(a: string, b: string): number {
  const setA = new Set(
    a
      .toLowerCase()
      .replace(/[^a-z0-9áéíóúüñ\s]/g, "")
      .split(/\s+/)
      .filter(Boolean)
  );
  const setB = new Set(
    b
      .toLowerCase()
      .replace(/[^a-z0-9áéíóúüñ\s]/g, "")
      .split(/\s+/)
      .filter(Boolean)
  );
  const intersection = new Set([...setA].filter((x: string) => setB.has(x)));
  const union = new Set([...setA, ...setB]);
  return union.size === 0 ? 0 : intersection.size / union.size;
}

/**
 * Create a fingerprint from a title by extracting meaningful keywords
 * (removing stopwords) and sorting them alphabetically.
 * Two titles with the same fingerprint are very likely about the same event.
 */
function titleFingerprint(title: string): string {
  const words = title
    .toLowerCase()
    .replace(/[^a-z0-9áéíóúüñ\s]/g, "")
    .split(/\s+/)
    .filter((w) => w.length > 2 && !STOPWORDS_ES.has(w));
  // Take top 8 meaningful words, sorted
  return words.sort().slice(0, 8).join("|");
}

function isLocationQuito(title: string, url: string, text: string): boolean {
  const fullText = `${title || ""} ${url || ""} ${text || ""}`.toLowerCase();
  
  const SECTORES_QUITO = /\b(quito|quitumbe|carcelén|carcelen|carapungo|cumbay[aá]|tumbaco|conocoto|sangolqu[ií]|guaman[ií]|chillogallo|los chillos|mitad del mundo|calder[oó]n|el ejido|la mar[ií]n|solanda|la ecuatoriana|guayllabamba|nay[oó]n|puembo|pifo|yaruqu[ií]|el quinche|tababela|calacal[ií]|nono|pacto|gualea|nanegalito|nanegal|chimbacalle|la floresta|guapulo|gu[aá]pulo|la magdalena|san bartolo|el recreo|villa flora|el condado|cotocollao|ponceano|jipijapa|el bat[aá]n|la carolina|la mariscal|san juan|el tejar|san roque|panecillo|centro hist[oó]rico|san blas|la tola|san marcos|la recoleta|loma grande|la vicentina|chilibulo|el calzado|menas|lucha de los pobres|sim[oó]n bol[ií]var|mariscal sucre|ruta viva|rumi[nñ]ahui|autopista al[oó]ag|v[ií]a al[oó]ag|av\.\s+am[eé]rica|av\.\s+patria|10 de agosto|maldonado|panamericana norte|panamericana sur|av\.\s+col[oó]n|interoce[aá]nica)\b/i;
  
  if (!SECTORES_QUITO.test(fullText)) {
    return false;
  }

  const REGEX_FUERA = /\b(en|vía|via|cantón|canton|provincia de|sector|sector de)\s+(?:la\s+)?(guayaquil|cuenca|loja|riobamba|ambato|ibarra|manta|portoviejo|esmeraldas|machala|quevedo|santo domingo|babahoyo|tulcán|tulcan|latacunga|guaranda|salinas|tena|puyo|macas|zamora|coca|lago agrio|santa elena|licán|lican|guamote|saraguro|flavio alfaro|pedro vicente maldonado|pedro carbo|daule|milagro|durán|duran|colta|alausí|alausi|chone|quinindé|quininde|bahía|bahia|salcedo|azuay|chimborazo|manabí|manabi|guayas|tungurahua|cotopaxi|imbabura|carchi|el oro|los ríos|los rios|esmeraldas|pastaza|napo|sucumbíos|sucumbios|morona|zamora|orellana|bolívar|bolivar|cañar|canar|santa elena|el durazno|durazno loma|catamayo|molleturo|azuay|chimborazo|cañar|loja|el oro|guayas|manabi|los rios)\b/i;

  if (REGEX_FUERA.test(fullText)) {
    const esRutaInterprovincial = /\b(ruta|viajaba de|viajaba hacia|con destino a|destino)\s+([a-zA-Záéíóúüñ\s]+)\b/i.test(fullText);
    const ocurrioEnQuito = /\b(en quito|choque en quito|accidente en quito|atropellado en quito|atropello en quito|arrollado en quito|volcamiento en quito)\b/i.test(fullText);
    if (esRutaInterprovincial && ocurrioEnQuito) {
      return true;
    }
    return false;
  }

  return true;
}

function isBusIncident(title: string, text: string, operadoraId?: string | null): boolean {
  const fullText = `${title || ""} ${text || ""}`.toLowerCase();
  const esBus = /\b(bus|buses|buseta|busetas|autobús|autobus|trolebús|trolebus|metrobús|metrobus|ecovía|ecovia|cooperativa|coop|transporte(?: publico| público| urbano| interprovincial))\b/i.test(fullText);
  const hasOp = !!(operadoraId && operadoraId !== "no-identificada");
  return esBus || hasOp;
}

/** Convierte imagen de Googleusercontent a tamaño HD (=s1600),
 *  agrega parámetros de resolución a Unsplash/imágenes conocidas */
function resolveImageUrl(url: string): string {
  if (!url) return "";

  try {
    const lower = url.toLowerCase();
    
    // Filtro de imágenes genéricas / logos / placeholders / emojis
    if (
      lower.includes("abs.twimg.com/emoji") ||
      lower.includes("static.facebook.com/images/logos") ||
      lower.includes("facebook.com/rsrc.php") ||
      lower.includes("facebook.com/images/emoji") ||
      (lower.includes("logo") && (lower.endsWith(".png") || lower.endsWith(".svg") || lower.endsWith(".jpg") || lower.endsWith(".jpeg") || lower.endsWith(".webp"))) ||
      lower.includes("favicon") ||
      lower.includes("default_profile") ||
      lower.endsWith(".ico")
    ) {
      return "";
    }

    // Googleusercontent → obtener tamaño completo
    if (url.includes("googleusercontent.com")) {
      const clean = url.split("=")[0];
      return `${clean}=s1600`;
    }

    // Imágenes que ya tienen parámetros, forzar resolución alta
    if (url.includes("images.unsplash.com")) {
      return url.replace(/[?&]w=\d+/, "?w=1600").replace(/[?&]q=\d+/, "&q=80") + "&w=1600&q=80";
    }

    return url;
  } catch {
    return url || "";
  }
}

/**
 * Fusiona la información de dos incidentes que se consideran el mismo evento físico.
 * Prioriza datos actualizados (conteos máximos de víctimas, operadora/placa/imagen y agrega fuentes).
 */
function mergeIncidents(existing: any, incoming: any): { merged: any; updates: any; changed: boolean } {
  const updates: any = {};
  let changed = false;

  // 1. Víctimas: tomar el máximo (los reportes iniciales suelen tener cifras bajas que luego aumentan)
  const incomingFallecidos = Number(incoming.num_fallecidos ?? 0);
  const existingFallecidos = Number(existing.num_fallecidos ?? 0);
  if (incomingFallecidos > existingFallecidos) {
    updates.num_fallecidos = incomingFallecidos;
    changed = true;
  }

  const incomingHeridos = Number(incoming.num_heridos ?? 0);
  const existingHeridos = Number(existing.num_heridos ?? 0);
  if (incomingHeridos > existingHeridos) {
    updates.num_heridos = incomingHeridos;
    changed = true;
  }

  // 2. Operadora: si el existente es no-identificada y el entrante está identificado, actualizar
  const existingOp = existing.operadora_id;
  const incomingOp = incoming.operadora_id;
  if ((!existingOp || existingOp === "no-identificada") && incomingOp && incomingOp !== "no-identificada") {
    updates.operadora_id = incomingOp;
    updates.compania_nombre = incoming.compania_nombre;
    changed = true;
  }

  // 3. Placa: si el existente no tiene placa y el entrante sí
  if (!existing.placa_bus && incoming.placa_bus) {
    updates.placa_bus = incoming.placa_bus;
    changed = true;
  }

  // 4. Imagen: si el existente no tiene imagen y el entrante sí
  if (!existing.image_url && incoming.image_url) {
    updates.image_url = incoming.image_url;
    changed = true;
  }

  // 5. Fuentes: mantener agregación de todas las URLs de reportes
  let existingSources: string[] = Array.isArray(existing.fuentes_urls)
    ? [...existing.fuentes_urls]
    : [existing.fuente_url].filter(Boolean);

  const incomingUrl = incoming.fuente_url;
  if (incomingUrl && !existingSources.map(s => normalizeUrl(s)).includes(normalizeUrl(incomingUrl))) {
    existingSources.push(incomingUrl);
    updates.fuentes_urls = existingSources;
    changed = true;
  }

  // 6. Tipo de siniestro: si el entrante es fatal (muerte_siniestro) y el existente no
  if (incoming.tipo === "muerte_siniestro" && existing.tipo !== "muerte_siniestro") {
    updates.tipo = "muerte_siniestro";
    changed = true;
  }

  const merged = { ...existing, ...updates };
  return { merged, updates, changed };
}

/**
 * Resuelve una URL de redirección de Google News RSS al artículo real.
 * Usa el endpoint batchexecute de Google News para obtener la URL final.
 */
async function getArticleUrl(googleRssUrl: string): Promise<string> {
  try {
    const response = await axios.get(googleRssUrl, {
      timeout: 15000,
      headers: {
        "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/132.0.0.0 Safari/537.36",
      },
      maxRedirects: 5,
    });
    const $ = cheerio.load(response.data);

    const data = $('c-wiz[data-p]').attr('data-p');
    if (!data) throw new Error("No data-p attribute found");

    const obj = JSON.parse(data.replace('%.@.', '["garturlreq",'));

    const payload = new URLSearchParams();
    payload.append("f.req", JSON.stringify([[
      ['Fbv4je', JSON.stringify([...obj.slice(0, -6), ...obj.slice(-2)]), 'null', 'generic']
    ]]));

    const postResponse = await axios.post(
      'https://news.google.com/_/DotsSplashUi/data/batchexecute',
      payload,
      {
        timeout: 15000,
        headers: {
          'Content-Type': 'application/x-www-form-urlencoded;charset=UTF-8',
          'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/132.0.0.0 Safari/537.36',
        },
      }
    );

    const cleanData = postResponse.data.replace(")]}'\n", "");
    const parsedData = JSON.parse(cleanData);
    const arrayString = parsedData[0][2];
    const articleUrl = JSON.parse(arrayString)[1];
    return articleUrl;
  } catch (err) {
    // Fallback: return original URL if decoding fails
    logErr("getArticleUrl", err);
    return googleRssUrl;
  }
}

/** Extrae la URL de imagen de una URL de noticia usando el endpoint interno */
async function fetchArticleImage(url: string): Promise<string> {
  try {
    const resp = await axios.post(
      `http://localhost:${API_PORT}/api/admin/extract-image`,
      { url },
      { headers: { "x-admin-password": ADMIN_PASSWORD }, timeout: 10000 }
    );
    return resp.data.image_url || "";
  } catch {
    return "";
  }
}

/** Deduplicate items by normalized URL + title fingerprint + Jaccard title similarity */
function filterDuplicates(
  items: Array<{ text: string; link: string; image_url: string; pubDate?: string; google_guid?: string }>
) {
  const seen = new Map<string, { text: string; link: string; image_url: string; pubDate?: string; google_guid?: string }>();
  const seenFingerprints = new Set<string>();
  for (const item of items) {
    const normalized = normalizeUrl(item.link);
    if (seen.has(normalized)) continue;

    // Fingerprint-based dedup (exact keyword match)
    const fp = titleFingerprint(item.text);
    if (fp.length > 5 && seenFingerprints.has(fp)) continue;

    // Jaccard similarity dedup (lowered threshold from 0.75 to 0.65)
    let tooSimilar = false;
    for (const [, existing] of seen) {
      if (jaccardSimilarity(item.text, existing.text) > 0.65) {
        tooSimilar = true;
        break;
      }
    }
    if (!tooSimilar) {
      seen.set(normalized, item);
      if (fp.length > 5) seenFingerprints.add(fp);
    }
  }
  return Array.from(seen.values());
}

/**
 * Proximity-based, closest-token casualty parser with singular fallback logic.
 */
function extractCasualtiesNew(title: string | undefined | null, text: string | undefined | null): { fallecidos: number; heridos: number } {
  const wordToNumber: Record<string, number> = {
    un: 1, una: 1, uno: 1, dos: 2, tres: 3, cuatro: 4, cinco: 5,
    seis: 6, siete: 7, ocho: 8, nueve: 9, diez: 10, once: 11, doce: 12,
    trece: 13, catorce: 14, quince: 15, dieciseis: 16, dieciséis: 16,
    diecisiete: 17, dieciocho: 18, diecinueve: 19, veinte: 20,
    treinta: 30, cuarenta: 40, cincuenta: 50
  };

  const months = [
    "enero", "febrero", "marzo", "abril", "mayo", "junio",
    "julio", "agosto", "septiembre", "octubre", "noviembre", "diciembre"
  ];

  const keywordsHeridos = [
    "herido", "herida", "heridos", "heridas", "lesionado", "lesionados",
    "lesionada", "lesionadas", "afectado", "afectados", "afectada", "afectadas",
    "afectados/as"
  ];

  const keywordsFallecidos = [
    "fallecido", "fallecida", "fallecidos", "fallecidas", "muerto", "muerta",
    "muertos", "muertas", "víctima", "victima", "víctimas", "victimas", "deceso",
    "decesos", "fallece", "fallecen", "murieron", "murió", "murio", "fallecimiento",
    "fallecimientos", "muertes", "muerte", "decesos", "deceso"
  ];

  // Helper to check if a word is a number
  const parseValue = (w: string): number | null => {
    if (/^\d+$/.test(w)) return parseInt(w, 10);
    if (["un", "una", "uno"].includes(w)) return null;
    return wordToNumber[w] ?? null;
  };

  const leadText = ((title || "") + " " + (text || "").substring(0, 500))
    .toLowerCase()
    .replace(/[,.:;()[\]?|#!\-*]/g, " "); // Replace punctuation with space
  const words = leadText.split(/\s+/).filter(Boolean);

  let heridos = 0;
  let fallecidos = 0;

  // 1. Extract all valid numbers and their word indices
  const numberCandidates: Array<{ val: number; index: number }> = [];
  for (let i = 0; i < words.length; i++) {
    const val = parseValue(words[i]);
    if (val === null) continue;

    // Filter out years (e.g. 2023-2026)
    if (val >= 2000 && val <= 2100) continue;

    // Filter out dates like "25 de abril"
    if (words[i + 1] === "de" && months.includes(words[i + 2])) continue;
    if (words[i - 1] === "de" && months.includes(words[i + 1])) continue;

    // Filter out ages like "14 años"
    if (words[i + 1] === "años" || words[i + 1] === "anos") continue;
    if (words[i + 1] === "de" && words[i + 2] === "edad") continue;

    // Filter out units/km/routes
    const prevWord = words[i - 1] || "";
    const nextWord = words[i + 1] || "";
    if (["km", "kilómetro", "kilómetros", "kilometros", "puente", "puentes", "unidad", "unidades", "línea", "linea", "ruta"].includes(prevWord)) continue;
    if (["km", "kilómetro", "kilómetros", "kilometros", "puente", "puentes", "unidad", "unidades", "línea", "linea", "ruta"].includes(nextWord)) continue;

    numberCandidates.push({ val, index: i });
  }

  // 2. Extract all keyword indices
  const keywordCandidates: Array<{ type: "fallecido" | "herido"; word: string; index: number }> = [];
  for (let i = 0; i < words.length; i++) {
    const word = words[i];
    let type: "fallecido" | "herido" | null = null;
    if (keywordsFallecidos.includes(word)) {
      type = "fallecido";
    } else if (keywordsHeridos.includes(word)) {
      type = "herido";
    }
    if (type) {
      keywordCandidates.push({ type, word, index: i });
    }
  }

  // 3. Find matches based on mutual closest distance (max window of 3)
  const maxWindow = 3;

  for (const num of numberCandidates) {
    let closestKw: { type: "fallecido" | "herido"; word: string; index: number } | null = null;
    let minDistance = Infinity;

    // Find the closest keyword for this number
    for (const kw of keywordCandidates) {
      const dist = Math.abs(kw.index - num.index);
      if (dist > maxWindow) continue;

      // Adjust distance: prefer keywords appearing AFTER the number
      const adjustedDist = kw.index > num.index ? dist - 0.1 : dist;
      if (adjustedDist < minDistance) {
        minDistance = adjustedDist;
        closestKw = kw;
      }
    }

    if (closestKw) {
      // Check if this number is also the closest number to this keyword
      let isMutuallyClosest = true;
      const minNumDistance = minDistance;

      for (const otherNum of numberCandidates) {
        if (otherNum.index === num.index) continue;
        const dist = Math.abs(closestKw.index - otherNum.index);
        const adjustedDist = closestKw.index > otherNum.index ? dist - 0.1 : dist;
        if (adjustedDist < minNumDistance) {
          isMutuallyClosest = false;
          break;
        }
      }

      if (isMutuallyClosest) {
        if (closestKw.type === "fallecido") {
          if (num.val > fallecidos) fallecidos = num.val;
        } else if (closestKw.type === "herido") {
          if (num.val > heridos) heridos = num.val;
        }
      }
    }
  }

  // Fallbacks for singular mentions without explicit number words
  // Pad leadText with spaces to make whitespace checks robust
  const paddedLead = " " + leadText + " ";
  
  if (fallecidos === 0) {
    if (/(?:\s|^)(muere|mueren|fallece|fallecen|falleció|fallecio|fallecieron|murió|murio|murieron|deceso|decesos|muerte|muertes|mortal|mortales|perdió\s+la\s+vida|perdio\s+la\s+vida|perdieron\s+la\s+vida|fallecido|muerto|fallecida|muerta|fallecidos|muertos|fallecidas|muertas|víctima|victima|víctimas|victimas|víctima\s+fatal|victima\s+fatal|víctimas\s+fatales|victimas\s+fatales)(?:\s|$)/i.test(paddedLead)) {
      const hasNegation = /(?:\s|^)(no hubo víctimas mortales|sin víctimas mortales|no se registran fallecidos|cero fallecidos|no hubo fallecidos|ningún fallecido|ningun fallecido|sin víctimas|sin victimas)(?:\s|$)/i.test(paddedLead);
      if (!hasNegation) {
        fallecidos = 1;
      }
    }
  }
  if (heridos === 0) {
    if (/(?:\s|^)(herido|herida|heridos|heridas|lesionado|lesionada|lesionados|lesionadas|afectado|afectada|afectados|afectadas)(?:\s|$)/i.test(paddedLead)) {
      const hasNegation = /(?:\s|^)(sin heridos|no se registran heridos|cero heridos|ningún herido|ningun herido|no hubo heridos)(?:\s|$)/i.test(paddedLead);
      if (!hasNegation) {
        heridos = 1;
      }
    }
  }

  // Safety cap (increase caps to avoid resetting legitimate major accidents)
  if (fallecidos > 30) fallecidos = 0; // high cap
  if (heridos > 60) heridos = 0;     // high cap

  // Handle explicit negations
  if (/(?:\s|^)(no hubo víctimas mortales|sin víctimas mortales|no se registran fallecidos|cero fallecidos|no hubo fallecidos)(?:\s|$)/i.test(paddedLead)) {
    fallecidos = 0;
  }
  if (/(?:\s|^)(sin heridos|no se registran heridos|cero heridos|no hubo heridos)(?:\s|$)/i.test(paddedLead)) {
    heridos = 0;
  }

  return { fallecidos, heridos };
}

/**
 * Detects the transit company (cooperativa) from the news text.
 * Implements prefix constraints for ambiguous terms like Pichincha or Latina
 * and filters out "Bus No Identificado" generic aliases.
 */
function detectOperadora(texto: string, operadoras: any[], placas: any[]): { id: string; nombre: string } {
  const textoLower = (texto || "").toLowerCase();

  // 1. Placa Match (First priority because it's a unique identifier)
  const PATRON_PLACA = /\b[A-Z]{3}-?\d{3,4}\b/g;
  const mPlaca = texto.match(PATRON_PLACA);
  if (mPlaca && placas && Array.isArray(placas)) {
    const placaNorm = mPlaca[0].toUpperCase().replace("-", "");
    const foundPlaca = placas.find((p: any) => p.placa && p.placa.toUpperCase().replace("-", "") === placaNorm);
    if (foundPlaca) {
      const matchedOp = operadoras.find((op: any) => op.id === foundPlaca.operadora_id);
      if (matchedOp) {
        return { id: matchedOp.id, nombre: matchedOp.nombre };
      }
    }
  }

  // 2. Strict Prefix Match for ALL operadoras (including ambiguous ones)
  const prefixes = [
    "cooperativa",
    "coop",
    "coop.",
    "operadora",
    "empresa",
    "transporte",
    "transportes",
    "bus de la cooperativa",
    "bus de",
    "buses de",
    "unidad de la cooperativa",
    "unidad de",
    "chofer de",
    "conductor de",
    "colectivo"
  ];

  for (const op of operadoras) {
    if (op.id === "no-identificada") continue;

    const namesToCheck = new Set<string>();
    namesToCheck.add(op.nombre.toLowerCase().trim());
    op.alias?.forEach((a: string) => namesToCheck.add(a.toLowerCase().trim()));

    for (const name of namesToCheck) {
      for (const prefix of prefixes) {
        const escapedPrefix = prefix.replace(/[-\/\\^$*+?.()|[\]{}]/g, '\\$&');
        const escapedName = name.replace(/[-\/\\^$*+?.()|[\]{}]/g, '\\$&');
        const regex = new RegExp(`\\b${escapedPrefix}\\s+(?:de\\s+)?(?:la\\s+)?(?:transporte\\s+)?(?:pasajeros\\s+)?${escapedName}\\b`, "i");
        if (regex.test(textoLower)) {
          return { id: op.id, nombre: op.nombre };
        }
      }
    }
  }

  // 3. Direct matching for UNAMBIGUOUS operadoras only
  const AMBIGUOUS_IDS = new Set(["pichincha", "latina", "san-francisco", "alborada", "no-identificada"]);

  for (const op of operadoras) {
    if (AMBIGUOUS_IDS.has(op.id)) continue;

    const namesToCheck = new Set<string>();
    namesToCheck.add(op.nombre.toLowerCase().trim());
    op.alias?.forEach((a: string) => namesToCheck.add(a.toLowerCase().trim()));

    for (const name of namesToCheck) {
      if (name.length <= 3) continue;

      const escapedName = name.replace(/[-\/\\^$*+?.()|[\]{}]/g, '\\$&');
      const regex = new RegExp(`\\b${escapedName}\\b`, "i");
      if (regex.test(textoLower)) {
        return { id: op.id, nombre: op.nombre };
      }
    }
  }

  // 4. Special checks for systems: Trolebús, Ecovía, Metrobús (if they appear directly)
  const systems = [
    { id: "trolebus", nombre: "Trolebús", keywords: ["trolebús", "trolebus", "\\btrole\\b"] },
    { id: "ecovia", nombre: "Ecovía", keywords: ["ecovía", "ecovia"] },
    { id: "metrobus", nombre: "Metrobús", keywords: ["metrobús", "metrobus"] }
  ];

  for (const sys of systems) {
    for (const kw of sys.keywords) {
      const regex = new RegExp(kw, "i");
      if (regex.test(textoLower)) {
        return { id: sys.id, nombre: sys.nombre };
      }
    }
  }

  // 5. Fallback: No identified company
  return { id: "no-identificada", nombre: "Bus No Identificado" };
}

// ── Sincronizador de Contadores Transaccional ──────────────────────────────────
async function updateCountersInTransaction(
  t: any,
  oldData: any, // si es nulo, representa creación
  newData: any  // si es nulo, representa eliminación
) {
  const wasVerified = oldData && oldData.estado_verificacion === "verificado";
  const isVerified = newData && newData.estado_verificacion === "verificado";

  const getFallecidos = (d: any) => Number(d?.num_fallecidos ?? 0);
  const getHeridos = (d: any) => Number(d?.num_heridos ?? 0);
  const getCompany = (d: any) => d?.compania_nombre || "";

  const oldFallecidos = getFallecidos(oldData);
  const oldHeridos = getHeridos(oldData);
  const oldCompany = getCompany(oldData);

  const newFallecidos = getFallecidos(newData);
  const newHeridos = getHeridos(newData);
  const newCompany = getCompany(newData);

  const isNoIdentificada = (name: string) => {
    const norm = (name || "").toLowerCase().trim();
    return !norm || norm === "no-identificada" || norm === "bus no identificado" || norm === "no-identificado";
  };

  let deltaMuertes = 0;
  let deltaHeridos = 0;
  let deltaIncidentes = 0;

  // Mapa para agrupar los deltas por operadora
  const companyDeltas = new Map<string, { nombre: string; dm: number; dh: number; di: number }>();

  const getOrInitCompanyDelta = (compId: string, compName: string) => {
    if (!companyDeltas.has(compId)) {
      companyDeltas.set(compId, { nombre: compName, dm: 0, dh: 0, di: 0 });
    }
    return companyDeltas.get(compId)!;
  };

  // Escenario 1: Estaba verificado y ya no lo está (o fue eliminado)
  if (wasVerified && !isVerified) {
    deltaMuertes -= oldFallecidos;
    deltaHeridos -= oldHeridos;
    deltaIncidentes -= 1;

    if (!isNoIdentificada(oldCompany)) {
      const oldCompId = oldCompany.toLowerCase().replace(/\s+/g, "-");
      const d = getOrInitCompanyDelta(oldCompId, oldCompany);
      d.dm -= oldFallecidos;
      d.dh -= oldHeridos;
      d.di -= 1;
    }
  }
  // Escenario 2: No estaba verificado y ahora sí lo está
  else if (!wasVerified && isVerified) {
    deltaMuertes += newFallecidos;
    deltaHeridos += newHeridos;
    deltaIncidentes += 1;

    if (!isNoIdentificada(newCompany)) {
      const newCompId = newCompany.toLowerCase().replace(/\s+/g, "-");
      const d = getOrInitCompanyDelta(newCompId, newCompany);
      d.dm += newFallecidos;
      d.dh += newHeridos;
      d.di += 1;
    }
  }
  // Escenario 3: Estaba verificado y sigue verificado (edición de datos de incidente verificado)
  else if (wasVerified && isVerified) {
    deltaMuertes += (newFallecidos - oldFallecidos);
    deltaHeridos += (newHeridos - oldHeridos);
    // El contador de incidentes no cambia

    if (oldCompany === newCompany) {
      if (!isNoIdentificada(newCompany)) {
        const compId = newCompany.toLowerCase().replace(/\s+/g, "-");
        const d = getOrInitCompanyDelta(compId, newCompany);
        d.dm += (newFallecidos - oldFallecidos);
        d.dh += (newHeridos - oldHeridos);
      }
    } else {
      // Cambió la cooperativa responsable!
      if (!isNoIdentificada(oldCompany)) {
        const oldCompId = oldCompany.toLowerCase().replace(/\s+/g, "-");
        const d = getOrInitCompanyDelta(oldCompId, oldCompany);
        d.dm -= oldFallecidos;
        d.dh -= oldHeridos;
        d.di -= 1;
      }
      if (!isNoIdentificada(newCompany)) {
        const newCompId = newCompany.toLowerCase().replace(/\s+/g, "-");
        const d = getOrInitCompanyDelta(newCompId, newCompany);
        d.dm += newFallecidos;
        d.dh += newHeridos;
        d.di += 1;
      }
    }
  }

  // --- Firestore Transaction: Read all documents first ---
  let statsDoc: any = null;
  const statsRef = doc(db, "stats", "global");
  const needStats = deltaMuertes !== 0 || deltaHeridos !== 0 || deltaIncidentes !== 0;

  if (needStats) {
    statsDoc = await t.get(statsRef);
  }

  const activeCompanyDeltas: [string, { nombre: string; dm: number; dh: number; di: number }][] = [];
  for (const [compId, delta] of companyDeltas.entries()) {
    if (delta.dm !== 0 || delta.dh !== 0 || delta.di !== 0) {
      activeCompanyDeltas.push([compId, delta]);
    }
  }

  const companyDocs = new Map<string, any>();
  if (activeCompanyDeltas.length > 0) {
    const readPromises = activeCompanyDeltas.map(async ([compId]) => {
      const compRef = doc(db, "companias", compId);
      const compDoc = await t.get(compRef);
      companyDocs.set(compId, compDoc);
    });
    await Promise.all(readPromises);
  }

  // --- Firestore Transaction: Perform all writes ---
  if (needStats) {
    const currentStats = statsDoc && statsDoc.exists()
      ? statsDoc.data()
      : { total_muertes: 0, total_heridos: 0, total_incidentes: 0 };

    t.set(
      statsRef,
      {
        total_muertes: Math.max(0, (currentStats.total_muertes || 0) + deltaMuertes),
        total_heridos: Math.max(0, (currentStats.total_heridos || 0) + deltaHeridos),
        total_incidentes: Math.max(0, (currentStats.total_incidentes || 0) + deltaIncidentes),
        ultima_actualizacion: serverTimestamp(),
      },
      { merge: true }
    );
  }

  for (const [compId, delta] of activeCompanyDeltas) {
    const compDoc = companyDocs.get(compId);
    const compRef = doc(db, "companias", compId);
    const currentComp = compDoc && compDoc.exists()
      ? compDoc.data()
      : { nombre: delta.nombre, contador_muertes: 0, contador_heridos: 0, contador_incidentes: 0 };

    t.set(
      compRef,
      {
        nombre: delta.nombre,
        contador_muertes: Math.max(0, (currentComp.contador_muertes || 0) + delta.dm),
        contador_heridos: Math.max(0, (currentComp.contador_heridos || 0) + delta.dh),
        contador_incidentes: Math.max(0, (currentComp.contador_incidentes || 0) + delta.di),
      },
      { merge: true }
    );
  }
}

async function startServer() {
  const app = express();
  app.use(express.json({ limit: "1mb" }));

  // CORS para frontend en puerto diferente (MUST be before routes)
  app.use((_req, res, next) => {
    res.setHeader("Access-Control-Allow-Origin", "*");
    res.setHeader("Access-Control-Allow-Methods", "GET, POST, PUT, DELETE, OPTIONS");
    res.setHeader("Access-Control-Allow-Headers", "Content-Type, X-Admin-Password");
    if (_req.method === "OPTIONS") return res.status(200).end();
    next();
  });

  // ── Health ──────────────────────────────────────────────────────────────────
  app.get("/api/health", (_req, res) => {
    res.json({ status: "ok", timestamp: new Date().toISOString(), port: API_PORT });
  });

  // ── Stats ───────────────────────────────────────────────────────────────────
  app.get("/api/stats", async (req, res) => {
    try {
      const statsDocRef = doc(db, "stats", "global");
      const statsDoc = await getDoc(statsDocRef);
      if (!statsDoc.exists()) {
        return res.json({
          total_muertes: 0,
          total_heridos: 0,
          total_incidentes: 0,
          ultima_actualizacion: new Date().toISOString(),
        });
      }
      res.json({ ...statsDoc.data(), id: "global" });
    } catch (error) {
      logErr("/api/stats", error);
      res.status(500).json({ error: (error as Error).message });
    }
  });

  // ── Ranking ─────────────────────────────────────────────────────────────────
  app.get("/api/ranking/companias", async (_req, res) => {
    try {
      const companiasQuery = query(
        collection(db, "companias"),
        orderBy("contador_muertes", "desc"),
        limit(20)
      );
      const snapshot = await getDocs(companiasQuery);
      const ranking = snapshot.docs.map((d) => ({ id: d.id, ...d.data() }));
      res.json(ranking);
    } catch (error) {
      logErr("/api/ranking/companias", error);
      res.status(500).json({ error: (error as Error).message });
    }
  });

  // ── Admin: List Incidents ───────────────────────────────────────────────────
  app.get("/api/admin/incidentes", async (req, res) => {
    const providedPw = req.headers["x-admin-password"];
    if (providedPw !== ADMIN_PASSWORD) {
      return res.status(401).json({ error: "Unauthorized" });
    }

    try {
      const limitNum = parseInt((req.query.limit as string) || "500", 10);
      const q = query(
        collection(db, "incidentes"),
        orderBy("fecha_registro", "desc"),
        limit(Math.min(limitNum, 1000))
      );
      const snap = await getDocs(q);
      res.json(snap.docs.map((d) => ({ id: d.id, ...d.data() })));
    } catch (error) {
      logErr("/api/admin/incidentes", error);
      res.status(500).json({ error: (error as Error).message });
    }
  });

  // ── Admin: Normalizacion ─────────────────────────────────────────────────
  app.get("/api/admin/normalizacion", async (req, res) => {
    const providedPw = req.headers["x-admin-password"];
    if (providedPw !== ADMIN_PASSWORD) {
      return res.status(401).json({ error: "Unauthorized" });
    }

    try {
      const { operadoras, tipos, fuentes, placas } = loadNormalizationData();
      res.json({ operadoras, tipos, fuentes, placas });
    } catch (error) {
      logErr("/api/admin/normalizacion", error);
      res.status(500).json({ error: (error as Error).message });
    }
  });

  // ── Admin: Update Incident ──────────────────────────────────────────────────
  app.put("/api/admin/incidentes/:id", async (req, res) => {
    const providedPw = req.headers["x-admin-password"];
    if (providedPw !== ADMIN_PASSWORD) {
      return res.status(401).json({ error: "Unauthorized" });
    }

    try {
      const { id } = req.params;
      const updates = req.body;
      const docRef = doc(db, "incidentes", id);

      await runTransaction(db, async (t) => {
        const d = await t.get(docRef);
        if (!d.exists()) throw new Error("Incident not found");

        const existingData = d.data();
        const mergedData = { ...existingData, ...updates };

        await updateCountersInTransaction(t, existingData, mergedData);
        t.set(docRef, updates, { merge: true });
      });

      res.json({ success: true });
    } catch (error) {
      logErr("/api/admin/incidentes/:id", error);
      res.status(500).json({ error: (error as Error).message });
    }
  });

  // ── Admin: Delete Incident ──────────────────────────────────────────────────
  app.delete("/api/admin/incidentes/:id", async (req, res) => {
    const providedPw = req.headers["x-admin-password"];
    if (providedPw !== ADMIN_PASSWORD) {
      return res.status(401).json({ error: "Unauthorized" });
    }

    try {
      const { id } = req.params;
      await runTransaction(db, async (t) => {
        const docRef = doc(db, "incidentes", id);
        const d = await t.get(docRef);
        if (d.exists()) {
          await updateCountersInTransaction(t, d.data(), null);
        }
        t.delete(docRef);
      });
      res.json({ success: true });
    } catch (error) {
      logErr("/api/admin/incidentes/:id DELETE", error);
      res.status(500).json({ error: (error as Error).message });
    }
  });

  // ── Admin: Mark as Duplicate ─────────────────────────────────────────────────
  app.post("/api/admin/incidentes/:id/mark-dup", async (req, res) => {
    const providedPw = req.headers["x-admin-password"];
    if (providedPw !== ADMIN_PASSWORD) return res.status(401).json({ error: "Unauthorized" });

    try {
      const { id } = req.params;
      const { parent_id, operadora_nombre, tipo } = req.body;
      const incRef = doc(db, "incidentes", id);

      await runTransaction(db, async (t) => {
        const cDup = await t.get(incRef);
        if (!cDup.exists()) throw new Error("Incidente duplicado no encontrado");

        const existingData = cDup.data();
        const mergedData = {
          ...existingData,
          estado_verificacion: "duplicado",
          es_duplicado: true,
          duplicado_de: parent_id || null,
          ...(operadora_nombre ? { compania_nombre: operadora_nombre } : {}),
          ...(tipo !== undefined ? { tipo } : {}),
        };

        await updateCountersInTransaction(t, existingData, mergedData);

        t.set(incRef, {
          estado_verificacion: "duplicado",
          es_duplicado: true,
          duplicado_de: parent_id || null,
          ...(operadora_nombre ? { compania_nombre: operadora_nombre } : {}),
          ...(tipo !== undefined ? { tipo } : {}),
          fecha_correccion: serverTimestamp(),
        }, { merge: true });
      });

      res.json({ success: true });
    } catch (error) {
      logErr("/api/admin/incidentes/:id/mark-dup", error);
      res.status(500).json({ error: (error as Error).message });
    }
  });

  // ── Admin: Find Duplicates ────────────────────────────────────────────────────
  app.get("/api/admin/duplicados", async (req, res) => {
    const providedPw = req.headers["x-admin-password"];
    if (providedPw !== ADMIN_PASSWORD) return res.status(401).json({ error: "Unauthorized" });

    try {
      const dias = parseInt((req.query.dias as string) || "30", 10);
      const cutoff = new Date();
      cutoff.setDate(cutoff.getDate() - dias);
      const cutoffStr = cutoff.toISOString().split("T")[0];

      const allIncidents: any[] = [];
      let lastDoc: any = null;
      const BATCH = 500;

      while (true) {
        const q = lastDoc
          ? query(collection(db, "incidentes"), orderBy("fecha_incidente", "desc"), startAfter(lastDoc), limit(BATCH))
          : query(collection(db, "incidentes"), orderBy("fecha_incidente", "desc"), limit(BATCH));

        const snap = await getDocs(q);
        if (snap.empty) break;
        const batch = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
        const filtered = batch.filter((inc: any) => inc.fecha_incidente >= cutoffStr);
        allIncidents.push(...filtered);
        if (batch.length < BATCH) break;
        lastDoc = snap.docs[snap.docs.length - 1];
      }

      // Deduplicate by url + short title
      const seenUrl = new Map<string, boolean>();
      const seenText = new Set<string>();
      const unique = allIncidents.filter((inc: any) => {
        const u = normalizeUrl(inc.fuente_url || "");
        if (seenUrl.has(u)) return false;
        seenUrl.set(u, true);
        const shortText = (inc.titulo_noticia || inc.fuente_url || "").toLowerCase().substring(0, 60);
        if (seenText.has(shortText)) return false;
        seenText.add(shortText);
        return true;
      });

      // Group by: fecha + company + muerte + herido
      const groups = new Map<string, any[]>();
      for (const inc of unique) {
        if (inc.estado_verificacion === "duplicado") continue;
        const key = `${inc.fecha_incidente}|${(inc.compania_nombre || "").toLowerCase()}|${inc.num_fallecidos ?? ""}|${inc.num_heridos ?? ""}`;
        groups.set(key, [...(groups.get(key) || []), inc]);
      }

      const huecos = Array.from(groups.values())
        .filter((g) => g.length >= 2)
        .sort((a, b) => (b[0].num_fallecidos || 0) - (a[0].num_fallecidos || 0))
        .map((g) => ({
          key: `${g[0].fecha_incidente} · ${g[0].compania_nombre} · ${g[0].num_fallecidos} fallecidos`,
          fecha: g[0].fecha_incidente,
          compania: g[0].compania_nombre,
          muertes: g[0].num_fallecidos,
          heridos: g[0].num_heridos,
          tipo: g[0].tipo,
          count: g.length,
          incidents: g.map((x: any) => ({
            id: x.id,
            fuente_url: x.fuente_url,
            titulo_noticia: (x.titulo_noticia || "").substring(0, 100),
            estado: x.estado_verificacion,
            placa_bus: x.placa_bus,
            image_url: x.image_url,
          })),
        }));

      res.json({ duplicados: huecos, total_analizados: unique.length, dias_busqueda: dias });
    } catch (error) {
      logErr("/api/admin/duplicados", error);
      res.status(500).json({ error: (error as Error).message });
    }
  });

  // ── Extract featured image from any article URL (Admin) ───────────────────────
  app.post("/api/admin/extract-image", async (req, res) => {
    const providedPw = req.headers["x-admin-password"];
    if (providedPw !== ADMIN_PASSWORD) return res.status(401).json({ error: "Unauthorized" });

    const { url } = req.body;
    if (!url) return res.status(400).json({ error: "URL requerida" });

    try {
      const { data: html } = await axios.get(url, {
        timeout: 20000,
        headers: { "User-Agent": "Mozilla/5.0 (compatible; ElContadorBot/1.0)", "Accept-Encoding": "identity" },
        maxRedirects: 5,
      });
      const $ = cheerio.load(html);

      let imageUrl =
        $('meta[property="og:image"]').attr("content") ??
        $('meta[name="twitter:image"]').attr("content") ??
        $('meta[name="twitter:image:src"]').attr("content") ??
        $('link[rel="image_src"]').attr("href") ??
        $('link[rel="apple-touch-icon"]').attr("href") ??
        $('img').first().attr("src") ??
        "";

      if (imageUrl && imageUrl !== "null" && imageUrl !== "undefined") {
        try { imageUrl = new URL(imageUrl, url).href; } catch { /* noop */ }
      } else {
        imageUrl = "";
      }

      let favicon = $('link[rel="icon"]').attr("href") || $('link[rel="shortcut icon"]').attr("href") || "";
      if (favicon) {
        try { favicon = new URL(favicon, url).href; } catch { /* noop */ }
      }

      const title =
        $('meta[property="og:title"]').attr("content") ??
        $('title').text() ??
        "";

      const description =
        $('meta[property="og:description"]').attr("content") ??
        $('meta[name="twitter:description"]').attr("content") ??
        "";

      res.json({
        image_url: imageUrl || undefined,
        favicon: favicon || undefined,
        title: title || undefined,
        description: description || undefined,
      });
    } catch (err) {
      logErr("/api/admin/extract-image", err);
      res.status(500).json({ error: (err as Error).message });
    }
  });

  // ── Public: Recent Verified Incidents ──────────────────────────────────────
  app.get("/api/incidentes", async (req, res) => {
    try {
      const limitNum = parseInt((req.query.limit as string) || "20", 10);
      const q = query(
        collection(db, "incidentes"),
        where("estado_verificacion", "==", "verificado"),
        orderBy("fecha_incidente", "desc"),
        limit(Math.min(limitNum, 100))
      );
      const snapshot = await getDocs(q);
      res.json(snapshot.docs.map((d) => ({ id: d.id, ...d.data() })));
    } catch (error) {
      logErr("/api/incidentes", error);
      res.status(500).json({ error: (error as Error).message });
    }
  });

  // ── Public: Submit New Report ──────────────────────────────────────
  app.post("/api/incidentes", async (req, res) => {
    const {
      fecha_incidente,
      compania_nombre,
      num_fallecidos = 0,
      num_heridos = 0,
      tipo = "otra",
      fuente_url,
      image_url,
      placa_bus,
      estado_verificacion = "no_verificado",
    } = req.body;

    if (!fuente_url || !tipo) {
      return res.status(400).json({ error: "Faltan campos obligatorios" });
    }

    try {
      const { operadoras, placas } = loadNormalizationData();
      const detected = detectOperadora(
        [placa_bus, compania_nombre].filter(Boolean).join(" "),
        operadoras,
        placas
      );

      const opId = detected.id === "no-identificada" ? null : detected.id;
      const opNombre = detected.id === "no-identificada" ? (compania_nombre || "no-identificada") : detected.nombre;

      const incidenteData: Record<string, any> = {
        fecha_incidente,
        fecha_registro: serverTimestamp(),
        compania_nombre: opNombre,
        operadora_id: opId,
        num_fallecidos: Number(num_fallecidos),
        num_heridos: Number(num_heridos),
        tipo,
        fuente_url,
        placa_bus: placa_bus || null,
        image_url: image_url || null,
        estado_verificacion,
      };

      await runTransaction(db, async (transaction) => {
        const incidenteRef = doc(collection(db, "incidentes"));
        transaction.set(incidenteRef, incidenteData);
      });

      res.json({ success: true, message: "Reporte registrado y pendiente de verificación" });
    } catch (error) {
      logErr("/api/incidentes POST", error);
      res.status(500).json({ error: (error as Error).message });
    }
  });

  // Concurrency pool helper
  async function runWithConcurrency<T, R>(
    limit: number,
    items: T[],
    fn: (item: T) => Promise<R>
  ): Promise<R[]> {
    const results: R[] = new Array(items.length);
    let index = 0;

    async function worker() {
      while (index < items.length) {
        const currentIndex = index++;
        try {
          results[currentIndex] = await fn(items[currentIndex]);
        } catch (err) {
          logErr(`runWithConcurrency worker index=${currentIndex}`, err);
        }
      }
    }

    const workers = Array.from({ length: Math.min(limit, items.length) }, worker);
    await Promise.all(workers);
    return results;
  }

  // ── Scrape directo de periódicos vía Bing News RSS (3 años) ─────────────────
  async function scrapePeriodicosBingNews(
    existingGuids: Set<string>,
    existingUrls: Set<string>
  ): Promise<Array<{ title: string; googleLink: string; guid: string; pubDateStr: string; source: string }>> {
    const candidates: Array<{ title: string; googleLink: string; guid: string; pubDateStr: string; source: string }> = [];
    logCron("📰 Iniciando recopilación Bing News RSS (3 años)…");
    try {
      const exeDir = process.cwd();
      const dataDir = path.join(exeDir, "src", "data");
      const raw = fs.readFileSync(path.join(dataDir, "fuentes.json"), "utf-8");
      const fuentes: any[] = JSON.parse(raw);
      const periodicos = fuentes.filter((f) => f.tipo === "periodico" && f.activa);

      if (periodicos.length === 0) {
        logCron("No hay periódicos activos configurados en fuentes.json.");
        return [];
      }

      // 3-year window
      const THREE_YEARS_MS = 3 * 365 * 24 * 3600 * 1000;
      const cutoffDate = new Date(Date.now() - THREE_YEARS_MS);

      const queries = [
        "(accidente OR choque OR fallecido OR siniestro) (bus OR autobus OR cooperativa OR trolebus OR metrobus) quito",
        "choque de autobus",
        "fallecidos atropellados bus",
        "volcamiento bus quito",
        "accidente de transito bus",
        "bus pierde control",
        "asalto bus quito",
        "heridos bus quito",
        "atropellado bus quito",
        "siniestro vial quito",
        "accidente transporte publico quito",
        "muerto bus quito",
        "arrollado bus ecuador",
      ];

      const BING_RSS_BASE = "https://www.bing.com/news/search";
      let totalFetched = 0;
      let totalSkipped = 0;

      for (const fuente of periodicos) {
        const dominio = fuente.url.replace(/^https?:\/\//, "").replace(/\/$/, "");
        logCron(`  📡 Dominio: ${dominio}`);

        for (const keywords of queries) {
          const searchQ = `site:${dominio} ${keywords}`;
          const rssUrl = `${BING_RSS_BASE}?q=${encodeURIComponent(searchQ)}&format=rss`;

          // Delay to be polite to Bing News RSS search page requests
          await new Promise((r) => setTimeout(r, 200));

          try {
            const { data } = await axios.get(rssUrl, {
              timeout: 25000,
              headers: {
                "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/132.0.0.0 Safari/537.36",
                "Accept": "application/rss+xml, application/xml, text/xml, */*",
                "Accept-Language": "es-EC,es;q=0.9",
              },
            });

            const $ = cheerio.load(data, { xmlMode: true });
            const items = $("item").toArray();
            let addedThisQuery = 0;

            for (const item of items) {
              const $item = $(item);
              const title = $item.find("title").text().trim();
              const pubDateStr = $item.find("pubDate").text().trim();
              const googleLink = $item.find("link").first().text().trim() ||
                                 $item.find("guid").text().trim();
              const guid = $item.find("guid").text().trim() || googleLink;

              // Date filter: skip articles older than 3 years
              if (pubDateStr) {
                const pubDate = new Date(pubDateStr);
                if (!isNaN(pubDate.getTime()) && pubDate < cutoffDate) {
                  totalSkipped++;
                  continue;
                }
              }

              // GUID-based dedup
              if (guid && existingGuids.has(guid)) {
                totalSkipped++;
                continue;
              }

              // Pre-dedup on decoded target URL if we can
              let targetUrl = googleLink;
              if (googleLink.includes("bing.com/news")) {
                try {
                  const u = new URL(googleLink);
                  const target = u.searchParams.get("url");
                  if (target) targetUrl = decodeURIComponent(target);
                } catch {}
              }
              const normUrl = normalizeUrl(targetUrl);
              if (existingUrls.has(normUrl)) {
                totalSkipped++;
                continue;
              }

              // Basic relevance filter
              const titleLower = title.toLowerCase();
              const esBus = /\b(bus|buses|buseta|autobús|trolebús|metrobús|ecovía|cooperativa|coop|transporte)\b/i.test(titleLower);
              const esAccidente = /\b(choque|accidente|siniestro|atropell|arroll|colision|fallecid|muerto|herido|volc|impacto)\b/i.test(titleLower);
              if (!esBus && !esAccidente) {
                totalSkipped++;
                continue;
              }

              candidates.push({
                title,
                googleLink,
                guid,
                pubDateStr,
                source: dominio,
              });
              addedThisQuery++;
              totalFetched++;
            }

            if (addedThisQuery > 0 || items.length > 0) {
              logCron(`    [${dominio} | "${keywords.substring(0, 35)}…"] → ${items.length} RSS, ${addedThisQuery} candidatos`);
            }
          } catch (err2: any) {
            logCron(`    [${dominio} | "${keywords.substring(0, 35)}…"] ERROR: ${err2?.message || err2}`);
          }
        }
      }

      logCron(`📰 Recopilación Bing News RSS completada: ${totalFetched} candidatos recopilados, ${totalSkipped} omitidos`);
    } catch (err) {
      logErr("scrapePeriodicosBingNews", err);
    }
    return candidates;
  }

  // ── Scrape de Redes Sociales (Nitter RSS + YouTube RSS) ─────────────────
  async function scrapeSocialMedia(
    existingGuids: Set<string>,
    existingUrls: Set<string>,
    fuentes: any[]
  ): Promise<Array<{ text: string; link: string; image_url: string; pubDate?: string; google_guid?: string }>> {
    const candidates: Array<{ text: string; link: string; image_url: string; pubDate?: string; google_guid?: string }> = [];
    const socialSources = fuentes.filter((f) => f.tipo === "social_rss" && f.activa);

    if (socialSources.length === 0) {
      logCron("📱 No hay fuentes sociales activas.");
      return [];
    }

    logCron(`📱 Iniciando scraping de ${socialSources.length} fuentes de redes sociales…`);
    let totalSocial = 0;

    for (const fuente of socialSources) {
      // --- Nitter RSS (Twitter/X) ---
      if (fuente.urls && Array.isArray(fuente.urls)) {
        const instances = fuente.nitter_instances || ["nitter.poast.org"];

        for (const searchUrl of fuente.urls) {
          let fetched = false;
          for (const instance of instances) {
            if (fetched) break;
            try {
              const url = searchUrl.replace(/nitter\.[^/]+/, instance);
              await new Promise((r) => setTimeout(r, 300)); // polite delay

              const { data } = await axios.get(url, {
                timeout: 15000,
                headers: {
                  "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36",
                  "Accept": "application/rss+xml, application/xml, text/xml, */*",
                },
              });

              const $ = cheerio.load(data, { xmlMode: true });
              const items = $("item").toArray();

              for (const item of items) {
                const $item = $(item);
                const title = $item.find("title").text().trim();
                const link = $item.find("link").first().text().trim();
                const guid = $item.find("guid").text().trim() || link;
                const pubDateStr = $item.find("pubDate").text().trim();
                const description = $item.find("description").text().replace(/<[^>]+>/g, "").trim();

                if (!title || !link) continue;
                if (guid && existingGuids.has(guid)) continue;

                const normUrl = normalizeUrl(link);
                if (existingUrls.has(normUrl)) continue;

                // Extract image from description HTML
                const descHtml = $item.find("description").text();
                const imgMatch = descHtml.match(/<img[^>]+?src=["']([^"']+)["']/i);
                const imgUrl = imgMatch ? imgMatch[1] : "";

                candidates.push({
                  text: title + " " + description,
                  link,
                  image_url: imgUrl,
                  pubDate: pubDateStr ? new Date(pubDateStr).toISOString().split("T")[0] : undefined,
                  google_guid: guid,
                });
                totalSocial++;
              }

              fetched = true;
              logCron(`  🐦 [Nitter/${instance}] ${items.length} tweets recopilados`);
            } catch (err: any) {
              logCron(`  🐦 [Nitter/${instance}] Error: ${err?.message || err}`);
              // Try next instance
            }
          }
        }
      }

      // --- YouTube RSS ---
      if (fuente.channel_id && fuente.url_template) {
        try {
          const ytUrl = fuente.url_template.replace("{channel_id}", fuente.channel_id);
          await new Promise((r) => setTimeout(r, 200));

          const { data } = await axios.get(ytUrl, {
            timeout: 15000,
            headers: {
              "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36",
              "Accept": "application/atom+xml, application/xml, text/xml, */*",
            },
          });

          const $ = cheerio.load(data, { xmlMode: true });
          const entries = $("entry").toArray();
          let ytAdded = 0;

          for (const entry of entries) {
            const $entry = $(entry);
            const title = $entry.find("title").text().trim();
            const link = $entry.find("link").attr("href") || "";
            const videoId = $entry.find("yt\\:videoId").text().trim();
            const published = $entry.find("published").text().trim();
            const description = $entry.find("media\\:description").text().trim();
            const thumbnail = $entry.find("media\\:thumbnail").attr("url") || "";

            if (!title || !link) continue;

            const guid = videoId ? `yt:${videoId}` : link;
            if (existingGuids.has(guid)) continue;

            const normUrl = normalizeUrl(link);
            if (existingUrls.has(normUrl)) continue;

            // Quick relevance check for bus/accident keywords
            const fullText = (title + " " + description).toLowerCase();
            const esBus = /\b(bus|buses|buseta|autobús|trolebús|metrobús|ecovía|cooperativa|transporte)\b/i.test(fullText);
            const esAccidente = /\b(choque|accidente|siniestro|atropell|arroll|fallecid|muerto|herido|volc)\b/i.test(fullText);
            if (!esBus && !esAccidente) continue;

            candidates.push({
              text: title + " " + description,
              link,
              image_url: thumbnail,
              pubDate: published ? new Date(published).toISOString().split("T")[0] : undefined,
              google_guid: guid,
            });
            ytAdded++;
            totalSocial++;
          }

          if (ytAdded > 0) {
            logCron(`  ▶️  [YouTube/${fuente.nombre}] ${ytAdded} videos relevantes de ${entries.length} total`);
          }
        } catch (err: any) {
          logCron(`  ▶️  [YouTube/${fuente.nombre}] Error: ${err?.message || err}`);
        }
      }
    }

    logCron(`📱 Redes sociales completadas: ${totalSocial} candidatos recopilados`);
    return candidates;
  }

  // ── Scrape de Google News RSS ────────────────────────────────────────
  async function scrapeGoogleNewsRSS(
    existingGuids: Set<string>,
    existingUrls: Set<string>,
    fuentes: any[]
  ): Promise<Array<{ text: string; link: string; image_url: string; pubDate?: string; google_guid?: string }>> {
    const candidates: Array<{ text: string; link: string; image_url: string; pubDate?: string; google_guid?: string }> = [];
    const gnSources = fuentes.filter((f) => f.tipo === "google_news_rss" && f.activa);

    if (gnSources.length === 0) return [];

    logCron("🌐 Iniciando scraping de Google News RSS…");
    let totalGN = 0;

    for (const fuente of gnSources) {
      const queries = fuente.queries || [];

      for (const q of queries) {
        try {
          const gnUrl = `https://news.google.com/rss/search?q=${encodeURIComponent(q)}&hl=es-419&gl=EC&ceid=EC:es-419`;
          await new Promise((r) => setTimeout(r, 500)); // Google is aggressive, be polite

          const { data } = await axios.get(gnUrl, {
            timeout: 20000,
            headers: {
              "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/132.0.0.0 Safari/537.36",
              "Accept": "application/rss+xml, application/xml, text/xml, */*",
              "Accept-Language": "es-EC,es;q=0.9",
            },
          });

          const $ = cheerio.load(data, { xmlMode: true });
          const items = $("item").toArray();
          let addedThisQuery = 0;

          for (const item of items) {
            const $item = $(item);
            const title = $item.find("title").text().trim();
            const link = $item.find("link").first().text().trim();
            const guid = $item.find("guid").text().trim() || link;
            const pubDateStr = $item.find("pubDate").text().trim();
            const source = $item.find("source").text().trim();

            if (!title || !link) continue;
            if (guid && existingGuids.has(guid)) continue;

            // Basic relevance filter
            const titleLower = title.toLowerCase();
            const esBus = /\b(bus|buses|buseta|autobús|trolebús|metrobús|ecovía|cooperativa|coop|transporte)\b/i.test(titleLower);
            const esAccidente = /\b(choque|accidente|siniestro|atropell|arroll|colision|fallecid|muerto|herido|volc|impacto)\b/i.test(titleLower);
            if (!esBus && !esAccidente) continue;

            candidates.push({
              text: title + (source ? ` [${source}]` : ""),
              link,
              image_url: "",
              pubDate: pubDateStr ? new Date(pubDateStr).toISOString().split("T")[0] : undefined,
              google_guid: guid,
            });
            addedThisQuery++;
            totalGN++;
          }

          if (addedThisQuery > 0) {
            logCron(`  🌐 [Google News | "${q.substring(0, 35)}…"] → ${addedThisQuery} candidatos`);
          }
        } catch (err: any) {
          logCron(`  🌐 [Google News | "${q.substring(0, 35)}…"] ERROR: ${err?.message || err}`);
        }
      }
    }

    logCron(`🌐 Google News RSS completado: ${totalGN} candidatos recopilados`);
    return candidates;
  }

  // ── Scrape de Redes Sociales (FB, TikTok, Twitter/X) vía Google News RSS ────
  // Las placas de buses y denuncias ciudadanas de accidentes se reportan en redes
  // sociales. Usamos Google News RSS con site: para buscar publicaciones indexadas.
  async function scrapeSocialSearchBing(
    existingGuids: Set<string>,
    existingUrls: Set<string>,
    fuentes: any[]
  ): Promise<Array<{ text: string; link: string; image_url: string; pubDate?: string; google_guid?: string }>> {
    const candidates: Array<{ text: string; link: string; image_url: string; pubDate?: string; google_guid?: string }> = [];
    const socialSearchSources = fuentes.filter((f) => f.tipo === "social_search" && f.activa);

    if (socialSearchSources.length === 0) return [];

    logCron(`📲 Iniciando scraping de redes sociales (FB/TikTok/X) vía Google News RSS…`);
    let totalFound = 0;

    // Dominios principales de redes sociales a buscar en Google News
    const domains = ["facebook.com", "tiktok.com", "x.com", "twitter.com"];

    for (const domain of domains) {
      // Usamos dos consultas consolidadas por dominio para maximizar cobertura sin saturar
      const queries = [
        `site:${domain} quito bus (accidente OR choque OR atropellado OR atropello OR siniestro OR placa OR fallecido OR muerto OR herido)`,
        `site:${domain} quito cooperativa (accidente OR choque OR atropellado OR atropello OR siniestro OR placa OR fallecido OR muerto OR herido OR denuncia OR imprudente)`
      ];

      for (const queryStr of queries) {
        const gnUrl = `https://news.google.com/rss/search?q=${encodeURIComponent(queryStr)}&hl=es-419&gl=EC&ceid=EC:es-419`;

        await new Promise((r) => setTimeout(r, 400)); // Delay de cortesía para Google News

        try {
          const { data } = await axios.get(gnUrl, {
            timeout: 20000,
            headers: {
              "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/132.0.0.0 Safari/537.36",
              "Accept": "application/rss+xml, application/xml, text/xml, */*",
              "Accept-Language": "es-EC,es;q=0.9",
            },
          });

          const $ = cheerio.load(data, { xmlMode: true });
          const items = $("item").toArray();
          let addedThisQuery = 0;

          for (const item of items) {
            const $item = $(item);
            const title = $item.find("title").text().trim();
            const link = $item.find("link").first().text().trim();
            const guid = $item.find("guid").text().trim() || link;
            const pubDateStr = $item.find("pubDate").text().trim();
            const description = ($item.find("description").text() || "").replace(/<[^>]+>/g, "").trim();

            if (!title || !link) continue;
            if (guid && existingGuids.has(guid)) continue;

            candidates.push({
              text: title + " " + description,
              link,
              image_url: "",
              pubDate: pubDateStr ? new Date(pubDateStr).toISOString().split("T")[0] : undefined,
              google_guid: guid,
            });
            addedThisQuery++;
            totalFound++;
          }

          if (addedThisQuery > 0) {
            logCron(`  📲 [Google News / ${domain}] → ${addedThisQuery} candidatos encontrados`);
          }
        } catch (err: any) {
          logCron(`  📲 [Google News / ${domain}] ERROR: ${err?.message || err}`);
        }
      }
    }

    logCron(`📲 Scraping de redes sociales completado: ${totalFound} candidatos recopilados`);
    return candidates;
  }

  // ── Enhanced Scraper ─────────────────────────────────────────────────────────
  const scrapeFeeds = async () => {
    const startTime = Date.now();
    const { operadoras, tipos, fuentes, placas } = loadNormalizationData();

    // Ventana de scraping: 3 años
    const CORTE_ANIOS = 3;
    const cutoffMax = new Date();
    cutoffMax.setFullYear(cutoffMax.getFullYear() - CORTE_ANIOS);
    const cutoffMaxStr = cutoffMax.toISOString().split("T")[0];

    logCron(`🕐 Ventana de scraping: últimos ${CORTE_ANIOS} años (desde ${cutoffMaxStr})`);

    // ── Pre-load existing GUIDs and URLs from Firestore for O(1) dedup ──────────
    logCron("🗄️  Cargando GUIDs y URLs existentes desde Firestore…");
    const existingGuids = new Set<string>();
    const existingUrls = new Set<string>();
    try {
      let lastDocSnap: any = null;
      const BATCH_SIZE = 500;
      while (true) {
        const batchQ = lastDocSnap
          ? query(collection(db, "incidentes"), orderBy("fecha_registro", "desc"), startAfter(lastDocSnap), limit(BATCH_SIZE))
          : query(collection(db, "incidentes"), orderBy("fecha_registro", "desc"), limit(BATCH_SIZE));
        const snap = await getDocs(batchQ);
        if (snap.empty) break;
        snap.docs.forEach((d) => {
          const dd = d.data();
          if (dd.google_guid) existingGuids.add(dd.google_guid);
          if (dd.fuente_url) existingUrls.add(normalizeUrl(dd.fuente_url));
        });
        if (snap.docs.length < BATCH_SIZE) break;
        lastDocSnap = snap.docs[snap.docs.length - 1];
      }
      logCron(`   → ${existingGuids.size} GUIDs, ${existingUrls.size} URLs cargados`);
    } catch (e) {
      logErr("Pre-load GUIDs/URLs", e);
    }

    // ── Pre-load recent incidents for semantic dedup (last 30 days) ──────────
    logCron("🗄️  Cargando incidentes recientes (30 días) para caché de deduplicación semántica…");
    const recentIncidentsCache: any[] = [];
    try {
      const thirtyDaysAgo = new Date();
      thirtyDaysAgo.setDate(thirtyDaysAgo.getDate() - 30);
      const thirtyDaysAgoStr = thirtyDaysAgo.toISOString().split("T")[0];

      const qRecent = query(
        collection(db, "incidentes"),
        where("fecha_incidente", ">=", thirtyDaysAgoStr)
      );
      const snapRecent = await getDocs(qRecent);
      snapRecent.docs.forEach((doc) => {
        recentIncidentsCache.push({ id: doc.id, ...doc.data() });
      });
      logCron(`   → ${recentIncidentsCache.length} incidentes cargados en caché`);
    } catch (e) {
      logErr("Error pre-cargando incidentes recientes", e);
    }

    // Build keyword → tipo map
    const tipoMap: Record<string, string> = {};
    tipos.forEach((t: any) => {
      t.keywords?.forEach((kw: string) => {
        tipoMap[kw.toLowerCase()] = t.id;
      });
    });
    // Always-on override
    tipos.forEach((t: any) => {
      if (t.keywords?.some((kw: string) => /fallecido|muerte|fatal/i.test(kw))) {
        tipoMap["fallecimiento"] = "muerte_siniestro";
      }
    });



    const wordToNumber: Record<string, number> = {
      un: 1, una: 1, dos: 2, tres: 3, cuatro: 4, cinco: 5,
      seis: 6, siete: 7, ocho: 8, nueve: 9, diez: 10,
      once: 11, doce: 12, trece: 13, catorce: 14, quince: 15,
    };

    const aggregatedKeywords = new Set<string>();
    tipos.forEach((t: any) => {
      t.keywords?.forEach((kw: string) => aggregatedKeywords.add(kw));
    });
    const numRegexStr =
      "(?:\\d{1,3}(?:[,.]\\d{1,2})?[kK]?|" +  // 12 / 1.5 / 2,5 / 12k
      Object.keys(wordToNumber).join("|") +
      ")";
    const PATRON_FALLECIDOS = new RegExp(
      `(?:${numRegexStr})\\s*(?:${Array.from(aggregatedKeywords).filter((k: string) => /fallecid|muert|muerte|deces|fatal/i.test(k)).join("|")}|fallecido|fallecida|fallecidos|muerto|muertos|víctima\\s*fatal|víctimas\\s*fatales|muertes?|fallec[ei]|dejan\\s*muertos?|saldo\\s*de|suman|asciende\\s*a|cifra\\s*de|reportan|registran|muertos?\\s*en|en\\s*el\\s*choque)|[a-záéíóú]+\\s+(?:muerto|fallecido|muerta|fallecida)(?:s|es)?\\s+(?:en\\s+el|por\\s+el)?\\s*(?:choque|accidente|siniestro)`,
      "i"
    );
    const PATRON_FALLECIDOS2 = /(?:fallecen|murieron|perdieron\s+la\s+vida)\s+(?:un|una|dos|tres|cuatro|cinco|seis|siete|ocho|nueve|diez|\d+)/i;
    const PATRON_HERIDOS = new RegExp(
      `(?:${numRegexStr})\\s*(?:herido|heridos|lesionado|lesionados|persona\\s*herida|personas\\s*heridas)|${numRegexStr}\\s*resultaron\\s*heridos|cifra\\s+de\\s+${numRegexStr}\\s+heridos|reportan\\s+${numRegexStr}\\s+heridos|${numRegexStr}\\s*lesionados|varios\\s*heridos|resultan\\s*heridos`,
      "i"
    );
    const PATRON_HERIDOS2 = /(?:resultan|asciende?\s+a|reportan|cifra\s+de|se\s+eleva[n]?\s+a)\s+(?:un|una|dos|tres|cuatro|cinco|seis|siete|ocho|nueve|diez|\d+)\s+heridos?/i;
    const PATRON_PLACA = /\b[A-Z]{3}-?\d{3,4}\b/g;

    const activeSources = fuentes.filter((f: any) => f.activa);
    const feedUrls = activeSources
      .filter((f: any) => f.tipo === "rss")
      .map((f: any) => f.url);

    const candidates: Array<{
      text: string;
      link: string;
      image_url: string;
      pubDate?: string;
      google_guid?: string;
    }> = [];

    // 1. Recopilar candidatos de feeds RSS directos
    if (feedUrls.length > 0) {
      logCron(`📡 Recopilando candidatos de ${feedUrls.length} feeds RSS directos…`);
      const rssPool = feedUrls.map(async (feedUrl: string) => {
        try {
          const { data } = await axios.get(feedUrl, {
            timeout: 25000,
            headers: {
              "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/125.0.0.0 Safari/537.36",
              "Accept": "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
              "Accept-Language": "es-EC,es;q=0.9,en;q=0.8",
              "Cache-Control": "no-cache",
            },
          });
          const $ = cheerio.load(data, { xmlMode: true });

          $("item").each((_i: number, item: any) => {
            const $item = $(item);

            let imgUrl =
              $item.find("enclosure").attr("url") ||
              $item.find("media\\:content").attr("url") ||
              $item.find("media\\:thumbnail").attr("url") ||
              "";

            const content =
              $item.find("content\\:encoded").text() ||
              $item.find("description").text() ||
              "";

            if (!imgUrl && content) {
              const imgMatch = content.match(/<img[^>]+?src=["']([^"']+)["']/i);
              if (imgMatch) imgUrl = imgMatch[1];
            }

            const textContent = content.replace(/<[^>]+>/g, "");
            const title = $item.find("title").text().trim();
            const pubDate = $item.find("pubDate").text().trim();
            const link = $item.find("link").first().text().trim();

            if (title && link) {
              candidates.push({
                text: title + " " + textContent,
                link,
                image_url: imgUrl,
                pubDate: pubDate ? new Date(pubDate).toISOString().split("T")[0] : undefined,
              });
            }
          });
        } catch (err) {
          logErr(`scrape feed ${feedUrl}`, err);
        }
      });
      await Promise.all(rssPool);
    }

    // 2. Recopilar candidatos de Bing News RSS
    logCron("📰 Recopilando candidatos de Bing News RSS…");
    const gnCandidates = await scrapePeriodicosBingNews(existingGuids, existingUrls);
    gnCandidates.forEach((c) => {
      candidates.push({
        text: c.title,
        link: c.googleLink,
        image_url: "",
        pubDate: c.pubDateStr ? new Date(c.pubDateStr).toISOString().split("T")[0] : undefined,
        google_guid: c.guid,
      });
    });

    // 3. Recopilar candidatos de Redes Sociales (Nitter + YouTube)
    logCron("📱 Recopilando candidatos de redes sociales…");
    const socialCandidates = await scrapeSocialMedia(existingGuids, existingUrls, fuentes);
    candidates.push(...socialCandidates);

    // 4. Recopilar candidatos de Google News RSS
    logCron("🌐 Recopilando candidatos de Google News RSS…");
    const googleNewsCandidates = await scrapeGoogleNewsRSS(existingGuids, existingUrls, fuentes);
    candidates.push(...googleNewsCandidates);

    // 5. Recopilar candidatos de Facebook/TikTok vía Bing Search
    logCron("📲 Recopilando candidatos de Facebook/TikTok…");
    const socialSearchCandidates = await scrapeSocialSearchBing(existingGuids, existingUrls, fuentes);
    candidates.push(...socialSearchCandidates);

    // 6. Deduplicar en memoria
    const dedupedCandidates = filterDuplicates(candidates);
    logCron(`📊 Cantidad de candidatos únicos recopilados: ${dedupedCandidates.length}`);

    // Helper: parse number from word or digit
    const parseNum = (match: string | undefined): number => {
      if (!match) return 0;
      const lower = match.toLowerCase().replace(/[,\.]\d+$/, "").replace(/[,\.]/g, "");
      const parsed = wordToNumber[lower] ?? parseInt(lower, 10);
      return isNaN(parsed) ? 0 : parsed;
    };

    let guardadosCount = 0;

    // 4. Procesar concurrentemente con límite = 5
    await runWithConcurrency(5, dedupedCandidates, async (item) => {
      let realUrl = item.link;

      // 4.1. Resolver redirección de Google News o extraer URL de Bing
      if (realUrl.includes("bing.com/news")) {
        try {
          const u = new URL(realUrl);
          const target = u.searchParams.get("url");
          if (target) realUrl = decodeURIComponent(target);
        } catch {}
      } else if (realUrl.includes("news.google.com")) {
        try {
          realUrl = await getArticleUrl(realUrl);
        } catch {
          // fallback al original
        }
      }

      // 4.2. Normalizar y verificar URL
      const normUrl = normalizeUrl(realUrl);
      if (existingUrls.has(normUrl)) {
        return;
      }
      
      // Reservar la URL inmediatamente para evitar procesamiento duplicado concurrente
      existingUrls.add(normUrl);

      let imageUrl = item.image_url || "";
      let articleText = item.text || "";

      const isSocial = /facebook\.com|tiktok\.com|twitter\.com|x\.com|youtube\.com|instagram\.com/i.test(realUrl);

      // 4.3. Descargar HTML del artículo
      try {
        const { data: html } = await axios.get(realUrl, {
          timeout: 15000,
          headers: {
            "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/132.0.0.0 Safari/537.36",
            "Accept": "text/html,application/xhtml+xml,application/xml;q=0.9,image/avif,image/webp,image/apng,*/*;q=0.8",
            "Accept-Language": "es-EC,es;q=0.9,en;q=0.8",
            "Cache-Control": "no-cache",
          },
          maxRedirects: 5,
          validateStatus: (s: number) => s < 500,
        });

        const $a = cheerio.load(html);

        let ogImage =
          $a('meta[property="og:image"]').attr("content") ||
          $a('meta[name="twitter:image"]').attr("content") ||
          $a('meta[name="twitter:image:src"]').attr("content") ||
          $a('link[rel="image_src"]').attr("href") ||
          $a('img').first().attr("src") ||
          "";

        if (ogImage) {
          try {
            ogImage = new URL(ogImage, realUrl).href;
          } catch {
            /* noop */
          }
          imageUrl = resolveImageUrl(ogImage);
        }

        let paragraphs: string[] = [];
        $a('p').each((_, el) => {
          const txt = $a(el).text().trim();
          if (txt.length > 20) {
            paragraphs.push(txt);
          }
        });
        const bodyText = paragraphs.join(" ");
        if (bodyText.trim().length > 100) {
          articleText = item.text + " " + bodyText.substring(0, 4000);
        }
      } catch (err) {
        if (!isSocial) {
          // En caso de error de red transitorio para periódicos tradicionales, liberar reserva y omitir
          existingUrls.delete(normUrl);
          return;
        } else {
          // Para redes sociales, usamos el texto del feed RSS que ya tenemos
          articleText = item.text;
        }
      }

      const texto = articleText || "";
      if (!texto.trim()) {
        return;
      }
      const textoLower = texto.toLowerCase();

      // 4.4. Analizar texto y detectar entidades
      const detected = detectOperadora(texto, operadoras, placas);
      const operadoraId = detected.id === "no-identificada" ? "" : detected.id;
      const operadoraNombre = detected.id === "no-identificada" ? "" : detected.nombre;

      // Extract casualties using the new mutual closest token parser
      const { fallecidos: num_fallecidos, heridos: num_heridos } = extractCasualtiesNew("", texto);

      // Detect tipo via keyword map
      let tipo = "otra";
      for (const [kw, tipoId] of Object.entries(tipoMap)) {
        if (textoLower.includes(kw)) {
          tipo = tipoId;
          break;
        }
      }

      // Override if fatalities mentioned
      if (num_fallecidos > 0) {
        tipo = "muerte_siniestro";
      }

      const mPlaca = texto.match(PATRON_PLACA);

      const esAccidenteOChoque = !!(
        num_fallecidos > 0 ||
        num_heridos > 0 ||
        /\b(choque|accidente|siniestro|atropell[óo]|arroll[óo]|embisti[óo]|colision[óo]|colisi[oó]n|fallecid|muertos?|heridos?|lesionados?|imprudencia|volc[oó]|volcamiento|impact[oó])\b/i.test(texto) ||
        mPlaca
      );
      const esBusReal = isBusIncident(texto, texto, operadoraId);
      const esQuitoLugar = isLocationQuito(texto, realUrl, texto);

      // Filters
      const pasaFiltro = esQuitoLugar && esBusReal && esAccidenteOChoque;

      if (!pasaFiltro) {
        return;
      }

      // Severity check
      const tipoInfo = tipos.find((t: any) => t.id === tipo);
      if (
        num_fallecidos === 0 &&
        num_heridos === 0 &&
        (tipoInfo?.severidad === "baja" || tipoInfo?.severidad === "media")
      ) {
        return;
      }

      // 4.5. Deduplicación Semántica en Memoria (ventana de 7 días y fusión de datos)
      const eventDate = item.pubDate || new Date().toISOString().split("T")[0];
      const opName = operadoraNombre || "no-identificada";
      const targetTime = new Date(eventDate).getTime();
      const placaBus = mPlaca ? mPlaca[0].toUpperCase() : null;
      let duplicateDoc: any = null;

      for (const cached of recentIncidentsCache) {
        let isDup = false;
        
        // Señal 1: Misma placa en los últimos 14 días
        if (placaBus && cached.placa_bus && placaBus === cached.placa_bus) {
          const cachedTime = new Date(cached.fecha_incidente).getTime();
          const diffDays = Math.abs(cachedTime - targetTime) / (1000 * 3600 * 24);
          if (diffDays <= 14) isDup = true;
        }

        // Señal 2: Mismas víctimas + misma operadora (o no-identificada) en los últimos 7 días
        if (!isDup) {
          const sameCasualties = (cached.num_fallecidos ?? 0) === num_fallecidos && (cached.num_heridos ?? 0) === num_heridos;
          const sameCompany = cached.compania_nombre === opName || cached.compania_nombre === "no-identificada" || opName === "no-identificada";
          const cachedTime = new Date(cached.fecha_incidente).getTime();
          const diffDays = Math.abs(cachedTime - targetTime) / (1000 * 3600 * 24);
          if (sameCasualties && sameCompany && diffDays <= 7) isDup = true;
        }

        // Señal 3: Similitud de título en los últimos 14 días
        if (!isDup && cached.titulo_noticia) {
          const cachedTime = new Date(cached.fecha_incidente).getTime();
          const diffDays = Math.abs(cachedTime - targetTime) / (1000 * 3600 * 24);
          if (diffDays <= 14) {
            const similarity = jaccardSimilarity(texto.substring(0, 200), cached.titulo_noticia);
            if (similarity > 0.6) isDup = true;
          }
        }

        if (isDup) {
          duplicateDoc = cached;
          break;
        }
      }

      if (duplicateDoc) {
        if (duplicateDoc.id) {
          logCron(`[FUSIÓN] Duplicado detectado. Fusionando información en incidente existente: ${duplicateDoc.id}`);
          try {
            const docRef = doc(db, "incidentes", duplicateDoc.id);
            let actualizaStats = false;

            await runTransaction(db, async (transaction) => {
              const docSnap = await transaction.get(docRef);
              if (!docSnap.exists()) return;

              const existingData = docSnap.data();
              const incomingData = {
                num_fallecidos,
                num_heridos,
                operadora_id: operadoraId || null,
                compania_nombre: opName,
                placa_bus: placaBus,
                image_url: imageUrl || null,
                fuente_url: realUrl,
                tipo,
              };

              const { merged, updates, changed } = mergeIncidents(existingData, incomingData);

              if (changed) {
                if (existingData.estado_verificacion === "verificado") {
                  await updateCountersInTransaction(transaction, existingData, merged);
                }
                transaction.set(docRef, updates, { merge: true });
                actualizaStats = true;

                // Actualizar caché local
                Object.assign(duplicateDoc, updates);
              }
            });

            if (actualizaStats) {
              logCron(`[FUSIONADO] Datos de ${realUrl.substring(0, 50)}… agregados al incidente ${duplicateDoc.id}`);
            }
          } catch (e) {
            logErr(`Error al fusionar datos en duplicado ${duplicateDoc.id}`, e);
          }
        } else {
          logCron(`[DUPLICADO SEMÁNTICO] Duplicado en lote actual sin ID asignado. Omitiendo.`);
        }
        return;
      }

      const incidenteData: Record<string, any> = {
        fecha_incidente: eventDate,
        fecha_registro: serverTimestamp(),
        compania_nombre: opName,
        operadora_id: operadoraId || null,
        num_fallecidos,
        num_heridos,
        tipo,
        fuente_url: realUrl,
        fuentes_urls: [realUrl], // Inicializar con la fuente actual
        placa_bus: placaBus,
        image_url: imageUrl || null,
        titulo_noticia: texto.split(" ").slice(0, 60).join(" "),
        estado_verificacion: "verificado", // Guardar como verificado directamente
      };
      if (item.google_guid) {
        incidenteData.google_guid = item.google_guid;
      }

      // Añadir de forma local antes de guardar para bloquear re-procesamiento concurrente inmediato
      if (item.google_guid) {
        existingGuids.add(item.google_guid);
      }

      // 4.6. Verificar contra Firestore antes de guardar (previene duplicados tras reinicio)
      try {
        const fsCheckQ = query(
          collection(db, "incidentes"),
          where("fuente_url", "==", realUrl),
          limit(1)
        );
        const fsCheckSnap = await getDocs(fsCheckQ);
        if (!fsCheckSnap.empty) {
          logCron(`[DUPLICADO FIRESTORE] URL ya existe: ${realUrl.substring(0, 60)}…`);
          return;
        }
      } catch (e) {
        logErr("Firestore dedup check failed", e);
      }

      // 4.7. Guardar en Firestore y actualizar estadísticas
      try {
        let newId = "";
        await runTransaction(db, async (transaction) => {
          const incidenteRef = doc(collection(db, "incidentes"));
          newId = incidenteRef.id;
          if (incidenteData.estado_verificacion === "verificado") {
            await updateCountersInTransaction(transaction, null, incidenteData);
          }
          transaction.set(incidenteRef, incidenteData);
        });
        guardadosCount++;
        logCron(`[GUARDADO] ${num_fallecidos}f/${num_heridos}h | ${opName} | ${tipo} | ${incidenteData.titulo_noticia.substring(0, 70)}…`);

        // Registrar en caché local con su ID correspondiente
        recentIncidentsCache.push({
          id: newId,
          fecha_incidente: eventDate,
          compania_nombre: opName,
          num_fallecidos,
          num_heridos,
          placa_bus: placaBus,
          titulo_noticia: incidenteData.titulo_noticia,
          fuentes_urls: [realUrl],
          fuente_url: realUrl,
          image_url: imageUrl || null,
          tipo,
          estado_verificacion: "verificado",
        });
      } catch (e) {
        logErr("Failed to save scraped incident", e);
        if (item.google_guid) {
          existingGuids.delete(item.google_guid);
        }
        existingUrls.delete(normUrl);
      }
    });

    const elapsed = ((Date.now() - startTime) / 1000).toFixed(1);
    logCron(`Scraping complete: ${guardadosCount} new in ${elapsed}s`);
    return guardadosCount;
  };

  // Scheduled scraping
  const runScheduledScraper = async () => {
    logCron("🌐 Scheduled scraping starting…");
    try {
      const count = await scrapeFeeds();
      logCron(`✅ Scheduled scraping done: ${count} new`);
    } catch (e) {
      logErr("Scheduled scraping failed", e);
    }
  };

  // Run immediately on startup (5s delay)
  setTimeout(runScheduledScraper, 5000);
  // Then run on schedule
  setInterval(runScheduledScraper, SCRAPER_INTERVAL_MS);

  // Manual scrape endpoint
  app.post("/api/scrape", async (_req, res) => {
    try {
      logCron("Manual scrape triggered");
      const count = await scrapeFeeds();
      res.json({ success: true, processed: count });
    } catch (error) {
      logErr("/api/scrape", error);
      res.status(500).json({ error: (error as Error).message });
    }
  });

  // Scraper stats endpoint
  app.get("/api/scraper/stats", async (_req, res) => {
    try {
      const totalSnap = await getCountFromServer(collection(db, "incidentes"));
      const verifiedSnap = await getCountFromServer(
        query(collection(db, "incidentes"), where("estado_verificacion", "==", "verificado"))
      );
      const totalInc = totalSnap.data().count;
      const verifiedInc = verifiedSnap.data().count;
      const pendingInc = totalInc - verifiedInc;
      res.json({
        total_incidentes: totalInc,
        verificados: verifiedInc,
        pendientes: pendingInc,
      });
    } catch (error) {
      logErr("/api/scraper/stats", error);
      res.status(500).json({ error: (error as Error).message });
    }
  });

  // ── Extraer imagen desde URL externa ─────────────────────────────────────────
  app.post("/api/extract-image", async (req, res) => {
    const { url } = req.body;
    if (!url) return res.status(400).json({ error: "URL requerida" });

    try {
      const { data: html } = await axios.get(url, {
        timeout: 15000,
        headers: { "User-Agent": "ElContadorBot/1.0" },
        maxRedirects: 5,
      });
      const $ = cheerio.load(html);

      // Priority: og:image → twitter:image → <img> → share-image → meta image
      let extImage =
        $('meta[property="og:image"]').attr("content") ||
        $('meta[name="twitter:image"]').attr("content") ||
        $('meta[name="twitter:image:src"]').attr("content") ||
        $('link[rel="share-image"]').attr("href") ||
        $('img').first().attr("src") ||
        "";

      if (extImage && extImage !== "null" && extImage !== "undefined") {
        try { extImage = new URL(extImage, url).href; } catch { /* keep raw */ }
      } else {
        extImage = "";
      }

       let favicon = $('link[rel="icon"]').attr("href") || $('link[rel="shortcut icon"]').attr("href") || "";
      if (favicon) {
        try { favicon = new URL(favicon, url).href; } catch { /* noop */ }
      }

      const title =
        $('meta[property="og:title"]').attr("content") ??
        $('title').text() ??
        "";

      const description =
        $('meta[property="og:description"]').attr("content") ??
        $('meta[name="twitter:description"]').attr("content") ??
        "";

      res.json({
        image_url: extImage || undefined,
        favicon: favicon || undefined,
        title: title || undefined,
        description: description || undefined,
      });
    } catch (err) {
      logErr("/api/extract-image", err);
      res.status(500).json({ error: (err as Error).message });
    }
  });

  // Service Worker & App Icons (no-op stub routes, so they 404 silently)
  // Browser doesn’t need them; just prevent 500 errors in console.

  // NOTE: CORS middleware moved to top of route definitions (after app creation)

  app.listen(API_PORT, "0.0.0.0", () => {
    logCron(`🚀 API Server running → http://localhost:${API_PORT}`);
    logCron(`🕐 Scraper interval: ${SCRAPER_INTERVAL_MS / 1000}s`);
  });
}

startServer().catch((e) => {
  console.error("Fatal:", e);
  process.exit(1);
});