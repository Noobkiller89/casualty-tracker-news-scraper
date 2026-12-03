import { initializeApp } from "firebase/app";
import { getFirestore, collection, getDocs, doc, deleteDoc } from "firebase/firestore";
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

async function inspectAndClean() {
  const snap = await getDocs(collection(db, "incidentes"));
  const incidents = snap.docs.map(d => ({ id: d.id, ...d.data() }));
  console.log(`Found ${incidents.length} incidents.`);
  
  for (const inc of incidents) {
    console.log(`- ${inc.id}: ${inc.compania_nombre} | ${inc.num_fallecidos} F | ${inc.num_heridos} H | URL: ${inc.fuente_url} | Estado: ${inc.estado_verificacion}`);
    console.log(`  -> Deleting incident: ${inc.id}`);
    await deleteDoc(doc(db, "incidentes", inc.id));
  }
  
  const compSnap = await getDocs(collection(db, "companias"));
  for (const comp of compSnap.docs) {
    console.log(`  -> Deleting compania: ${comp.id}`);
    await deleteDoc(doc(db, "companias", comp.id));
  }
  
  const statsSnap = await getDocs(collection(db, "stats"));
  for (const st of statsSnap.docs) {
    console.log(`  -> Deleting stats: ${st.id}`);
    await deleteDoc(doc(db, "stats", st.id));
  }
  
  console.log("Database wiped clean.");
}

inspectAndClean().then(() => console.log("Done.")).catch(console.error);
