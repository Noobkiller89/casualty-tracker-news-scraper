import axios from "axios";
import * as cheerio from "cheerio";
import { readFileSync } from "fs";
import { join, dirname } from "path";
import { fileURLToPath } from "url";

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);

function logCron(message) {
  const ts = new Date().toLocaleTimeString("es-EC");
  console.log(`[${ts}] 🕐 ${message}`);
}

function logErr(message, err) {
  console.error(`[ERR] ${message}:`, err instanceof Error ? err.message : err);
}

function resolveImageUrl(url) {
  if (!url) return "";
  try {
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

async function scrapePeriodicosGoogleNews(textsToProcess) {
  logCron("📰 Iniciando scraping de periódicos nacionales…");
  try {
    console.error("[PERIODICOS_DEBUG] Iniciando scrapePeriodicosGoogleNews");
    console.error("[PERIODICOS_DEBUG] cwd:", process.cwd());
    const exeDir = process.cwd();
    const dataDir = join(exeDir, "src", "data");
    console.error("[PERIODICOS_DEBUG] dataDir:", dataDir);
    console.error("[PERIODICOS_DEBUG] __dirname:", __dirname);
    logCron(`[DEBUG] Leyendo fuentes.json desde: ${dataDir}`);
    const raw = readFileSync(join(dataDir, "fuentes.json"), "utf-8");
    logCron(`[DEBUG] fuentes.json tamaño: ${raw.length} bytes`);
    const fuentes = JSON.parse(raw);
    logCron(`[DEBUG] fuentes JSON parseadas: ${fuentes.length} items`);
    const periodicos = fuentes.filter(f => f.tipo === "periodico" && f.activa);
    logCron(`[DEBUG] periódicos encontrados: ${periodicos.length}`);

    if (periodicos.length === 0) {
      logCron("No hay periódicos activos configurados en fuentes.json.");
      return;
    }

    const baseUrl = "https://www.bing.com/news/search";
    // Queries variadas para capturar más tipos de noticias
    const queries = [
      "(accidente OR choque OR fallecido OR siniestro) (bus OR autobus OR cooperativa OR trolebus OR metrobus) quito",
      "choque de autobus",
      "fallecidos atropellados bus",
      "volcamiento bus quito",
      "accidente de transito bus",
      "bus pierde control",
      "asalto bus quito",
      "heridos bus quito",
    ];

    let totalExtraidos = 0;

    for (const fuente of periodicos) {
      const dominio = fuente.url;

      for (const keywords of queries) {
        const query = `site:${dominio} ${keywords}`;
        const rssUrl = `${baseUrl}?q=${encodeURIComponent(query)}&format=rss`;

        let itemsEnEstaQuery = 0; // Moved outside try block
        try {
          const { data } = await axios.get(rssUrl, {
            timeout: 25000,
            headers: {
              "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/125.0.0.0 Safari/537.36",
              "Accept": "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
              "Accept-Language": "es-EC,es;q=0.9,en;q=0.8",
            },
          });

          const $ = cheerio.load(data, { xmlMode: true });

          $("item").each((_i, item) => {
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

            const descriptionLimpio = content.replace(/<[^>]+>/g, "");
            const title = $item.find("title").text().trim();
            const pubDate = $item.find("pubDate").text();
            const link = $item.find("link").first().text().trim();

            // Filtrar al menos una keyword de bus + accidente para reducir ruido
            const textoAnalysis = (title + " " + descriptionLimpio).toLowerCase();
            const esBus = /\b(bus|buses|buseta|busetas|autobús|trolebús|metrobús|ecovía|cooperativa|coop|transporte)\b/i.test(textoAnalysis);
            const esAccidente = /\b(choque|accidente|siniestro|atropell|arroll|colision|fallecid|muerto|herido|imprudencia|volc|asalto)\b/i.test(textoAnalysis);
            const esQuito = /\b(quito|pichincha|quitumbe|carcelén|carapungo|cumbay[aá]|tumbaco|conocoto|sangolqu[ií]|guaman[ií]|chillogallo|los chillos|mitad del mundo|calder[oó]n|el ejido|la mar[ií]n|solanda|la ecuatoriana|guayllabamba)\b/i.test(textoAnalysis);
            if (!esBus && !esAccidente) return; // descartar items irrelevantes
            if (!esQuito) return; // descartar ciudades que no sean de quito

            if (title && link) {
              textsToProcess.push({
                text: title + " " + descriptionLimpio,
                link,
                pubDate: pubDate ? new Date(pubDate).toISOString().split("T")[0] : undefined,
                image_url: imgUrl ? resolveImageUrl(imgUrl) : "",
              });
              itemsEnEstaQuery++;
            }
          });

          if (itemsEnEstaQuery > 0) {
            totalExtraidos += itemsEnEstaQuery;
            logCron(`  [${fuente.nombre} | "${keywords.substring(0,40)}"] → ${itemsEnEstaQuery} items`);
          }
        } catch (err2) {
          // silently skip failed query
          if (itemsEnEstaQuery === 0) {
            logCron(`  [${fuente.nombre}] Error búsqueda "…${keywords.substring(0,30)}…": ${err2?.message || err2}`);
          }
        }
      }
    }

    logCron(`📰 Periódicos nacionales extraídos: ${totalExtraidos} noticias`);
  } catch (err) {
    logErr("scrapePeriodicosGoogleNews", err);
  }
}

// Run the test
(async () => {
  const textsToProcess = [];
  await scrapePeriodicosGoogleNews(textsToProcess);
  console.log("Resultados (textsToProcess):");
  console.log(JSON.stringify(textsToProcess, null, 2));
})();