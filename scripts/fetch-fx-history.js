const fs = require('fs');

const UA = { 'User-Agent': 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0 Safari/537.36' };

function pad(n) { return n < 10 ? '0' + n : '' + n; }
function dmy(d) { return pad(d.getDate()) + '.' + pad(d.getMonth() + 1) + '.' + d.getFullYear(); }
function isoFromDmy(s) {
  const p = s.split('.');
  if (p.length !== 3) return null;
  return p[2] + '-' + p[1] + '-' + p[0];
}

async function fetchCbr(code) {
  const end = new Date();
  const start = new Date();
  start.setDate(start.getDate() - 365);
  const url = 'https://www.cbr.ru/scripts/XML_dynamic.asp?date_req1=' + dmy(start) +
    '&date_req2=' + dmy(end) + '&VAL_NM_RQ=' + code;
  const res = await fetch(url, { headers: UA });
  if (!res.ok) throw new Error(code + ' http ' + res.status);
  const xml = await res.text();
  const dates = xml.match(/\d{2}\.\d{2}\.\d{4}/g) || [];
  const vals = (xml.match(/<Value>([^<]+)<\/Value>/g) || []).map(function (s) { return s.replace(/<[^>]+>/g, ''); });
  const n = Math.min(dates.length, vals.length);
  const out = [];
  for (let i = 0; i < n; i++) {
    const iso = isoFromDmy(dates[i]);
    const rate = parseFloat(vals[i].replace(',', '.'));
    if (iso && isFinite(rate)) out.push({ date: iso, rate: Math.round(rate * 10000) / 10000 });
  }
  if (!out.length) throw new Error(code + ' no rows');
  return out;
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

function mergePoints(a, b) {
  const map = {};
  (a || []).forEach(function (p) { if (p && p.date && isFinite(p.rate)) map[p.date] = p; });
  (b || []).forEach(function (p) { if (p && p.date && isFinite(p.rate)) map[p.date] = p; });
  return Object.keys(map).sort().map(function (d) { return map[d]; });
}

async function run() {
  let prev = { 'usd-rub': [], 'eur-rub': [] };
  try {
    if (fs.existsSync('fx-history.json')) prev = JSON.parse(fs.readFileSync('fx-history.json', 'utf8'));
  } catch (e) { console.log('No existing history'); }

  let usdHist = [], eurHist = [];
  try { usdHist = await fetchCbr('R01235'); console.log('CBR USD/RUB:', usdHist.length); }
  catch (e) { console.log('CBR USD/RUB failed:', e.message); }
  try { eurHist = await fetchCbr('R01239'); console.log('CBR EUR/RUB:', eurHist.length); }
  catch (e) { console.log('CBR EUR/RUB failed:', e.message); }

  let cur = null;
  try { cur = await fetchCurrent(); console.log('er-api current:', cur.usd_rub.rate, '/', cur.eur_rub.rate); }
  catch (e) { console.log('er-api failed:', e.message); }

  let usd = mergePoints(prev['usd-rub'], usdHist);
  let eur = mergePoints(prev['eur-rub'], eurHist);
  if (cur) { usd = mergePoints(usd, [cur.usd_rub]); eur = mergePoints(eur, [cur.eur_rub]); }

  if (!usd.length && !eur.length) { console.error('No data at all'); process.exit(1); }

  const out = { ts: Date.now(), 'usd-rub': usd, 'eur-rub': eur };
  fs.writeFileSync('fx-history.json', JSON.stringify(out, null, 2));
  console.log('Saved fx-history.json: usd=' + usd.length + ' eur=' + eur.length);
}

run().catch(function (err) { console.error('Fatal:', err); process.exit(1); });
