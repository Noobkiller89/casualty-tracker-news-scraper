import axios from "axios";
import * as cheerio from "cheerio";

const domains = ["elcomercio.com", "eluniverso.com", "lahora.com.ec", "primicias.ec", "planv.com.ec"];
const baseQueries = [
  "(accidente OR choque OR siniestro OR volcamiento OR atropello OR atropelló OR arrolló OR colisión OR fallecido) (bus OR autobús OR cooperativa OR trolebús OR metrobús OR ecovía OR buseta) quito",
  "choque bus quito",
  "accidente bus quito"
];

async function fetchGoogleNews() {
  let grandTotal = 0;
  const uniqueUrls = new Set();

  for (const domain of domains) {
    console.log(`\n--- Domain: ${domain} ---`);
    for (const base of baseQueries) {
      for (const year of ["2023", "2024", "2025", "2026"]) {
        const query = `site:${domain} ${base} ${year}`;
        const url = `https://news.google.com/rss/search?q=${encodeURIComponent(query)}&hl=es-419&gl=EC&ceid=EC:es-419`;
        
        try {
          await new Promise(r => setTimeout(r, 1000)); // sleep 1s
          const { data } = await axios.get(url, {
            headers: {
              "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/125.0.0.0 Safari/537.36"
            }
          });
          const $ = cheerio.load(data, { xmlMode: true });
          let count = 0;
          $("item").each((i, el) => {
            const link = $(el).find("link").text();
            if (link) {
              uniqueUrls.add(link);
              count++;
            }
          });
          console.log(`  Query: [${year}] [${base.substring(0, 30)}...] -> Found ${count} items`);
        } catch (err) {
          console.error(`  Error query [${year}] for ${domain}: ${err.message}`);
        }
      }
    }
  }

  console.log(`\nGrand Total Unique Encoded URLs Found: ${uniqueUrls.size}`);
}

fetchGoogleNews().catch(console.error);
