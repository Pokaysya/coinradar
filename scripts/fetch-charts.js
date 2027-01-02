const fs = require('fs');

const FILE = 'charts.json';
const PAUSE_MS = 3500;
const FRESH_MS = 20 * 60 * 60 * 1000;

function sleep(ms) { return new Promise(r => setTimeout(r, ms)); }

function toDaily(prices) {
  if (!Array.isArray(prices) || prices.length < 2) return null;
  const byDay = new Map();
  for (const p of prices) {
    if (!Array.isArray(p) || p.length < 2) continue;
    const ts = Number(p[0]), v = Number(p[1]);
    if (!isFinite(ts) || !isFinite(v)) continue;
    const day = new Date(ts).toISOString().slice(0, 10);
    byDay.set(day, [ts, Math.round(v * 1e8) / 1e8]);
  }
  const out = Array.from(byDay.entries()).sort((a, b) => a[0] < b[0] ? -1 : 1).map(e => e[1]);
  return out.length >= 2 ? out : null;
}

async function fetchSeries(id) {
  const url = 'https://api.coingecko.com/api/v3/coins/' + id + '/market_chart?vs_currency=usd&days=30';
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      const r = await fetch(url);
      if (r.status === 429) { await sleep(45000); continue; }
      if (!r.ok) return null;
      const j = await r.json();
      return toDaily(j.prices);
    } catch (e) { await sleep(3000); }
  }
  return null;
}

async function run() {
  const started = Date.now();
  const data = JSON.parse(fs.readFileSync('data.json', 'utf8'));
  let store = { ts: 0, coins: {} };
  try {
    const prev = JSON.parse(fs.readFileSync(FILE, 'utf8'));
    if (prev && prev.coins) store = prev;
  } catch (e) { }

  let added = 0, kept = 0, failed = 0;
  const ids = new Set(data.coins.map(c => c.id));
  Object.keys(store.coins).forEach(id => { if (!ids.has(id)) delete store.coins[id]; });

  for (let i = 0; i < data.coins.length; i++) {
    const c = data.coins[i];
    const existing = store.coins[c.id];
    if (existing && existing.points && existing.points.length > 1 && (Date.now() - existing.ts) < FRESH_MS) { kept++; continue; }

    const series = await fetchSeries(c.id);
    if (series) {
      store.coins[c.id] = { ts: Date.now(), points: series };
      added++;
      console.log('[' + (i + 1) + '/' + data.coins.length + '] ' + c.id + ' -> ' + series.length + ' pts | ' + ((Date.now() - started) / 60000).toFixed(1) + ' min');
    } else {
      failed++;
      console.log('[' + (i + 1) + '/' + data.coins.length + '] ' + c.id + ' -> failed');
    }
    if ((added + failed) % 10 === 0) {
      store.ts = Date.now();
      fs.writeFileSync(FILE, JSON.stringify(store));
    }
    await sleep(PAUSE_MS);
  }

  store.ts = Date.now();
  fs.writeFileSync(FILE, JSON.stringify(store));
  console.log('Done. added=' + added + ' kept=' + kept + ' failed=' + failed + ' total=' + Object.keys(store.coins).length);
}

run().catch(e => { console.error('Fatal:', e); process.exit(1); });
