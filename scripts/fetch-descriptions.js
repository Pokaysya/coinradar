const fs = require('fs');

const FILE = 'descriptions.json';
const PAUSE_MS = 4000;

function sleep(ms) { return new Promise(r => setTimeout(r, ms)); }

function stripHtml(s) {
  return String(s || '')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&nbsp;/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function trimToSentence(s, max) {
  if (s.length <= max) return s;
  var cut = s.slice(0, max);
  var lastDot = Math.max(cut.lastIndexOf('. '), cut.lastIndexOf('! '), cut.lastIndexOf('? '));
  if (lastDot > max * 0.5) return cut.slice(0, lastDot + 1);
  var lastSpace = cut.lastIndexOf(' ');
  return (lastSpace > 0 ? cut.slice(0, lastSpace) : cut) + '…';
}

async function fetchCoin(id) {
  var url = 'https://api.coingecko.com/api/v3/coins/' + id +
    '?localization=true&tickers=false&market_data=false&community_data=false&developer_data=false';
  for (var attempt = 0; attempt < 3; attempt++) {
    try {
      var r = await fetch(url);
      if (r.status === 429) { await sleep(45000); continue; }
      if (!r.ok) return null;
      return await r.json();
    } catch (e) { await sleep(3000); }
  }
  return null;
}

async function translateEnRu(text) {
  try {
    var url = 'https://translate.googleapis.com/translate_a/single?client=gtx&sl=en&tl=ru&dt=t&q=' +
      encodeURIComponent(text);
    var r = await fetch(url);
    if (!r.ok) return null;
    var j = await r.json();
    if (!Array.isArray(j) || !Array.isArray(j[0])) return null;
    var out = j[0].map(function (seg) { return (seg && seg[0]) ? seg[0] : ''; }).join('');
    out = out.trim();
    return out.length > 20 ? out : null;
  } catch (e) { return null; }
}

async function run() {
  var started = Date.now();
  var data = JSON.parse(fs.readFileSync('data.json', 'utf8'));
  var cache = {};
  try { cache = JSON.parse(fs.readFileSync(FILE, 'utf8')); } catch (e) { }

  var added = 0, kept = 0, failed = 0;

  for (var i = 0; i < data.coins.length; i++) {
    var c = data.coins[i];
    var existing = cache[c.id];
    if (existing && existing.lang === 'ru' && existing.text) { kept++; continue; }

    var d = await fetchCoin(c.id);
    if (!d || !d.description) { failed++; await sleep(PAUSE_MS); continue; }

    var ru = stripHtml(d.description.ru);
    var en = stripHtml(d.description.en);
    var entry = null;

    if (ru && ru.length > 30) {
      entry = { text: ru, lang: 'ru', translated: false };
    } else if (en && en.length > 30) {
      var source = trimToSentence(en, 1200);
      var translated = await translateEnRu(source);
      if (translated) {
        entry = { text: translated, lang: 'ru', translated: true };
      } else {
        entry = { text: source, lang: 'en', translated: false };
      }
    }

    if (entry) {
      entry.ts = Date.now();
      cache[c.id] = entry;
      added++;
      var mins = ((Date.now() - started) / 60000).toFixed(1);
      console.log('[' + (i + 1) + '/' + data.coins.length + '] ' + c.id + ' -> ' + entry.lang + (entry.translated ? ' (auto)' : '') + ' | ' + mins + ' min');
    } else {
      failed++;
      console.log('[' + (i + 1) + '/' + data.coins.length + '] ' + c.id + ' -> no description');
    }

    if (added % 10 === 0) fs.writeFileSync(FILE, JSON.stringify(cache));
    await sleep(PAUSE_MS);
  }

  fs.writeFileSync(FILE, JSON.stringify(cache, null, 0));
  console.log('Done. added/updated=' + added + ' kept=' + kept + ' failed=' + failed);
}

run().catch(function (e) { console.error('Fatal:', e); process.exit(1); });
