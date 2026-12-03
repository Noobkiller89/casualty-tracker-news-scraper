import { initializeApp } from "firebase/app";
import { getFirestore, collection, getDocs, doc, runTransaction } from "firebase/firestore";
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

async function cleanPlaceholderImages() {
  console.log("Fetching all incidents from Firestore...");
  const snap = await getDocs(collection(db, "incidentes"));
  const incidents = snap.docs.map(d => ({ id: d.id, ...d.data() }));
  console.log(`Loaded ${incidents.length} incidents.`);

  let updatedCount = 0;

  for (const inc of incidents) {
    if (!inc.image_url) continue;

    const lower = inc.image_url.toLowerCase();
    const isPlaceholder = 
      lower.includes("abs.twimg.com/emoji") ||
      lower.includes("static.facebook.com/images/logos") ||
      lower.includes("facebook.com/rsrc.php") ||
      lower.includes("facebook.com/images/emoji") ||
      (lower.includes("logo") && (lower.endsWith(".png") || lower.endsWith(".svg") || lower.endsWith(".jpg") || lower.endsWith(".jpeg") || lower.endsWith(".webp"))) ||
      lower.includes("favicon") ||
      lower.includes("default_profile") ||
      lower.endsWith(".ico");

    if (isPlaceholder) {
      console.log(`Cleaning placeholder image from incident ${inc.id}: ${inc.image_url}`);
      const docRef = doc(db, "incidentes", inc.id);

      await runTransaction(db, async (transaction) => {
        transaction.update(docRef, { image_url: null });
      });

      updatedCount++;
    }
  }

  console.log(`\nSuccessfully cleaned placeholder images from ${updatedCount} incidents.`);
}

cleanPlaceholderImages()
  .then(() => console.log("Done."))
  .catch(console.error);
