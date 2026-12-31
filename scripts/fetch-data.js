const fs = require('fs');
const path = require('path');

const ICONS_DIR = 'icons';

function ensureIconsDir() {
  if (!fs.existsSync(ICONS_DIR)) fs.mkdirSync(ICONS_DIR, { recursive: true });
}
function toLargeUrl(url) {
  if (!url) return null;
  return String(url).replace(/\/thumb\//, '/large/').replace(/\/small\//, '/large/');
}
async function downloadIcon(url, target) {
  if (!url) return false;
  try {
    const tmp = target + '.tmp';
    const r = await fetch(url);
    if (!r.ok) return false;
    const buf = Buffer.from(await r.arrayBuffer());
    if (buf.length < 100) return false;
    fs.writeFileSync(tmp, buf);
    fs.renameSync(tmp, target);
    return true;
  } catch (e) {
    return false;
  }
}
function slugOf(sym) {
  return String(sym || '').toLowerCase().replace(/[^a-z0-9_-]/g, '');
}
function xmlEsc(s) {
  return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&apos;');
}

function buildSitemap(coins, tsIso) {
  const urls = [
    { loc: 'https://coinradar.ru/', chg: 'hourly', pr: '1.0' },
    { loc: 'https://coinradar.ru/news/', chg: 'daily', pr: '0.9' },
    { loc: 'https://coinradar.ru/usd-rub/', chg: 'daily', pr: '0.7' },
    { loc: 'https://coinradar.ru/eur-rub/', chg: 'daily', pr: '0.7' }
  ];
  const seen = {};
  urls.forEach(u => { seen[u.loc] = 1; });
  coins.forEach(c => {
    const s = slugOf(c.symbol);
    const loc = 'https://coinradar.ru/' + s + '/';
    if (s && !seen[loc]) {
      seen[loc] = 1;
      urls.push({ loc: loc, chg: 'daily', pr: '0.6' });
    }
  });
  let xml = '<?xml version="1.0" encoding="UTF-8"?>\n';
  xml += '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n';
  urls.forEach(u => {
    xml += '  <url>\n    <loc>' + xmlEsc(u.loc) + '</loc>\n    <lastmod>' + tsIso + '</lastmod>\n    <changefreq>' + u.chg + '</changefreq>\n    <priority>' + u.pr + '</priority>\n  </url>\n';
  });
  xml += '</urlset>\n';
  return xml;
}

async function run() {
  console.log('Fetching coin data...');
  ensureIconsDir();

  let all = [];
  for (let page = 1; page <= 3; page++) {
    const r = await fetch(
      'https://api.coingecko.com/api/v3/coins/markets?vs_currency=usd&order=market_cap_desc&per_page=100&page=' + page +
      '&sparkline=true&price_change_percentage=24h,7d'
    );
    const arr = await r.json();
    if (Array.isArray(arr)) all = all.concat(arr);
    if (page < 3) await new Promise(res => setTimeout(res, 1500));
  }
  const seen = {};
  const uniq = all.filter(c => { if (seen[c.id]) return false; seen[c.id] = 1; return true; });

  const fxRes = await fetch('https://open.er-api.com/v6/latest/USD');
  const fxData = await fxRes.json();

  let downloaded = 0, failed = 0, skipped = 0;
  const coins = [];

  for (const c of uniq) {
    const sym = String(c.symbol || '').toLowerCase();
    const target = path.join(ICONS_DIR, sym + '.png');
    const largeUrl = toLargeUrl(c.image);
    let imageField = null;

    if (largeUrl) {
      const ok = await downloadIcon(largeUrl, target);
      if (ok) { imageField = '/icons/' + sym + '.png'; downloaded++; }
    }
    if (!imageField && fs.existsSync(target)) { imageField = '/icons/' + sym + '.png'; skipped++; }
    else if (!imageField) { failed++; }

    coins.push({
      id: c.id,
      symbol: c.symbol,
      name: c.name,
      market_cap_rank: c.market_cap_rank,
      current_price: c.current_price,
      price_change_percentage_24h: c.price_change_percentage_24h,
      price_change_percentage_7d_in_currency: c.price_change_percentage_7d_in_currency,
      market_cap: c.market_cap,
      sparkline_in_7d: c.sparkline_in_7d,
      image: imageField || null
    });

    await new Promise(res => setTimeout(res, 80));
  }

  const ts = Date.now();
  const data = {
    ts: ts,
    fx: {
      usd_rub: fxData.rates.RUB,
      eur_rub: fxData.rates.RUB / fxData.rates.EUR
    },
    coins
  };

  fs.writeFileSync('data.json', JSON.stringify(data, null, 2));
  fs.writeFileSync('sitemap.xml', buildSitemap(coins, new Date(ts).toISOString()));
  console.log('Data saved:', coins.length, 'coins');
  console.log('Icons: downloaded=' + downloaded + ' reused=' + skipped + ' failed=' + failed);
  console.log('sitemap.xml written');
}

run().catch(err => { console.error('Error:', err); process.exit(1); });
