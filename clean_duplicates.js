import { initializeApp } from "firebase/app";
import { getFirestore, collection, getDocs, doc, runTransaction } from "firebase/firestore";
import axios from "axios";
import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const ADMIN_PASSWORD = process.env.ADMIN_PASSWORD || "";
const API_PORT = "4000";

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

// URL Normalizer (exact match of server side)
const TRACKING_PARAMS = new Set([
  "utm_source", "utm_medium", "utm_campaign", "utm_term", "utm_content",
  "fbclid", "gclid", "dclid", "msclkid",
  "ref", "source", "ref_src", "ref_url",
  "__twitter_impression", "s", "t",
  "ncid", "ocid", "soc_src", "soc_trk",
  "_ga", "_gl", "mc_cid", "mc_eid",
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

function jaccardSimilarity(a, b) {
  if (!a || !b) return 0;
  const setA = new Set(
    a.toLowerCase().replace(/[^a-z0-9áéíóúüñ\s]/g, "").split(/\s+/).filter(Boolean)
  );
  const setB = new Set(
    b.toLowerCase().replace(/[^a-z0-9áéíóúüñ\s]/g, "").split(/\s+/).filter(Boolean)
  );
  const intersection = new Set([...setA].filter(x => setB.has(x)));
  const union = new Set([...setA, ...setB]);
  return union.size === 0 ? 0 : intersection.size / union.size;
}

async function clean() {
  console.log("Fetching all incidents from Firestore...");
  const snap = await getDocs(collection(db, "incidentes"));
  const incidents = snap.docs.map(d => ({ id: d.id, ...d.data() }));
  console.log(`Loaded ${incidents.length} incidents.`);

  // Sort by registration date to keep the oldest one
  incidents.sort((a, b) => {
    const dateA = a.fecha_registro?.seconds || 0;
    const dateB = b.fecha_registro?.seconds || 0;
    return dateA - dateB;
  });

  const keptIncidents = [];
  const toDeleteIds = [];

  for (const incoming of incidents) {
    let duplicateOf = null;
    const normIncomingUrl = normalizeUrl(incoming.fuente_url);

    for (const existing of keptIncidents) {
      const normExistingUrl = normalizeUrl(existing.fuente_url);

      // Signal 1: Identical URL
      if (normIncomingUrl && normExistingUrl && normIncomingUrl === normExistingUrl) {
        duplicateOf = existing;
        break;
      }

      // Signal 2: Same plate within 14 days
      if (incoming.placa_bus && existing.placa_bus && incoming.placa_bus === existing.placa_bus) {
        const timeDiff = Math.abs(new Date(incoming.fecha_incidente) - new Date(existing.fecha_incidente));
        const daysDiff = timeDiff / (1000 * 3600 * 24);
        if (daysDiff <= 14) {
          duplicateOf = existing;
          break;
        }
      }

      // Signal 3: Same date + same casualties + same/unknown company within 7 days
      const sameCasualties = (incoming.num_fallecidos ?? 0) === (existing.num_fallecidos ?? 0) &&
                             (incoming.num_heridos ?? 0) === (existing.num_heridos ?? 0);
      if (sameCasualties) {
        const sameCompany = incoming.compania_nombre === existing.compania_nombre ||
                            incoming.compania_nombre === "no-identificada" ||
                            existing.compania_nombre === "no-identificada";
        const timeDiff = Math.abs(new Date(incoming.fecha_incidente) - new Date(existing.fecha_incidente));
        const daysDiff = timeDiff / (1000 * 3600 * 24);
        if (sameCompany && daysDiff <= 7) {
          duplicateOf = existing;
          break;
        }
      }

      // Signal 4: Title similarity > 0.6 within 14 days
      if (incoming.titulo_noticia && existing.titulo_noticia) {
        const timeDiff = Math.abs(new Date(incoming.fecha_incidente) - new Date(existing.fecha_incidente));
        const daysDiff = timeDiff / (1000 * 3600 * 24);
        if (daysDiff <= 14) {
          const sim = jaccardSimilarity(incoming.titulo_noticia, existing.titulo_noticia);
          if (sim > 0.6) {
            duplicateOf = existing;
            break;
          }
        }
      }
    }

    if (duplicateOf) {
      console.log(`\n[DUPLICADO] Incidente ${incoming.id} es duplicado de ${duplicateOf.id}`);
      console.log(`  Entrante: ${incoming.compania_nombre} | ${incoming.num_fallecidos}F/${incoming.num_heridos}H | URL: ${incoming.fuente_url}`);
      console.log(`  Existente: ${duplicateOf.compania_nombre} | ${duplicateOf.num_fallecidos}F/${duplicateOf.num_heridos}H | URL: ${duplicateOf.fuente_url}`);
      
      // Merge information into duplicateOf
      let changed = false;
      const updates = {};

      if (incoming.num_fallecidos > duplicateOf.num_fallecidos) {
        updates.num_fallecidos = incoming.num_fallecidos;
        duplicateOf.num_fallecidos = incoming.num_fallecidos;
        changed = true;
      }
      if (incoming.num_heridos > duplicateOf.num_heridos) {
        updates.num_heridos = incoming.num_heridos;
        duplicateOf.num_heridos = incoming.num_heridos;
        changed = true;
      }
      if ((!duplicateOf.operadora_id || duplicateOf.operadora_id === "no-identificada") && incoming.operadora_id && incoming.operadora_id !== "no-identificada") {
        updates.operadora_id = incoming.operadora_id;
        updates.compania_nombre = incoming.compania_nombre;
        duplicateOf.operadora_id = incoming.operadora_id;
        duplicateOf.compania_nombre = incoming.compania_nombre;
        changed = true;
      }
      if (!duplicateOf.placa_bus && incoming.placa_bus) {
        updates.placa_bus = incoming.placa_bus;
        duplicateOf.placa_bus = incoming.placa_bus;
        changed = true;
      }
      if (!duplicateOf.image_url && incoming.image_url) {
        updates.image_url = incoming.image_url;
        duplicateOf.image_url = incoming.image_url;
        changed = true;
      }

      let existingSources = Array.isArray(duplicateOf.fuentes_urls)
        ? [...duplicateOf.fuentes_urls]
        : [duplicateOf.fuente_url].filter(Boolean);
      
      if (incoming.fuente_url && !existingSources.map(s => normalizeUrl(s)).includes(normalizeUrl(incoming.fuente_url))) {
        existingSources.push(incoming.fuente_url);
        updates.fuentes_urls = existingSources;
        duplicateOf.fuentes_urls = existingSources;
        changed = true;
      }

      if (changed) {
        console.log(`  -> Actualizando incidente original ${duplicateOf.id} con datos fusionados...`);
        try {
          await axios.put(`http://localhost:${API_PORT}/api/admin/incidentes/${duplicateOf.id}`, updates, {
            headers: { "x-admin-password": ADMIN_PASSWORD }
          });
        } catch (e) {
          console.error(`  [ERR] No se pudo actualizar el incidente ${duplicateOf.id}:`, e.message);
        }
      }

      toDeleteIds.push(incoming.id);
    } else {
      keptIncidents.push(incoming);
    }
  }

  console.log(`\nTotal incidentes a mantener: ${keptIncidents.length}`);
  console.log(`Total duplicados a eliminar: ${toDeleteIds.length}`);

  if (toDeleteIds.length === 0) {
    console.log("No se encontraron duplicados heredados en la base de datos.");
    return;
  }

  console.log("\nProcediendo a eliminar duplicados de forma transaccional...");
  for (const id of toDeleteIds) {
    try {
      console.log(`  -> Eliminando duplicado transaccionalmente: ${id}`);
      await axios.delete(`http://localhost:${API_PORT}/api/admin/incidentes/${id}`, {
        headers: { "x-admin-password": ADMIN_PASSWORD }
      });
      console.log(`     [OK] Eliminado ${id}`);
    } catch (e) {
      console.error(`     [ERR] Fallo al eliminar ${id}:`, e.message);
    }
  }

  console.log("Limpieza y actualización de estadísticas completadas con éxito.");
}

clean().then(() => console.log("\nProceso Terminado.")).catch(console.error);
