import { initializeApp } from "firebase/app";
import { getFirestore, collection, getDocs } from "firebase/firestore";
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

async function checkZeroCasualties() {
  console.log("Fetching incidents...");
  const snap = await getDocs(collection(db, "incidentes"));
  const incidents = snap.docs.map(d => ({ id: d.id, ...d.data() }));
  console.log(`Loaded ${incidents.length} incidents.`);

  const zeroHeridosWithKeywords = [];
  const zeroFallecidosWithKeywords = [];

  for (const inc of incidents) {
    if (inc.estado_verificacion !== "verificado") continue;

    const title = inc.titulo_noticia || "";
    const text = inc.texto || "";
    const combined = (title + " " + text).toLowerCase();

    // Check if it says 0 heridos but text has "herido/a/os/as"
    if ((inc.num_heridos === 0 || !inc.num_heridos) && /herid|lesion|afectad/.test(combined)) {
      const hasNegation = /sin heridos|no se reportan heridos|no se registraron heridos|cero heridos|ningún herido|ningun herido/i.test(combined);
      if (!hasNegation) {
        zeroHeridosWithKeywords.push({
          id: inc.id,
          title: inc.titulo_noticia,
          num_heridos: inc.num_heridos,
          num_fallecidos: inc.num_fallecidos
        });
      }
    }

    // Check if it says 0 fallecidos but text has death keywords
    if ((inc.num_fallecidos === 0 || !inc.num_fallecidos) && /fallec|muert|deces|fatal/.test(combined)) {
      const hasNegation = /sin fallecidos|no se reportan fallecidos|no hubo fallecidos|cero fallecidos|no se registran fallecidos|no se registraron fallecidos|ningún fallecido/i.test(combined);
      if (!hasNegation) {
        zeroFallecidosWithKeywords.push({
          id: inc.id,
          title: inc.titulo_noticia,
          num_heridos: inc.num_heridos,
          num_fallecidos: inc.num_fallecidos
        });
      }
    }
  }

  console.log("\n=== ZERO HERIDOS WITH INJURED KEYWORDS ===");
  console.log(`Found ${zeroHeridosWithKeywords.length} incidents:`);
  zeroHeridosWithKeywords.forEach(inc => {
    console.log(`- [${inc.id}] ${inc.title} (H: ${inc.num_heridos}, F: ${inc.num_fallecidos})`);
  });

  console.log("\n=== ZERO FALLECIDOS WITH DEATH KEYWORDS ===");
  console.log(`Found ${zeroFallecidosWithKeywords.length} incidents:`);
  zeroFallecidosWithKeywords.forEach(inc => {
    console.log(`- [${inc.id}] ${inc.title} (H: ${inc.num_heridos}, F: ${inc.num_fallecidos})`);
  });
}

checkZeroCasualties().catch(console.error);
