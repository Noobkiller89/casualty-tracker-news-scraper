import axios from "axios";
import * as cheerio from "cheerio";

async function main() {
  try {
    const r = await axios.get('https://news.google.com/rss/search?q=site:tiktok.com+quito+bus&hl=es-419&gl=EC&ceid=EC:es-419', {
      headers: {
        "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/132.0.0.0 Safari/537.36"
      }
    });
    console.log('Status:', r.status);
    console.log('Data length:', r.data.length);
    console.log('Data start:', r.data.substring(0, 500));
    const $ = cheerio.load(r.data, { xmlMode: true });
    console.log('Total items found:', $('item').length);
    $('item').each((i, el) => {
      const title = $(el).find('title').text();
      const desc = $(el).find('description').text();
      const link = $(el).find('link').text() || $(el).find('guid').text();
      console.log(`[${i}] Title: ${title}`);
      console.log(`    Desc: ${desc.substring(0, 150)}`);
      console.log(`    Link: ${link}`);
    });
  } catch (e) {
    console.error(e);
  }
}
main();
