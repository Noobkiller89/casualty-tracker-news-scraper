import { initializeApp } from "firebase/app";
import { getFirestore, collection, getDocs, query, where } from "firebase/firestore";
import axios from "axios";
import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

let config = {};
try {
  config = JSON.parse(fs.readFileSync(path.join(__dirname, "firebase-applet-config.json"), "utf-8"));
} catch (e) {
  console.error("Config error", e);
}

const app = initializeApp(config);
const db = getFirestore(app, config.firestoreDatabaseId);

async function verifyAll() {
  const q = query(collection(db, "incidentes"), where("estado_verificacion", "==", "no_verificado"));
  const snap = await getDocs(q);
  console.log(`Found ${snap.docs.length} unverified incidents. Verifying them...`);
  
  for (const doc of snap.docs) {
    try {
      await axios.put(`http://localhost:7001/api/admin/incidentes/${doc.id}`, {
        estado_verificacion: "verificado",
        // The API automatically adds the victims to stats when transitioning to verificado
      }, {
        headers: { "x-admin-password": "<your-own-password>" }
      });
      console.log(`Verified ${doc.id}`);
    } catch (e) {
      console.error(`Failed to verify ${doc.id}`, e.message);
    }
  }
}

verifyAll().then(() => console.log("Done")).catch(console.error);
