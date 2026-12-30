const fs = require('fs');

async function fetchData() {
  console.log('Fetching coin data...');
  
  // 1. Топ-100 монет с CoinGecko
  const coinsRes = await fetch(
    'https://api.coingecko.com/api/v3/coins/markets?vs_currency=usd&order=market_cap_desc&per_page=100&page=1&sparkline=true&price_change_percentage=24h,7d'
  );
  const coins = await coinsRes.json();
  
  // 2. Курсы валют
  const fxRes = await fetch('https://open.er-api.com/v6/latest/USD');
  const fxData = await fxRes.json();
  
  const data = {
    ts: Date.now(),
    fx: {
      usd_rub: fxData.rates.RUB,
      eur_rub: fxData.rates.RUB / fxData.rates.EUR
    },
    coins: coins.map(c => ({
      id: c.id,
      symbol: c.symbol,
      name: c.name,
      market_cap_rank: c.market_cap_rank,
      current_price: c.current_price,
      price_change_percentage_24h: c.price_change_percentage_24h,
      price_change_percentage_7d_in_currency: c.price_change_percentage_7d_in_currency,
      market_cap: c.market_cap,
      sparkline_in_7d: c.sparkline_in_7d,
      image: c.image
    }))
  };
  
  fs.writeFileSync('data.json', JSON.stringify(data, null, 2));
  console.log('Data saved:', coins.length, 'coins, timestamp:', new Date(data.ts).toISOString());
}

fetchData().catch(err => {
  console.error('Error:', err);
  process.exit(1);
});
