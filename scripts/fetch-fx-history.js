const fs = require('fs');

async function run() {
  console.log('Fetching fx history...');
  const [usd, eur] = await Promise.all([
    fetch('https://api.frankfurter.app/last90days?from=USD&to=RUB').then(r => r.json()),
    fetch('https://api.frankfurter.app/last90days?from=EUR&to=RUB').then(r => r.json())
  ]);
  const toArr = (obj) => Object.entries(obj.rates)
    .map(([date, v]) => ({ date: date, rate: v.RUB }))
    .sort((a, b) => a.date < b.date ? -1 : 1);
  const out = {
    ts: Date.now(),
    'usd-rub': toArr(usd),
    'eur-rub': toArr(eur)
  };
  fs.writeFileSync('fx-history.json', JSON.stringify(out, null, 2));
  console.log('FX history saved:', out['usd-rub'].length, 'days');
}

run().catch(err => {
  console.error('Error:', err);
  process.exit(1);
});
