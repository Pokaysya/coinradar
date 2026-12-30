const fs = require('fs');

const ICON_BASE = 'https://raw.githubusercontent.com/spothq/cryptocurrency-icons/master/128/color/';

async function run() {
  console.log('Fetching coin data...');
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

  const data = {
    ts: Date.now(),
    fx: {
      usd_rub: fxData.rates.RUB,
      eur_rub: fxData.rates.RUB / fxData.rates.EUR
    },
    coins: uniq.map(c => ({
      id: c.id,
      symbol: c.symbol,
      name: c.name,
      market_cap_rank: c.market_cap_rank,
      current_price: c.current_price,
      price_change_percentage_24h: c.price_change_percentage_24h,
      price_change_percentage_7d_in_currency: c.price_change_percentage_7d_in_currency,
      market_cap: c.market_cap,
      sparkline_in_7d: c.sparkline_in_7d,
      image: ICON_BASE + String(c.symbol).toLowerCase() + '.png'
    }))
  };

  fs.writeFileSync('data.json', JSON.stringify(data, null, 2));
  console.log('Data saved:', data.coins.length, 'coins');
}

run().catch(err => { console.error('Error:', err); process.exit(1); });
