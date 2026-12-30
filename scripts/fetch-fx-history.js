const fs = require('fs');

const UA = { 'User-Agent': 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0 Safari/537.36' };

function sleep(ms) { return new Promise(function (r) { setTimeout(r, ms); }); }

async function fetchYahoo(sym) {
  const hosts = ['query1.finance.yahoo.com', 'query2.finance.yahoo.com'];
  let lastErr = null;
  for (let attempt = 0; attempt < 3; attempt++) {
    const url = 'https://' + hosts[attempt % 2] + '/v8/finance/chart/' + encodeURIComponent(sym) + '?range=1y&interval=1d';
    try {
      const res = await fetch(url, { headers: UA });
      if (res.status === 429 || res.status === 401 || res.status === 403) {
        lastErr = new Error(sym + ' blocked ' + res.status);
        await sleep(2000 * (attempt + 1));
        continue;
      }
      if (!res.ok) { lastErr = new Error(sym + ' http ' + res.status); await sleep(1000); continue; }
      const json = await res.json();
      const r = json.chart && json.chart.result && json.chart.result[0];
      if (!r || !r.timestamp) { lastErr = new Error(sym + ' empty'); await sleep(1000); continue; }
      const ts = r.timestamp;
      const close = (r.indicators && r.indicators.quote && r.indicators.quote[0] && r.indicators.quote[0].close) || [];
      const out = [];
      for (let i = 0; i < ts.length; i++) {
        const c = close[i];
        if (c === null || c === undefined || !isFinite(c)) continue;
        out.push({ date: new Date(ts[i] * 1000).toISOString().slice(0, 10), rate: Math.round(c * 10000) / 10000 });
      }
      if (out.length) return out;
      lastErr = new Error(sym + ' no rows');
    } catch (e) {
      lastErr = e;
      await sleep(1500 * (attempt + 1));
    }
  }
  throw lastErr || new Error(sym + ' failed');
}

async function fetchCurrent() {
  const res = await fetch('https://open.er-api.com/v6/latest/USD');
  const j = await res.json();
  if (!j.rates || !j.rates.RUB || !j.rates.EUR) throw new Error('er-api bad');
  const today = new Date().toISOString().slice(0, 10);
  return {
    usd_rub: { date: today, rate: Math.round(j.rates.RUB * 10000) / 10000 },
    eur_rub: { date: today, rate: Math.round((j.rates.RUB / j.rates.EUR) * 10000) / 10000 }
  };
}

function mergePoints(existing, incoming) {
  const map = {};
  (existing || []).forEach(function (p) { if (p && p.date && isFinite(p.rate)) map[p.date] = p; });
  (incoming || []).forEach(function (p) { if (p && p.date && isFinite(p.rate)) map[p.date] = p; });
  return Object.keys(map).sort().map(function (d) { return map[d]; });
}

async function run() {
  let prev = { 'usd-rub': [], 'eur-rub': [] };
  try {
    if (fs.existsSync('fx-history.json')) prev = JSON.parse(fs.readFileSync('fx-history.json', 'utf8'));
  } catch (e) { console.log('No existing history, starting fresh'); }

  let yahooUsd = [], yahooEur = [];
  try { yahooUsd = await fetchYahoo('USDRUB=X'); console.log('Yahoo USD/RUB:', yahooUsd.length); }
  catch (e) { console.log('Yahoo USD/RUB skipped:', e.message); }
  try { yahooEur = await fetchYahoo('EURRUB=X'); console.log('Yahoo EUR/RUB:', yahooEur.length); }
  catch (e) { console.log('Yahoo EUR/RUB skipped:', e.message); }

  let cur = null;
  try { cur = await fetchCurrent(); console.log('er-api current:', cur.usd_rub.rate, '/', cur.eur_rub.rate); }
  catch (e) { console.log('er-api skipped:', e.message); }

  let usd = mergePoints(prev['usd-rub'], yahooUsd);
  let eur = mergePoints(prev['eur-rub'], yahooEur);
  if (cur) {
    usd = mergePoints(usd, [cur.usd_rub]);
    eur = mergePoints(eur, [cur.eur_rub]);
  }

  if (!usd.length && !eur.length) {
    console.error('No data from any source, aborting');
    process.exit(1);
  }

  const out = { ts: Date.now(), 'usd-rub': usd, 'eur-rub': eur };
  fs.writeFileSync('fx-history.json', JSON.stringify(out, null, 2));
  console.log('Saved fx-history.json: usd=' + usd.length + ' eur=' + eur.length);
}

run().catch(function (err) { console.error('Fatal:', err); process.exit(1); });
