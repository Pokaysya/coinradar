const fs = require('fs');

const UA = { 'User-Agent': 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0 Safari/537.36' };

async function fetchPair(sym) {
  const url = 'https://query1.finance.yahoo.com/v8/finance/chart/' + sym + '?range=1y&interval=1d';
  const res = await fetch(url, { headers: UA });
  if (!res.ok) throw new Error(sym + ' http ' + res.status);
  const json = await res.json();
  const r = json.chart && json.chart.result && json.chart.result[0];
  if (!r || !r.timestamp) throw new Error(sym + ' empty');
  const ts = r.timestamp;
  const close = (r.indicators && r.indicators.quote && r.indicators.quote[0] && r.indicators.quote[0].close) || [];
  const out = [];
  for (let i = 0; i < ts.length; i++) {
    const c = close[i];
    if (c === null || c === undefined || !isFinite(c)) continue;
    out.push({ date: new Date(ts[i] * 1000).toISOString().slice(0, 10), rate: Math.round(c * 10000) / 10000 });
  }
  if (!out.length) throw new Error(sym + ' no data');
  return out;
}

async function run() {
  console.log('Fetching fx history from Yahoo...');
  let usd = [], eur = [];
  try { usd = await fetchPair('USDRUB=X'); console.log('USD/RUB:', usd.length); }
  catch (e) { console.error('USD/RUB failed:', e.message); }
  try { eur = await fetchPair('EURRUB=X'); console.log('EUR/RUB:', eur.length); }
  catch (e) { console.error('EUR/RUB failed:', e.message); }
  if (!usd.length && !eur.length) { console.error('Both pairs failed'); process.exit(1); }
  const out = { ts: Date.now(), 'usd-rub': usd, 'eur-rub': eur };
  fs.writeFileSync('fx-history.json', JSON.stringify(out, null, 2));
  console.log('Saved fx-history.json');
}

run().catch(err => { console.error('Fatal:', err); process.exit(1); });
