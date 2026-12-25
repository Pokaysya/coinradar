/* CoinRadar script.js (cors-safe)
   Markets: CoinGecko -> Coinlore
   Details: CoinGecko (id auto-resolve) -> minimal from row
   Charts: CoinGecko -> Binance -> CryptoCompare
   Watchlist keyed by symbol */

var currentData = [];
var leadersBase = [];
var watchExtra = [];
var previousData = {};
var watchlist = JSON.parse(localStorage.getItem('coinradar_watchlist') || '[]');
var idBySymbol = {};
try { idBySymbol = JSON.parse(localStorage.getItem('coinradar_idbysym') || '{}') || {}; } catch (e) { idBySymbol = {}; }
var cgIdCache = {};
var currentCurrency = 'usd';
var showWatchlistOnly = false;
var sortCol = -1;
var sortAsc = true;
var retryCount = 0;
var fxRates = null;
var currentCoinId = null;
var currentChartDays = 7;
var chartLoading = false;
var marketSource = localStorage.getItem('coinradar_src') || 'coingecko';
var chartSource = localStorage.getItem('coinradar_chart_src') || 'coingecko';
var refreshCounter = 0;
var loadedPages = 1;
var lastFetchCount = 0;
var loadingMore = false;
var searchMode = false;
var searchResults = [];
var searchTimer = null;
var sparkCache = {};
try { sparkCache = JSON.parse(localStorage.getItem('coinradar_spark_cache') || '{}') || {}; } catch (e) { sparkCache = {}; }

var currencySymbols = { usd: '$', eur: '€', rub: '₽' };
var globalTooltip = document.getElementById('tooltip');
var MARKETS_CACHE_KEY = 'coinradar_markets_cache';

function num(v) { var n = Number(v); return isFinite(n) ? n : null; }
function usdTo(v) {
    if (!fxRates) return v;
    if (currentCurrency === 'eur') return v * fxRates.EUR;
    if (currentCurrency === 'rub') return v * fxRates.RUB;
    return v;
}
function priceObj(v) {
    var e = fxRates ? fxRates.EUR : 1;
    var r = fxRates ? fxRates.RUB : 1;
    return { usd: v, eur: v * e, rub: v * r };
}
function iconUrl(symbol) {
    return 'https://assets.coincap.io/assets/icons/' + String(symbol || '').toLowerCase() + '@2x.png';
}
function symOf(c) { return String((c && c.symbol) || '').toUpperCase(); }
function showToast(msg) {
    var toast = document.getElementById('toast');
    toast.textContent = msg;
    toast.classList.add('show');
    setTimeout(function () { toast.classList.remove('show'); }, 1500);
}
function applyTheme(theme) {
    if (theme === 'dark') {
        document.body.classList.add('dark-theme');
        document.getElementById('themeToggle').textContent = '☀️';
    } else {
        document.body.classList.remove('dark-theme');
        document.getElementById('themeToggle').textContent = '🌙';
    }
}
(function initTheme() { applyTheme(localStorage.getItem('coinradar_theme') || 'light'); })();
document.getElementById('themeToggle').addEventListener('click', function () {
    var isDark = document.body.classList.toggle('dark-theme');
    localStorage.setItem('coinradar_theme', isDark ? 'dark' : 'light');
    document.getElementById('themeToggle').textContent = isDark ? '☀️' : '🌙';
});

function switchView(viewName) {
    document.querySelectorAll('.view').forEach(function (v) { v.classList.remove('active'); });
    document.querySelectorAll('.nav-btn').forEach(function (b) { b.classList.remove('active'); });
    var target = document.getElementById('view-' + viewName);
    if (target) target.classList.add('active');
    var btn = document.querySelector('.nav-btn[data-view="' + viewName + '"]');
    if (btn) btn.classList.add('active');
    window.scrollTo({ top: 0, behavior: 'smooth' });
    if (viewName === 'news' && !newsLoaded) loadNews();
}
document.querySelectorAll('.nav-btn').forEach(function (btn) {
    btn.addEventListener('click', function () { switchView(btn.dataset.view); });
});

var FX_CACHE_KEY = 'coinradar_fx';
var FX_CACHE_TTL = 60 * 60 * 1000;
async function loadFx() {
    var cached = JSON.parse(localStorage.getItem(FX_CACHE_KEY) || 'null');
    if (cached && (Date.now() - cached.ts < FX_CACHE_TTL) && cached.rates) { fxRates = cached.rates; renderFx(); return; }
    document.getElementById('fxUsdRub').textContent = '…';
    document.getElementById('fxEurRub').textContent = '…';
    try {
        var r = await fetch('https://open.er-api.com/v6/latest/USD');
        var data = await r.json();
        if (!data.rates || !data.rates.RUB || !data.rates.EUR) throw new Error('bad fx');
        fxRates = data.rates;
        localStorage.setItem(FX_CACHE_KEY, JSON.stringify({ ts: Date.now(), rates: fxRates }));
        renderFx();
    } catch (e) {
        document.getElementById('fxUsdRub').textContent = '—';
        document.getElementById('fxEurRub').textContent = '—';
    }
}
function fmtNum(v, d) { return v.toLocaleString('ru-RU', { minimumFractionDigits: d, maximumFractionDigits: d }); }
function renderFx() {
    if (!fxRates) return;
    document.getElementById('fxUsdRub').textContent = fmtNum(fxRates.RUB, 2);
    document.getElementById('fxEurRub').textContent = fmtNum(fxRates.RUB / fxRates.EUR, 2);
}

function formatPrice(price) {
    var sym = currencySymbols[currentCurrency];
    if (price >= 1) return sym + price.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
    return sym + price.toFixed(6);
}
function formatChange(change) {
    if (change === null || change === undefined) return '0.00%';
    return (change >= 0 ? '+' : '') + change.toFixed(2) + '%';
}
function formatMarketCap(marketCap) {
    if (!marketCap) return '-';
    var sym = currencySymbols[currentCurrency];
    if (marketCap >= 1e12) return sym + (marketCap / 1e12).toFixed(2) + 'T';
    if (marketCap >= 1e9) return sym + (marketCap / 1e9).toFixed(2) + 'B';
    if (marketCap >= 1e6) return sym + (marketCap / 1e6).toFixed(2) + 'M';
    return sym + marketCap.toLocaleString();
}
function colorForSymbol(symbol) {
    var colors = {
        btc: '#f7931a', eth: '#627eea', usdt: '#26a17b', usdc: '#2775ca',
        bnb: '#f3ba2f', xrp: '#000000', sol: '#9945ff', doge: '#c2a633',
        ada: '#0033ad', dot: '#e6007a', matic: '#8247e5', shib: '#ffa409',
        trx: '#eb0029', link: '#2a5ada', avax: '#e84142', cake: '#d1884f',
        strk: '#000000', tusd: '#0074d4', pump: '#ff6b9d', vvv: '#6366f1',
        pearl: '#a855f7', morpho: '#14b8a6', rain: '#3b82f6'
    };
    return colors[(symbol || '').toLowerCase()] || '#3b82f6';
}
function showGlobalTooltip(x, y, html) {
    globalTooltip.innerHTML = html;
    globalTooltip.style.display = 'block';
    globalTooltip.style.left = x + 'px';
    globalTooltip.style.top = y + 'px';
}
function hideGlobalTooltip() { globalTooltip.style.display = 'none'; }
function getDescription(details) {
    if (details.description && details.description.ru && details.description.ru.trim()) return details.description.ru.trim();
    var en = details.description && details.description.en ? details.description.en.trim() : '';
    if (en) return en;
    return 'Описание недоступно.';
}

var NETWORK_NAMES = {
    ethereum: 'Ethereum', 'binance-smart-chain': 'BNB Chain', bsc: 'BNB Chain',
    solana: 'Solana', 'polygon-pos': 'Polygon', base: 'Base', 'arbitrum-one': 'Arbitrum',
    optimism: 'Optimism', avalanche: 'Avalanche', tron: 'Tron', fantom: 'Fantom',
    cardano: 'Cardano', ton: 'TON', toncoin: 'TON', aptos: 'Aptos', sui: 'Sui',
    xdai: 'Gnosis', harmony: 'Harmony', eth: 'Ethereum', bnb: 'BNB Chain',
    pol: 'Polygon', avax: 'Avalanche', ftm: 'Fantom', ada: 'Cardano'
};
var EXPLORERS = {
    ethereum: { name: 'Etherscan', base: 'https://etherscan.io/token/' },
    eth: { name: 'Etherscan', base: 'https://etherscan.io/token/' },
    'binance-smart-chain': { name: 'BscScan', base: 'https://bscscan.com/token/' },
    bsc: { name: 'BscScan', base: 'https://bscscan.com/token/' },
    bnb: { name: 'BscScan', base: 'https://bscscan.com/token/' },
    solana: { name: 'Solscan', base: 'https://solscan.io/token/' },
    'polygon-pos': { name: 'Polygonscan', base: 'https://polygonscan.com/token/' },
    pol: { name: 'Polygonscan', base: 'https://polygonscan.com/token/' },
    base: { name: 'BaseScan', base: 'https://basescan.org/token/' },
    'arbitrum-one': { name: 'Arbiscan', base: 'https://arbiscan.io/token/' },
    optimism: { name: 'Optimistic Etherscan', base: 'https://optimistic.etherscan.io/token/' },
    avalanche: { name: 'Snowtrace', base: 'https://snowtrace.io/token/' },
    avax: { name: 'Snowtrace', base: 'https://snowtrace.io/token/' },
    tron: { name: 'Tronscan', base: 'https://tronscan.org/#/token2.0/' },
    fantom: { name: 'FTMScan', base: 'https://ftmscan.com/token/' },
    ftm: { name: 'FTMScan', base: 'https://ftmscan.com/token/' },
    cardano: { name: 'Cexplorer', base: 'https://cexplorer.io/asset/' },
    ada: { name: 'Cexplorer', base: 'https://cexplorer.io/asset/' },
    ton: { name: 'Tonviewer', base: 'https://tonviewer.com/' },
    toncoin: { name: 'Tonviewer', base: 'https://tonviewer.com/' },
    aptos: { name: 'Aptos Explorer', base: 'https://explorer.aptoslabs.com/account/' },
    sui: { name: 'SuiScan', base: 'https://suiscan.xyz/mainnet/coin/' },
    xdai: { name: 'Gnosisscan', base: 'https://gnosisscan.io/token/' }
};
function getContractInfo(details) {
    var platforms = details.platforms || {};
    var net = null, addr = null;
    var keys = Object.keys(platforms);
    for (var i = 0; i < keys.length; i++) {
        var val = platforms[keys[i]];
        if (val && typeof val === 'string' && val.trim()) { net = keys[i]; addr = val.trim(); break; }
    }
    if (!net) return null;
    var exp = EXPLORERS[net];
    return {
        network: NETWORK_NAMES[net] || net,
        address: addr,
        explorerName: exp ? exp.name : 'Explorer',
        explorerUrl: exp ? exp.base + addr : null
    };
}
function shortAddr(a) { if (a.length <= 16) return a; return a.slice(0, 10) + '…' + a.slice(-6); }
function copyContract(el) {
    var full = el.dataset.full;
    var done = function () { showToast('✓ Скопировано'); };
    if (navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText(full).then(done).catch(function () { fallbackCopy(full, done); });
    } else fallbackCopy(full, done);
}
function fallbackCopy(text, done) {
    var ta = document.createElement('textarea');
    ta.value = text; ta.style.position = 'fixed'; ta.style.opacity = '0';
    document.body.appendChild(ta); ta.select();
    try { document.execCommand('copy'); done(); } catch (e) { }
    document.body.removeChild(ta);
}

async function fetchWithRetry(url, retries, delay) {
    retries = retries || 1;
    delay = delay || 300;
    for (var i = 0; i < retries; i++) {
        try {
            var response = await fetch(url);
            if (response.status === 429) {
                if (i < retries - 1) { await new Promise(function (r) { setTimeout(r, delay); }); continue; }
                throw new Error('rate limit');
            }
            if (!response.ok) throw new Error('http ' + response.status);
            return await response.json();
        } catch (error) {
            if (i === retries - 1) throw error;
            await new Promise(function (r) { setTimeout(r, delay); });
        }
    }
}

function rememberSpark(data) {
    var changed = false;
    data.forEach(function (c) {
        if (c.sparkline_in_7d && c.sparkline_in_7d.price && c.sparkline_in_7d.price.length) {
            sparkCache[String(c.symbol || '').toLowerCase()] = { spark: c.sparkline_in_7d.price, image: c.image || null };
            changed = true;
        }
    });
    if (changed) { try { localStorage.setItem('coinradar_spark_cache', JSON.stringify(sparkCache)); } catch (e) { } }
}
function attachSpark(c) {
    var k = String(c.symbol || '').toLowerCase();
    var e = sparkCache[k];
    if (e) {
        if (!c.sparkline_in_7d) c.sparkline_in_7d = { price: e.spark };
        if (!c.image) c.image = e.image || iconUrl(c.symbol);
    } else if (!c.image) {
        c.image = iconUrl(c.symbol);
    }
    return c;
}
function rememberIds(data) {
    var changed = false;
    data.forEach(function (c) {
        if (c.id && c.symbol && idBySymbol[symOf(c)] !== c.id) { idBySymbol[symOf(c)] = c.id; changed = true; }
    });
    if (changed) { try { localStorage.setItem('coinradar_idbysym', JSON.stringify(idBySymbol)); } catch (e) { } }
}

function mapCoinloreTicker(t) {
    var p = num(t.price_usd) || 0;
    return attachSpark({
        id: 'cl-' + t.id, symbol: t.symbol, name: t.name, market_cap_rank: num(t.rank),
        current_price: usdTo(p),
        price_change_percentage_24h: num(t.percent_change_24h),
        price_change_percentage_7d_in_currency: num(t.percent_change_7d),
        market_cap: usdTo(num(t.market_cap_usd) || 0),
        image: null, sparkline_in_7d: null
    });
}
async function fetchMarketsPage(source, page) {
    if (source === 'coingecko') {
        var d = await fetchWithRetry(
            'https://api.coingecko.com/api/v3/coins/markets?vs_currency=' + currentCurrency +
            '&order=market_cap_desc&per_page=100&page=' + page + '&sparkline=true&price_change_percentage=24h,7d');
        if (!Array.isArray(d) || !d.length) throw new Error('cg empty');
        rememberSpark(d);
        return d.map(attachSpark);
    }
    var j = await fetchWithRetry('https://api.coinlore.net/api/tickers/?start=' + ((page - 1) * 100) + '&limit=100');
    var rows = (j && j.data) || [];
    if (!rows.length) throw new Error('coinlore empty');
    return rows.map(mapCoinloreTicker);
}
function marketOrder() {
    var order = [marketSource];
    if (marketSource !== 'coingecko' && refreshCounter % 5 === 0) order.unshift('coingecko');
    ['coingecko', 'coinlore'].forEach(function (s) {
        if (order.indexOf(s) === -1) order.push(s);
    });
    return order;
}
async function fetchPageWithFallback(page) {
    var order = marketOrder();
    for (var i = 0; i < order.length; i++) {
        try {
            var data = await fetchMarketsPage(order[i], page);
            marketSource = order[i];
            localStorage.setItem('coinradar_src', marketSource);
            return data;
        } catch (e) { }
    }
    throw new Error('no market source');
}
function applyMarkets(data, reset) {
    data.forEach(function (coin) {
        if (previousData[coin.id] !== undefined) {
            var oldPrice = previousData[coin.id];
            if (coin.current_price > oldPrice) coin.flash = 'up';
            else if (coin.current_price < oldPrice) coin.flash = 'down';
        }
        previousData[coin.id] = coin.current_price;
    });
    rememberIds(data);
    if (reset) {
        currentData = data;
        leadersBase = data.slice(0, 100);
        loadedPages = 1;
    } else {
        var seen = {};
        currentData.forEach(function (c) { seen[c.id] = true; });
        data.forEach(function (c) { if (!seen[c.id]) currentData.push(c); });
    }
    lastFetchCount = data.length;
    retryCount = 0;
    displayCryptoData();
    displayLeaders();
    updateLoadMore();
}
async function fetchCryptoData