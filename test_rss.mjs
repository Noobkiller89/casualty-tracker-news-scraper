import axios from 'axios';
import * as cheerio from 'cheerio';

const url = 'https://www.elcomercio.com/feed/';
console.log('Fetching', url);
const r = await axios.get(url, {
  timeout: 25000,
  headers: {
    "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/125.0.0.0 Safari/537.36",
    "Accept": "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
    "Accept-Language": "es-EC,es;q=0.9,en;q=0.8",
  },
});
console.log('Status:', r.status, r.data.length, 'bytes');
const $ = cheerio.load(r.data, { xmlMode: true });
const items = $('item');
console.log('Items found:', items.length);

// Check first 5 items
items.slice(0, 5).each((i, el) => {
  const title = $(el).find('title').text().trim();
  const link = $(el).find('link').text().trim();
  const desc = $(el).find('description').text().trim().substring(0, 200);
  const img = $(el).find('enclosure').attr('url') || '';
  console.log(`#${i+1}: ${title?.substring(0, 80)}`);
  console.log(`  link: ${link?.substring(0, 60)}`);
  console.log(`  img: ${img?.substring(0, 60) || '(none)'}`);
  console.log(`  hasBus: ${title?.toLowerCase().includes('bus')}`);
});

// Now test the "Only save if bus-related" filter
let busItems = 0;
items.each((i, el) => {
  const t = $(el).find('title').text().toLowerCase() + ' ' + ($(el).find('description').text().toLowerCase() || '');
  if (t.includes('bus') || t.includes('autobús')) busItems++;
});
console.log('Items containing "bus" or "autobús":', busItems);