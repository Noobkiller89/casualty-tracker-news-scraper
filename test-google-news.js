import axios from "axios";
import * as cheerio from "cheerio";

async function testGoogleNews() {
  const query = "site:elcomercio.com (accidente OR choque OR fallecido OR siniestro) (bus OR autobus OR cooperativa OR trolebus OR metrobus) quito";
  const url = `https://news.google.com/rss/search?q=${encodeURIComponent(query)}&hl=es-419&gl=EC&ceid=EC:es-419`;

  console.log("Fetching URL:", url);
  const { data } = await axios.get(url, {
    headers: {
      "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/125.0.0.0 Safari/537.36"
    }
  });

  const $ = cheerio.load(data, { xmlMode: true });
  const items = [];
  $("item").each((i, el) => {
    items.push({
      title: $(el).find("title").text(),
      link: $(el).find("link").text(),
      pubDate: $(el).find("pubDate").text()
    });
  });

  console.log(`Found ${items.length} items from Google News!`);
  if (items.length > 0) {
    console.log("First 3 items:", items.slice(0, 3));
  }
}

testGoogleNews().catch(console.error);
