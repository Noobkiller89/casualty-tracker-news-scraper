import { initializeApp } from "firebase/app";
import { getFirestore, collection, getDocs, doc, runTransaction, serverTimestamp } from "firebase/firestore";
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

// Proximity-based casualty parser
const wordToNumber = {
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
const parseValue = (w) => {
  if (/^\d+$/.test(w)) return parseInt(w, 10);
  if (["un", "una", "uno"].includes(w)) return null;
  return wordToNumber[w] ?? null;
};

function extractCasualties(title, text) {
  const leadText = ((title || "") + " " + (text || "").substring(0, 500))
    .toLowerCase()
    .replace(/[,.:;()[\]?|#!\-*]/g, " "); // Replace punctuation with space
  const words = leadText.split(/\s+/).filter(Boolean);

  let heridos = 0;
  let fallecidos = 0;

  // 1. Extract all valid numbers and their word indices
  const numberCandidates = [];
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
  const keywordCandidates = [];
  for (let i = 0; i < words.length; i++) {
    const word = words[i];
    let type = null;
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
    let closestKw = null;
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
      let minNumDistance = minDistance;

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

async function runCorrection() {
  console.log("Fetching all incidents from Firestore...");
  const snap = await getDocs(collection(db, "incidentes"));
  const incidents = snap.docs.map(d => ({ id: d.id, ...d.data() }));
  console.log(`Loaded ${incidents.length} incidents.`);

  let correctedCount = 0;

  for (const inc of incidents) {
    if (inc.estado_verificacion !== "verificado") continue;

    const parsed = extractCasualties(inc.titulo_noticia, inc.texto);

    if (parsed.fallecidos !== inc.num_fallecidos || parsed.heridos !== inc.num_heridos) {
      console.log(`\n[CORRECTION] Incident: ${inc.id}`);
      console.log(`  Title: ${inc.titulo_noticia}`);
      console.log(`  Before: ${inc.num_fallecidos}F / ${inc.num_heridos}H`);
      console.log(`  After:  ${parsed.fallecidos}F / ${parsed.heridos}H`);

      const docRef = doc(db, "incidentes", inc.id);
      
      const oldFallecidos = Number(inc.num_fallecidos ?? 0);
      const oldHeridos = Number(inc.num_heridos ?? 0);
      const oldCompany = inc.compania_nombre || "";

      const newFallecidos = Number(parsed.fallecidos ?? 0);
      const newHeridos = Number(parsed.heridos ?? 0);

      const isNoIdentificada = (name) => {
        const norm = (name || "").toLowerCase().trim();
        return !norm || norm === "no-identificada" || norm === "bus no identificado" || norm === "no-identificado";
      };

      const dm = newFallecidos - oldFallecidos;
      const dh = newHeridos - oldHeridos;
      
      const companyId = !isNoIdentificada(oldCompany) ? oldCompany.toLowerCase().replace(/\s+/g, "-") : null;

      try {
        await runTransaction(db, async (transaction) => {
          // --- READ PHASE ---
          const statsRef = doc(db, "stats", "global");
          const statsSnap = await transaction.get(statsRef);

          let compSnap = null;
          let compRef = null;
          if (companyId) {
            compRef = doc(db, "companias", companyId);
            compSnap = await transaction.get(compRef);
          }

          // --- WRITE PHASE ---
          // 1. Update Incident
          transaction.update(docRef, {
            num_fallecidos: parsed.fallecidos,
            num_heridos: parsed.heridos
          });

          // 2. Update Stats
          if (dm !== 0 || dh !== 0) {
            const currentStats = statsSnap.exists() ? statsSnap.data() : { total_muertes: 0, total_heridos: 0, total_incidentes: 0 };
            transaction.set(statsRef, {
              total_muertes: Math.max(0, (currentStats.total_muertes || 0) + dm),
              total_heridos: Math.max(0, (currentStats.total_heridos || 0) + dh),
              ultima_actualizacion: serverTimestamp()
            }, { merge: true });
          }

          // 3. Update Company stats
          if (compRef && (dm !== 0 || dh !== 0)) {
            const currentComp = compSnap.exists() ? compSnap.data() : { nombre: oldCompany, contador_muertes: 0, contador_heridos: 0, contador_incidentes: 0 };
            transaction.set(compRef, {
              nombre: oldCompany,
              contador_muertes: Math.max(0, (currentComp.contador_muertes || 0) + dm),
              contador_heridos: Math.max(0, (currentComp.contador_heridos || 0) + dh),
            }, { merge: true });
          }
        });

        correctedCount++;
      } catch (err) {
        console.error(`  Failed to run correction transaction for ${inc.id}:`, err.message);
      }
    }
  }

  console.log(`\nFinished! Corrected ${correctedCount} incidents.`);
}

runCorrection().catch(console.error);
