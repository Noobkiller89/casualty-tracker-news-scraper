import { initializeApp } from "firebase/app";
import { getFirestore, collection, doc, getDoc, getDocs, query, where, runTransaction, serverTimestamp } from "firebase/firestore";
import axios from "axios";
import * as cheerio from "cheerio";
import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

let config = {};
try {
  const configFile = path.join(__dirname, "firebase-applet-config.json");
  if (fs.existsSync(configFile)) {
    config = JSON.parse(fs.readFileSync(configFile, "utf-8"));
  }
} catch (e) {
  console.error("Error reading config", e);
}

const firebaseApp = initializeApp(config);
const db = getFirestore(firebaseApp, config.firestoreDatabaseId);

const SECTORES_QUITO = /\b(quito|quitumbe|carcelén|carcelen|carapungo|cumbay[aá]|tumbaco|conocoto|sangolqu[ií]|guaman[ií]|chillogallo|los chillos|mitad del mundo|calder[oó]n|el ejido|la mar[ií]n|solanda|la ecuatoriana|guayllabamba|nay[oó]n|puembo|pifo|yaruqu[ií]|el quinche|tababela|calacal[ií]|nono|pacto|gualea|nanegalito|nanegal|chimbacalle|la floresta|guapulo|gu[aá]pulo|la magdalena|san bartolo|el recreo|villa flora|el condado|cotocollao|ponceano|jipijapa|el bat[aá]n|la carolina|la mariscal|san juan|el tejar|san roque|panecillo|centro hist[oó]rico|san blas|la tola|san marcos|la recoleta|loma grande|la vicentina|chilibulo|el calzado|menas|lucha de los pobres|sim[oó]n bol[ií]var|mariscal sucre|ruta viva|rumi[nñ]ahui|autopista al[oó]ag|v[ií]a al[oó]ag|av\.\s+am[eé]rica|av\.\s+patria|10 de agosto|maldonado|panamericana norte|panamericana sur|av\.\s+col[oó]n|interoce[aá]nica)\b/i;

const REGEX_FUERA = /\b(en|vía|via|cantón|canton|provincia de|sector|sector de)\s+(?:la\s+)?(guayaquil|cuenca|loja|riobamba|ambato|ibarra|manta|portoviejo|esmeraldas|machala|quevedo|santo domingo|babahoyo|tulcán|tulcan|latacunga|guaranda|salinas|tena|puyo|macas|zamora|coca|lago agrio|santa elena|licán|lican|guamote|saraguro|flavio alfaro|pedro vicente maldonado|pedro carbo|daule|milagro|durán|duran|colta|alausí|alausi|chone|quinindé|quininde|bahía|bahia|salcedo|azuay|chimborazo|manabí|manabi|guayas|tungurahua|cotopaxi|imbabura|carchi|el oro|los ríos|los rios|esmeraldas|pastaza|napo|sucumbíos|sucumbios|morona|zamora|orellana|bolívar|bolivar|cañar|canar|santa elena|el durazno|durazno loma|catamayo|molleturo|azuay|chimborazo|cañar|loja|el oro|guayas|manabi|los rios)\b/i;

function isLocationQuito(title, url, text) {
  const fullText = `${title || ""} ${url || ""} ${text || ""}`.toLowerCase();
  
  if (!SECTORES_QUITO.test(fullText)) {
    return false;
  }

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

function isBusIncident(title, text, operadoraId) {
  const fullText = `${title || ""} ${text || ""}`.toLowerCase();
  const esBus = /\b(bus|buses|buseta|busetas|autobús|autobus|trolebús|trolebus|metrobús|metrobus|ecovía|ecovia|cooperativa|coop|transporte(?: publico| público| urbano| interprovincial))\b/i.test(fullText);
  const hasOp = operadoraId && operadoraId !== "no-identificada";
  return esBus || hasOp;
}

// URL Normalizer
const TRACKING_PARAMS = new Set([
  "utm_source", "utm_medium", "utm_campaign", "utm_term", "utm_content",
  "fbclid", "gclid", "dclid", "msclkid",
  "ref", "source", "ref_src", "ref_url",
  "__twitter_impression", "s", "t",
]);

function normalizeUrl(url) {
  if (!url) return "";
  try {
    const u = new URL(url);
    const scheme = u.protocol === "https:" || u.protocol === "http:" ? u.protocol : "https:";
    const hostname = u.hostname.toLowerCase().replace(/^www\./, "");
    const path = u.pathname.replace(/\/+$/, "");
    const params = new URLSearchParams(u.search);
    const cleanParams = [];
    params.forEach((value, key) => {
      if (!TRACKING_PARAMS.has(key.toLowerCase()) && !key.toLowerCase().startsWith("utm_")) {
        cleanParams.push(`${key}=${value}`);
      }
    });
    cleanParams.sort();
    const search = cleanParams.length > 0 ? "?" + cleanParams.join("&") : "";
    return `${scheme}//${hostname}${path}${search}`.toLowerCase();
  } catch {
    return url.toLowerCase();
  }
}

// Google News URL decoding
async function getArticleUrl(googleRssUrl) {
  try {
    const response = await axios.get(googleRssUrl, {
      timeout: 10000,
      headers: {
        "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/132.0.0.0 Safari/537.36",
      },
    });
    const $ = cheerio.load(response.data);
    const data = $('c-wiz[data-p]').attr('data-p');
    if (!data) return googleRssUrl;
    const obj = JSON.parse(data.replace('%.@.', '["garturlreq",'));
    const payload = new URLSearchParams();
    payload.append("f.req", JSON.stringify([[
      ['Fbv4je', JSON.stringify([...obj.slice(0, -6), ...obj.slice(-2)]), 'null', 'generic']
    ]]));
    const postResponse = await axios.post(
      'https://news.google.com/_/DotsSplashUi/data/batchexecute',
      payload,
      {
        timeout: 10000,
        headers: {
          'Content-Type': 'application/x-www-form-urlencoded;charset=UTF-8',
          'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/132.0.0.0 Safari/537.36',
        },
      }
    );
    const cleanData = postResponse.data.replace(")]}'\n", "");
    const parsedData = JSON.parse(cleanData);
    const arrayString = parsedData[0][2];
    return JSON.parse(arrayString)[1] || googleRssUrl;
  } catch {
    return googleRssUrl;
  }
}

// Normalization JSONs loading
let operadoras = [], tipos = [], placas = [];
try {
  const dataDir = path.join(__dirname, "src", "data");
  operadoras = JSON.parse(fs.readFileSync(path.join(dataDir, "operadoras.json"), "utf-8"));
  tipos = JSON.parse(fs.readFileSync(path.join(dataDir, "tipos-incidente.json"), "utf-8"));
  placas = JSON.parse(fs.readFileSync(path.join(dataDir, "placas-conocidas.json"), "utf-8"));
} catch (e) {
  console.error("Could not load local data files", e);
}

function detectOperadora(texto) {
  const textoLower = texto.toLowerCase();
  const PATRON_PLACA = /\b[A-Z]{3}-?\d{3,4}\b/g;
  const mPlaca = texto.match(PATRON_PLACA);
  if (mPlaca) {
    const placaNorm = mPlaca[0].toUpperCase().replace("-", "");
    const foundPlaca = placas.find(p => p.placa && p.placa.toUpperCase().replace("-", "") === placaNorm);
    if (foundPlaca) {
      const matchedOp = operadoras.find(op => op.id === foundPlaca.operadora_id);
      if (matchedOp) return { id: matchedOp.id, nombre: matchedOp.nombre };
    }
  }

  const prefixes = ["cooperativa", "coop", "coop.", "operadora", "empresa", "transporte", "transportes", "bus de la cooperativa", "bus de", "unidad de", "conductor de"];
  for (const op of operadoras) {
    if (op.id === "no-identificada") continue;
    const names = [op.nombre.toLowerCase(), ...(op.alias || []).map(a => a.toLowerCase())];
    for (const name of names) {
      for (const prefix of prefixes) {
        const regex = new RegExp(`\\b${prefix}\\s+(?:de\\s+)?(?:la\\s+)?(?:transporte\\s+)?${name}\\b`, "i");
        if (regex.test(textoLower)) {
          return { id: op.id, nombre: op.nombre };
        }
      }
    }
  }

  for (const op of operadoras) {
    if (["pichincha", "latina", "san-francisco", "alborada", "no-identificada"].includes(op.id)) continue;
    const names = [op.nombre.toLowerCase(), ...(op.alias || []).map(a => a.toLowerCase())];
    for (const name of names) {
      if (name.length > 3 && new RegExp(`\\b${name}\\b`, "i").test(textoLower)) {
        return { id: op.id, nombre: op.nombre };
      }
    }
  }

  const systems = [
    { id: "trolebus", nombre: "Trolebús", keywords: ["trolebús", "trolebus", "\\btrole\\b"] },
    { id: "ecovia", nombre: "Ecovía", keywords: ["ecovía", "ecovia"] },
    { id: "metrobus", nombre: "Metrobús", keywords: ["metrobús", "metrobus"] }
  ];
  for (const sys of systems) {
    for (const kw of sys.keywords) {
      if (new RegExp(kw, "i").test(textoLower)) return { id: sys.id, nombre: sys.nombre };
    }
  }

  return { id: "no-identificada", nombre: "Bus No Identificado" };
}

// Transactional stats updater
async function updateCounters(transaction, oldData, newData) {
  const wasVerified = oldData && oldData.estado_verificacion === "verificado";
  const isVerified = newData && newData.estado_verificacion === "verificado";

  const oldFallecidos = Number(oldData?.num_fallecidos ?? 0);
  const oldHeridos = Number(oldData?.num_heridos ?? 0);
  const oldCompany = oldData?.compania_nombre || "";

  const newFallecidos = Number(newData?.num_fallecidos ?? 0);
  const newHeridos = Number(newData?.num_heridos ?? 0);
  const newCompany = newData?.compania_nombre || "";

  const isNoIdentificada = (name) => {
    const norm = (name || "").toLowerCase().trim();
    return !norm || norm === "no-identificada" || norm === "bus no identificado" || norm === "no-identificado";
  };

  let dm = 0, dh = 0, di = 0;
  const companyDeltas = {};

  const addCompanyDelta = (id, name, m, h, i) => {
    if (!companyDeltas[id]) companyDeltas[id] = { nombre: name, dm: 0, dh: 0, di: 0 };
    companyDeltas[id].dm += m;
    companyDeltas[id].dh += h;
    companyDeltas[id].di += i;
  };

  if (wasVerified && !isVerified) {
    dm -= oldFallecidos;
    dh -= oldHeridos;
    di -= 1;
    if (!isNoIdentificada(oldCompany)) {
      addCompanyDelta(oldCompany.toLowerCase().replace(/\s+/g, "-"), oldCompany, -oldFallecidos, -oldHeridos, -1);
    }
  } else if (!wasVerified && isVerified) {
    dm += newFallecidos;
    dh += newHeridos;
    di += 1;
    if (!isNoIdentificada(newCompany)) {
      addCompanyDelta(newCompany.toLowerCase().replace(/\s+/g, "-"), newCompany, newFallecidos, newHeridos, 1);
    }
  } else if (wasVerified && isVerified) {
    dm += (newFallecidos - oldFallecidos);
    dh += (newHeridos - oldHeridos);
    if (oldCompany === newCompany) {
      if (!isNoIdentificada(newCompany)) {
        addCompanyDelta(newCompany.toLowerCase().replace(/\s+/g, "-"), newCompany, newFallecidos - oldFallecidos, newHeridos - oldHeridos, 0);
      }
    } else {
      if (!isNoIdentificada(oldCompany)) {
        addCompanyDelta(oldCompany.toLowerCase().replace(/\s+/g, "-"), oldCompany, -oldFallecidos, -oldHeridos, -1);
      }
      if (!isNoIdentificada(newCompany)) {
        addCompanyDelta(newCompany.toLowerCase().replace(/\s+/g, "-"), newCompany, newFallecidos, newHeridos, 1);
      }
    }
  }

  if (dm !== 0 || dh !== 0 || di !== 0) {
    const statsRef = doc(db, "stats", "global");
    const statsSnap = await transaction.get(statsRef);
    const current = statsSnap.exists() ? statsSnap.data() : { total_muertes: 0, total_heridos: 0, total_incidentes: 0 };
    transaction.set(statsRef, {
      total_muertes: Math.max(0, (current.total_muertes || 0) + dm),
      total_heridos: Math.max(0, (current.total_heridos || 0) + dh),
      total_incidentes: Math.max(0, (current.total_incidentes || 0) + di),
      ultima_actualizacion: serverTimestamp(),
    }, { merge: true });
  }

  for (const [compId, delta] of Object.entries(companyDeltas)) {
    if (delta.dm === 0 && delta.dh === 0 && delta.di === 0) continue;
    const compRef = doc(db, "companias", compId);
    const compSnap = await transaction.get(compRef);
    const currentComp = compSnap.exists() ? compSnap.data() : { nombre: delta.nombre, contador_muertes: 0, contador_heridos: 0, contador_incidentes: 0 };
    transaction.set(compRef, {
      nombre: delta.nombre,
      contador_muertes: Math.max(0, (currentComp.contador_muertes || 0) + delta.dm),
      contador_heridos: Math.max(0, (currentComp.contador_heridos || 0) + delta.dh),
      contador_incidentes: Math.max(0, (currentComp.contador_incidentes || 0) + delta.di),
    }, { merge: true });
  }
}

// Scraper logic
const domains = ["elcomercio.com", "eluniverso.com", "lahora.com.ec", "primicias.ec", "extra.ec", "expreso.ec", "teleamazonas.com", "ecuavisa.com"];
const queries = [
  "(accidente OR choque OR siniestro OR volcamiento OR atropello OR atropelló) (bus OR autobús OR cooperativa OR buseta) quito",
  "atropellado bus quito",
  "accidente cooperativa quito"
];

async function deepScrape() {
  console.log("Loading existing URLs from Firestore to avoid duplicates...");
  const snap = await getDocs(collection(db, "incidentes"));
  const existingUrls = new Set(snap.docs.map(d => normalizeUrl(d.data().fuente_url)));
  console.log(`Loaded ${existingUrls.size} existing URLs.`);

  const candidates = [];

  for (const domain of domains) {
    console.log(`\nGathering RSS feeds for: ${domain}`);
    for (const q of queries) {
      for (const year of ["2023", "2024", "2025", "2026"]) {
        const fullQ = `site:${domain} ${q} ${year}`;
        const gnUrl = `https://news.google.com/rss/search?q=${encodeURIComponent(fullQ)}&hl=es-419&gl=EC&ceid=EC:es-419`;

        try {
          await new Promise(r => setTimeout(r, 600)); // polite delay
          const { data } = await axios.get(gnUrl, {
            headers: { "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36" }
          });
          const $ = cheerio.load(data, { xmlMode: true });
          $("item").each((i, el) => {
            const title = $(el).find("title").text().trim();
            const link = $(el).find("link").text().trim();
            const pubDate = $(el).find("pubDate").text().trim();
            if (title && link) {
              candidates.push({ title, googleLink: link, pubDate, domain });
            }
          });
        } catch (err) {
          console.error(`  Error querying RSS for ${domain} (${year}):`, err.message);
        }
      }
    }
  }

  // Deduplicate candidates list
  const uniqueCandidates = [];
  const seenGoogleLinks = new Set();
  candidates.forEach(c => {
    if (!seenGoogleLinks.has(c.googleLink)) {
      seenGoogleLinks.add(c.googleLink);
      uniqueCandidates.push(c);
    }
  });

  console.log(`\nFound ${uniqueCandidates.length} total raw candidates. Processing...`);

  let processedCount = 0;
  let savedCount = 0;

  for (const item of uniqueCandidates) {
    try {
      processedCount++;
      if (processedCount % 10 === 0) {
        console.log(`Processed ${processedCount}/${uniqueCandidates.length} candidates...`);
      }

      // 1. Resolve redirect URL
      const realUrl = await getArticleUrl(item.googleLink);
      const normUrl = normalizeUrl(realUrl);

      if (existingUrls.has(normUrl)) {
        continue; // Already processed
      }
      existingUrls.add(normUrl);

      // 2. Fetch full HTML content
      let text = item.title;
      let imageUrl = "";

      try {
        await new Promise(r => setTimeout(r, 500));
        const { data: html } = await axios.get(realUrl, {
          timeout: 10000,
          headers: {
            "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/132.0.0.0 Safari/537.36"
          }
        });
        const $a = cheerio.load(html);
        let paragraphs = [];
        $a('p').each((_, el) => {
          const t = $a(el).text().trim();
          if (t.length > 20) paragraphs.push(t);
        });
        text = item.title + " " + paragraphs.join(" ");

        let ogImage =
          $a('meta[property="og:image"]').attr("content") ||
          $a('meta[name="twitter:image"]').attr("content") ||
          "";
        
        if (ogImage && !ogImage.includes("abs.twimg.com/emoji") && !ogImage.includes("facebook_2x.png")) {
          imageUrl = ogImage;
        }
      } catch {
        // Fallback to title text
      }

      // 3. Apply location & bus verification
      const isQuito = isLocationQuito(item.title, realUrl, text);
      const isBus = isBusIncident(item.title, text, null);

      if (!isQuito || !isBus) {
        continue;
      }

      // 4. Extract entities
      const opResult = detectOperadora(text);
      const opName = opResult.nombre;
      const opId = opResult.id === "no-identificada" ? null : opResult.id;

      // Extract casualties (simple parser matching server)
      const wordToNumber = { un: 1, una: 1, dos: 2, tres: 3, cuatro: 4, cinco: 5, seis: 6, siete: 7, ocho: 8, nueve: 9, diez: 10 };
      const extractNum = (pattern, fullText) => {
        const m = fullText.match(pattern);
        if (!m) return 0;
        const numRegex = /\b(\d+|un|una|dos|tres|cuatro|cinco|seis|siete|ocho|nueve|diez)\b/i;
        const match = m[0].match(numRegex);
        if (!match) return 0;
        const val = match[1].toLowerCase();
        return wordToNumber[val] ?? parseInt(val, 10) ?? 0;
      };

      const PATRON_FALLECIDOS = /(?:\d+|un|una|dos|tres|cuatro|cinco|seis|siete|ocho|nueve|diez)\s*(?:fallecido|fallecida|fallecidos|muerto|muertos|víctima|víctimas|muerte|muertes)/i;
      const PATRON_HERIDOS = /(?:\d+|un|una|dos|tres|cuatro|cinco|seis|siete|ocho|nueve|diez)\s*(?:herido|heridos|lesionado|lesionados|persona|personas heridos)/i;
      const PATRON_PLACA = /\b[A-Z]{3}-?\d{3,4}\b/g;

      const num_fallecidos = extractNum(PATRON_FALLECIDOS, text) || (text.toLowerCase().includes("muere") || text.toLowerCase().includes("fallece") ? 1 : 0);
      const num_heridos = extractNum(PATRON_HERIDOS, text);
      const mPlaca = text.match(PATRON_PLACA);
      const placa_bus = mPlaca ? mPlaca[0].toUpperCase() : null;

      const eventDate = item.pubDate ? new Date(item.pubDate).toISOString().split("T")[0] : new Date().toISOString().split("T")[0];

      const docData = {
        fecha_incidente: eventDate,
        fecha_registro: serverTimestamp(),
        compania_nombre: opName,
        operadora_id: opId,
        num_fallecidos,
        num_heridos,
        tipo: num_fallecidos > 0 ? "muerte_siniestro" : "choque",
        fuente_url: realUrl,
        fuentes_urls: [realUrl],
        placa_bus,
        image_url: imageUrl || null,
        titulo_noticia: item.title.split(" ").slice(0, 50).join(" "),
        estado_verificacion: "verificado"
      };

      // 5. Transactional insert to Firestore
      console.log(`[SAVE] Quito: ${isQuito} | Bus: ${isBus} | ${num_fallecidos}F/${num_heridos}H | Op: ${opName} | ${item.title.substring(0, 60)}...`);
      await runTransaction(db, async (t) => {
        const newDocRef = doc(collection(db, "incidentes"));
        await updateCounters(t, null, docData);
        t.set(newDocRef, docData);
      });
      savedCount++;

    } catch (err) {
      console.error("  Error processing candidate:", err.message);
    }
  }

  console.log(`\nHistorical deep scrape complete! Processed ${processedCount} URLs, saved ${savedCount} new verified incidents.`);
}

deepScrape().catch(console.error);
