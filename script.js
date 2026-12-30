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
var CHART_CACHE_KEY = 'coinradar_chart_cache';
var CHART_CACHE_TTL = 5 * 60 * 1000;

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
    if (price === null || price === undefined || isNaN(price)) return '-';
    var sym = currencySymbols[currentCurrency];
    if (price >= 1) return sym + price.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
    return sym + price.toFixed(6);
}
function formatChange(change) {
    if (change === null || change === undefined || isNaN(change)) return '0.00%';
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
    if (details.description) {
        if (typeof details.description === 'string' && details.description.trim()) return details.description.trim();
        if (details.description.ru && details.description.ru.trim()) return details.description.ru.trim();
        if (details.description.en && details.description.en.trim()) return details.description.en.trim();
    }
    return 'Описание недоступно.';
}

var NETWORK_NAMES = {
    ethereum: 'Ethereum', 'binance-smart-chain': 'BNB Chain', bsc: 'BNB Chain',
    solana: 'Solana', 'polygon-pos': 'Polygon', base: 'Base', 'arbitrum-one': 'Arbitrum',
    optimism: 'Optimism', avalanche: 'Avalanche', tron: 'Tron', fantom: 'Fantom',
    cardano: 'Cardano', ton: 'TON', toncoin: 'TON', aptos: 'Aptos', sui: 'Sui',
    xdai: 'Gnosis', harmony: 'Harmony', eth: 'Ethereum', bnb: 'BNB Chain',
    pol: 'Polygon', avax: 'Avalanche', ftm: 'Fantom', ada: 'Cardano', stellar: 'Stellar'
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
    xdai: { name: 'Gnosisscan', base: 'https://gnosisscan.io/token/' },
    stellar: { name: 'StellarXLM', base: 'https://stellar.expert/explorer/public/asset/' }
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
    if (e && !c.sparkline_in_7d) c.sparkline_in_7d = { price: e.spark };
    c.image = iconUrl(c.symbol);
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
            '&order=market_cap_desc&per_page=100&page=' + page +
            '&sparkline=true&price_change_percentage=24h,7d');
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
    var order = [];
    if (marketSource === 'coingecko') order.push('coingecko');
    else if (refreshCounter % 20 === 0) order.push('coingecko');
    order.push(marketSource);
    order.push('coinlore');
    var out = [];
    order.forEach(function (s) { if (out.indexOf(s) === -1) out.push(s); });
    return out;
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
function saveMarketsCache() {
    try { localStorage.setItem(MARKETS_CACHE_KEY, JSON.stringify({ ts: Date.now(), currency: currentCurrency, source: marketSource, data: currentData })); } catch (e) { }
}
function loadMarketsCache() {
    try {
        var c = JSON.parse(localStorage.getItem(MARKETS_CACHE_KEY) || 'null');
        if (c && c.currency === currentCurrency && Array.isArray(c.data) && c.data.length) {
            marketSource = c.source || marketSource;
            currentData = c.data.map(attachSpark);
            rememberIds(currentData);
            leadersBase = currentData.slice(0, 100);
            lastFetchCount = currentData.length;
            displayCryptoData();
            displayLeaders();
            updateLoadMore();
            return true;
        }
    } catch (e) { }
    return false;
}
async function fetchCryptoData() {
    refreshCounter++;
    try {
        var data = await fetchPageWithFallback(1);
        applyMarkets(data, true);
        saveMarketsCache();
        if (showWatchlistOnly) await ensureWatchlistData();
    } catch (e) {
        var loaded = loadMarketsCache();
        if (!loaded) {
            retryCount++;
            if (retryCount <= 3) setTimeout(fetchCryptoData, retryCount * 3000);
            else document.getElementById('cryptoList').innerHTML =
                '<tr><td colspan="7" class="loading">Не удалось загрузить данные. Показаны сохранённые данные.</td></tr>';
        } else {
            showToast('Показаны сохранённые данные');
        }
    }
}
async function loadMore() {
    if (loadingMore || searchMode || showWatchlistOnly) return;
    loadingMore = true;
    var btn = document.getElementById('loadMoreBtn');
    if (btn) { btn.disabled = true; btn.textContent = 'Загрузка…'; }
    try {
        var page = loadedPages + 1;
        var data = await fetchPageWithFallback(page);
        loadedPages = page;
        applyMarkets(data, false);
        saveMarketsCache();
    } catch (e) {
        showToast('Не удалось догрузить монеты');
    } finally {
        loadingMore = false;
        if (btn) { btn.disabled = false; btn.textContent = 'Показать ещё 100'; }
        updateLoadMore();
    }
}
function updateLoadMore() {
    var wrap = document.getElementById('loadMoreWrap');
    if (!wrap) return;
    var show = !searchMode && !showWatchlistOnly && lastFetchCount >= 100 && loadedPages < 10;
    wrap.style.display = show ? 'flex' : 'none';
}

function initExtraUI() {
    var st = document.createElement('style');
    st.textContent =
        '.load-more-wrap{display:flex;justify-content:center;padding:16px 0;}' +
        '.load-more-btn{padding:10px 24px;background:var(--bg-card);border:1px solid var(--border);border-radius:6px;color:var(--text-primary);cursor:pointer;font-size:0.95em;transition:border-color .2s;}' +
        '.load-more-btn:hover{border-color:var(--accent);}' +
        '.load-more-btn:disabled{opacity:.6;cursor:default;}' +
        '.search-banner{padding:10px 14px;margin-bottom:12px;background:var(--bg-card);border:1px solid var(--border);border-radius:6px;color:var(--text-secondary);font-size:0.9em;}';
    document.head.appendChild(st);
    var mv = document.getElementById('mainView');
    var banner = document.createElement('div');
    banner.id = 'searchBanner'; banner.className = 'search-banner'; banner.style.display = 'none';
    mv.insertBefore(banner, mv.firstChild);
    var wrap = document.createElement('div');
    wrap.id = 'loadMoreWrap'; wrap.className = 'load-more-wrap';
    var btn = document.createElement('button');
    btn.id = 'loadMoreBtn'; btn.className = 'load-more-btn'; btn.textContent = 'Показать ещё 100';
    btn.addEventListener('click', loadMore);
    wrap.appendChild(btn); mv.appendChild(wrap);
}
function setBanner(text) {
    var b = document.getElementById('searchBanner');
    if (!b) return;
    if (text) { b.textContent = text; b.style.display = 'block'; }
    else b.style.display = 'none';
}

async function globalSearch(term) {
    setBanner('Ищем «' + term + '» по всему каталогу…');
    var results = [];
    try {
        var s = await fetchWithRetry('https://api.coingecko.com/api/v3/search?query=' + encodeURIComponent(term));
        var ids = (s.coins || []).slice(0, 20).map(function (c) { return c.id; });
        if (ids.length) {
            var m = await fetchWithRetry(
                'https://api.coingecko.com/api/v3/coins/markets?vs_currency=' + currentCurrency +
                '&ids=' + ids.join(',') + '&sparkline=true&price_change_percentage=24h,7d');
            rememberSpark(m);
            results = m.map(attachSpark);
        }
    } catch (e) { results = []; }
    rememberIds(results);
    searchMode = true;
    searchResults = results;
    setBanner(results.length
        ? ('Поиск по всему каталогу: найдено ' + results.length + '. Кликни монету, чтобы открыть карточку.')
        : ('По запросу «' + term + '» ничего не найдено во всём каталоге.'));
    displayCryptoData();
    updateLoadMore();
}

function isWatched(c) {
    var s = symOf(c);
    return watchlist.indexOf(s) !== -1 || watchlist.indexOf(c.id) !== -1;
}
function findById(id) {
    return currentData.find(function (x) { return x.id === id; }) ||
        searchResults.find(function (x) { return x.id === id; }) ||
        watchExtra.find(function (x) { return x.id === id; }) || null;
}
function saveWatchlist() { localStorage.setItem('coinradar_watchlist', JSON.stringify(watchlist)); }
function toggleWatchlistById(id) {
    var c = findById(id);
    if (c) {
        var s = symOf(c);
        var i = watchlist.indexOf(s);
        if (i > -1) watchlist.splice(i, 1);
        else {
            var j = watchlist.indexOf(c.id);
            if (j > -1) watchlist.splice(j, 1);
            watchlist.push(s);
        }
    } else {
        var k = watchlist.indexOf(id);
        if (k > -1) watchlist.splice(k, 1); else watchlist.push(id);
    }
    saveWatchlist();
    displayCryptoData();
    updateLoadMore();
}
async function findCoinGeckoId(symbol) {
    var sym = String(symbol || '').toUpperCase();
    if (!sym) return null;
    if (cgIdCache[sym]) return cgIdCache[sym];
    try {
        var s = await fetchWithRetry('https://api.coingecko.com/api/v3/search?query=' + encodeURIComponent(sym));
        var coins = s.coins || [];
        var hit = null;
        for (var i = 0; i < coins.length; i++) {
            if (String(coins[i].symbol || '').toUpperCase() === sym) { hit = coins[i].id; break; }
        }
        if (!hit && coins.length) hit = coins[0].id;
        if (hit) cgIdCache[sym] = hit;
        return hit;
    } catch (e) { return null; }
}
function minimalDetails(row) {
    var p = row.current_price;
    return {
        name: row.name, symbol: row.symbol, market_cap_rank: row.market_cap_rank,
        image: { large: row.image || iconUrl(row.symbol) },
        description: { ru: '', en: '' },
        links: { homepage: [], explorer: [], twitter_screen_name: '' },
        platforms: {},
        market_data: {
            current_price: { usd: p, eur: p, rub: p },
            price_change_percentage_24h: row.price_change_percentage_24h || 0,
            price_change_percentage_7d: row.price_change_percentage_7d_in_currency || 0,
            market_cap: { usd: row.market_cap, eur: row.market_cap, rub: row.market_cap },
            total_volume: { usd: 0, eur: 0, rub: 0 },
            ath: { usd: 0, eur: 0, rub: 0 }
        }
    };
}
async function ensureWatchlistData() {
    watchExtra = [];
    var have = {};
    currentData.forEach(function (c) { have[symOf(c)] = 1; have[c.id] = 1; });
    var syms = [];
    watchlist.forEach(function (key) {
        if (have[key]) return;
        var id = idBySymbol[key] || null;
        if (id && have[id]) return;
        if (syms.indexOf(key) === -1) syms.push(key);
    });
    if (!syms.length) { displayCryptoData(); return; }
    syms = syms.slice(0, 20);
    var ids = [];
    for (var i = 0; i < syms.length; i++) {
        var gid = await findCoinGeckoId(syms[i]);
        if (gid && ids.indexOf(gid) === -1) ids.push(gid);
    }
    var rows = [];
    if (ids.length) {
        try {
            var m = await fetchWithRetry(
                'https://api.coingecko.com/api/v3/coins/markets?vs_currency=' + currentCurrency +
                '&ids=' + ids.join(',') + '&sparkline=true&price_change_percentage=24h,7d');
            rememberSpark(m);
            rows = m.map(attachSpark);
        } catch (e) { rows = []; }
    }
    if (!rows.length && syms.length) {
        syms.forEach(function (sym) {
            var cached = sparkCache[sym.toLowerCase()];
            if (cached) {
                rows.push({
                    id: 'watchlist-' + sym,
                    symbol: sym,
                    name: sym,
                    market_cap_rank: null,
                    current_price: null,
                    price_change_percentage_24h: null,
                    price_change_percentage_7d_in_currency: null,
                    market_cap: null,
                    image: cached.image || iconUrl(sym),
                    sparkline_in_7d: cached.spark ? { price: cached.spark } : null
                });
            }
        });
    }
    watchExtra = rows;
    rememberIds(rows);
    displayCryptoData();
}

function displayCryptoData() {
    var tbody = document.getElementById('cryptoList');
    tbody.innerHTML = '';
    var base = searchMode ? searchResults : (showWatchlistOnly ? currentData.concat(watchExtra) : currentData);
    var filtered = base;
    if (showWatchlistOnly) filtered = filtered.filter(isWatched);
    var searchTerm = document.getElementById('searchInput').value.toLowerCase();
    if (searchTerm && !searchMode) {
        filtered = filtered.filter(function (c) {
            return c.name.toLowerCase().includes(searchTerm) || c.symbol.toLowerCase().includes(searchTerm);
        });
    }
    if (sortCol >= 0) {
        var keys = ['name', 'current_price', 'price_change_percentage_24h',
            'price_change_percentage_7d_in_currency', null, 'market_cap', null];
        var key = keys[sortCol];
        if (key) {
            filtered = filtered.slice().sort(function (a, b) {
                var va = a[key], vb = b[key];
                if (va === null || va === undefined) return 1;
                if (vb === null || vb === undefined) return -1;
                if (typeof va === 'string') { va = va.toLowerCase(); vb = vb.toLowerCase(); }
                if (va < vb) return sortAsc ? -1 : 1;
                if (va > vb) return sortAsc ? 1 : -1;
                return 0;
            });
        }
    }
    filtered.forEach(function (crypto) {
        var row = tbody.insertRow();
        if (crypto.flash) row.classList.add(crypto.flash === 'up' ? 'flash-up' : 'flash-down');
        var nameCell = row.insertCell();
        nameCell.className = 'crypto-name';
        var letter = (crypto.symbol || '?').toUpperCase()[0];
        var bg = colorForSymbol(crypto.symbol);
        nameCell.innerHTML =
            '<div class="crypto-rank">' + (crypto.market_cap_rank || '-') + '</div>' +
            '<div class="crypto-icon" style="background:' + bg + ';" id="icon-' + crypto.id + '">' + letter + '</div>' +
            '<span><strong>' + crypto.name + '</strong> <span style="color: var(--text-secondary);">' + crypto.symbol.toUpperCase() + '</span></span>';
        if (crypto.image) {
            var img = new Image();
            img.referrerPolicy = 'no-referrer';
            img.onload = function () {
                var icon = document.getElementById('icon-' + crypto.id);
                if (icon) icon.outerHTML = '<img class="crypto-img" src="' + crypto.image + '" alt="' + crypto.name + '" referrerpolicy="no-referrer">';
            };
            img.onerror = function () { };
            img.src = crypto.image;
        }
        row.insertCell().textContent = formatPrice(crypto.current_price);
        var c24 = crypto.price_change_percentage_24h;
        var cell24 = row.insertCell();
        cell24.textContent = formatChange(c24);
        cell24.className = c24 >= 0 ? 'positive' : 'negative';
        var c7 = crypto.price_change_percentage_7d_in_currency;
        var cell7 = row.insertCell();
        cell7.textContent = formatChange(c7);
        cell7.className = c7 >= 0 ? 'positive' : 'negative';
        var spark = crypto.sparkline_in_7d && crypto.sparkline_in_7d.price;
        row.insertCell().innerHTML = makeSparkline(spark);
        row.insertCell().textContent = formatMarketCap(crypto.market_cap);
        var starCell = row.insertCell();
        starCell.innerHTML = '<button class="watchlist-star" data-id="' + crypto.id + '">' + (isWatched(crypto) ? '⭐' : '☆') + '</button>';
        starCell.firstChild.addEventListener('click', function (e) {
            e.stopPropagation();
            toggleWatchlistById(crypto.id);
        });
        row.addEventListener('click', function (e) {
            if (!e.target.classList.contains('watchlist-star')) {
                history.pushState(null, '', '/' + crypto.symbol.toLowerCase());
                openCoinPage(crypto.id);
            }
        });
    });
    attachSparklineTooltips();
    updateSortArrows();
}
function updateSortArrows() {
    document.querySelectorAll('#cryptoTable th[data-col]').forEach(function (th, i) {
        var arrow = th.querySelector('.sort-arrow');
        if (!arrow) return;
        th.classList.remove('sorted');
        if (sortCol === i) { th.classList.add('sorted'); arrow.textContent = sortAsc ? '↑' : '↓'; }
        else arrow.textContent = '⇅';
    });
}
function makeSparkline(prices) {
    if (!prices || prices.length === 0) return '-';
    var width = 100, height = 32;
    var min = prices[0], max = prices[0];
    for (var i = 1; i < prices.length; i++) {
        if (prices[i] < min) min = prices[i];
        if (prices[i] > max) max = prices[i];
    }
    var range = max - min || 1;
    var step = width / (prices.length - 1);
    var isUp = prices[prices.length - 1] >= prices[0];
    var color = isUp ? 'var(--positive)' : 'var(--negative)';
    var path = 'M 0 ' + (height - ((prices[0] - min) / range) * height);
    for (var j = 1; j < prices.length; j++) {
        path += ' L ' + (j * step) + ' ' + (height - ((prices[j] - min) / range) * height);
    }
    return '<svg class="sparkline" width="' + width + '" height="' + height + '" viewBox="0 0 ' + width + ' ' + height + '" data-prices="' + JSON.stringify(prices) + '"><path d="' + path + '" fill="none" stroke="' + color + '" stroke-width="1.5"/></svg>';
}
function attachSparklineTooltips() {
    document.querySelectorAll('.sparkline').forEach(function (svg) {
        if (svg._bound) return;
        svg._bound = true;
        var prices;
        try { prices = JSON.parse(svg.dataset.prices); } catch (e) { return; }
        if (!prices || !prices.length) return;
        svg.addEventListener('mousemove', function (e) {
            var r = svg.getBoundingClientRect();
            var ratio = (e.clientX - r.left) / r.width;
            var idx = Math.round(ratio * (prices.length - 1));
            idx = Math.max(0, Math.min(prices.length - 1, idx));
            showGlobalTooltip(e.clientX, e.clientY, formatPrice(prices[idx]));
        });
        svg.addEventListener('mouseleave', hideGlobalTooltip);
    });
}
function displayLeaders() {
    var valid = leadersBase.filter(function (c) { return c.price_change_percentage_24h !== null && c.price_change_percentage_24h !== undefined; });
    var gainers = valid.slice().sort(function (a, b) { return b.price_change_percentage_24h - a.price_change_percentage_24h; }).slice(0, 3);
    var losers = valid.slice().sort(function (a, b) { return a.price_change_percentage_24h - b.price_change_percentage_24h; }).slice(0, 3);
    function render(arr, cls, sign) {
        return arr.map(function (c) {
            var letter = (c.symbol || '?').toUpperCase()[0];
            var bg = colorForSymbol(c.symbol);
            var icon = c.image
                ? '<img class="leader-icon" src="' + c.image + '" alt="' + c.name + '" referrerpolicy="no-referrer" onerror="this.outerHTML=\'<div class=&quot;leader-icon-fallback&quot; style=&quot;background:' + bg + '&quot;>' + letter + '</div>\'">'
                : '<div class="leader-icon-fallback" style="background:' + bg + '">' + letter + '</div>';
            return '<div class="leader-item" onclick="openCoinPage(\'' + c.id + '\')">' + icon +
                '<span class="leader-name">' + c.name + ' (' + c.symbol.toUpperCase() + ')</span>' +
                '<span class="leader-change ' + cls + '">' + sign + c.price_change_percentage_24h.toFixed(2) + '%</span></div>';
        }).join('');
    }
    document.getElementById('topGainers').innerHTML = render(gainers, 'positive', '+');
    document.getElementById('topLosers').innerHTML = render(losers, 'negative', '');
}

function symbolForId(id) {
    var c = findById(id);
    return c ? c.symbol : null;
}
async function fetchDetails(id) {
    try {
        return await fetchWithRetry('https://api.coingecko.com/api/v3/coins/' + id +
            '?localization=true&tickers=false&market_data=true&community_data=false&developer_data=false');
    } catch (e) { }
    var sym = symbolForId(id);
    if (sym) {
        var gid = await findCoinGeckoId(sym);
        if (gid) {
            try {
                return await fetchWithRetry('https://api.coingecko.com/api/v3/coins/' + gid +
                    '?localization=true&tickers=false&market_data=true&community_data=false&developer_data=false');
            } catch (e2) { }
        }
    }
    var row = findById(id);
    if (row) return minimalDetails(row);
    throw new Error('no details source');
}
async function openCoinPage(id) {
    currentCoinId = id;
    currentChartDays = 7;
    chartLoading = false;
    document.getElementById('mainView').style.display = 'none';
    document.getElementById('coinView').style.display = 'block';
    document.getElementById('coinContent').innerHTML = '<div class="loading">Загрузка данных монеты...</div>';
    var details = null;
    try { details = await fetchDetails(id); }
    catch (e) { document.getElementById('coinContent').innerHTML = '<div class="loading">Ошибка загрузки</div>'; return; }
    renderCoinPage(details, getDescription(details));
    await loadChart(id, 7);
}
async function openCoinBySymbol(symbol) {
    var sym = symbol.toUpperCase();
    var coin = currentData.find(function (c) { return c.symbol.toUpperCase() === sym; });
    if (!coin) {
        var gid = await findCoinGeckoId(sym);
        if (gid) coin = { id: gid, symbol: sym, name: sym };
    }
    if (coin) {
        history.replaceState(null, '', '/' + sym.toLowerCase());
        openCoinPage(coin.id);
    } else {
        document.getElementById('mainView').style.display = 'none';
        document.getElementById('coinView').style.display = 'block';
        document.getElementById('coinContent').innerHTML = '<div class="loading">Монета не найдена</div>';
    }
}
function renderCoinPage(details, descText) {
    var md = details.market_data;
    var contract = getContractInfo(details);
    var twitter = details.links && details.links.twitter_screen_name;
    var explorerFallback = (details.links && details.links.explorer && details.links.explorer[0]) || '';
    var contractHtml;
    if (contract) {
        contractHtml = '<div class="contract-chip">' +
            '<span class="contract-net">Контракт · <b>' + contract.network + '</b></span>' +
            '<span class="contract-addr" data-full="' + contract.address + '" title="Клик — скопировать" onclick="copyContract(this)">' + shortAddr(contract.address) + '</span>' +
            (contract.explorerUrl ? '<a class="contract-exp" href="' + contract.explorerUrl + '" target="_blank" rel="noopener">🔗 ' + contract.explorerName + '</a>' : '') +
            '</div>';
    } else contractHtml = '<div class="contract-none">Нативный токен — не имеет адреса контракта</div>';
    var explorerLink = (contract && contract.explorerUrl)
        ? '<a href="' + contract.explorerUrl + '" target="_blank" rel="noopener">🔗 Explorer</a>'
        : (explorerFallback ? '<a href="' + explorerFallback + '" target="_blank" rel="noopener">🔗 Explorer</a>' : '');
    document.getElementById('coinContent').innerHTML =
        '<div class="coin-header">' +
        '<img src="' + iconUrl(details.symbol) + '" alt="' + details.name + '" referrerpolicy="no-referrer" onerror="this.style.display=\'none\'">' +
        '<div><h2>' + details.name + ' <span class="symbol">' + details.symbol.toUpperCase() + '</span></h2>' +
        '<p style="color: var(--text-secondary); font-size: 0.9em;">Ранг #' + details.market_cap_rank + '</p></div></div>' +
        contractHtml +
        '<div class="coin-stats">' +
        '<div class="stat-card"><div class="stat-label">Цена</div><div class="stat-value">' + formatPrice(md.current_price[currentCurrency]) + '</div></div>' +
        '<div class="stat-card"><div class="stat-label">24ч изменение</div><div class="stat-value ' + (md.price_change_percentage_24h >= 0 ? 'positive' : 'negative') + '">' + formatChange(md.price_change_percentage_24h) + '</div></div>' +
        '<div class="stat-card"><div class="stat-label">7д изменение</div><div class="stat-value ' + (md.price_change_percentage_7d >= 0 ? 'positive' : 'negative') + '">' + formatChange(md.price_change_percentage_7d) + '</div></div>' +
        '<div class="stat-card"><div class="stat-label">Капитализация</div><div class="stat-value">' + formatMarketCap(md.market_cap[currentCurrency]) + '</div></div>' +
        '<div class="stat-card"><div class="stat-label">Объём 24ч</div><div class="stat-value">' + formatMarketCap(md.total_volume[currentCurrency]) + '</div></div>' +
        '<div class="stat-card"><div class="stat-label">ATH</div><div class="stat-value">' + formatPrice(md.ath[currentCurrency]) + '</div></div>' +
        '</div>' +
        '<div class="chart-container"><h3>График</h3>' +
        '<div class="chart-periods">' +
        '<button class="period-btn" data-days="1">1Д</button>' +
        '<button class="period-btn active" data-days="7">1Н</button>' +
        '<button class="period-btn" data-days="30">1М</button>' +
        '</div><canvas id="coinChart"></canvas></div>' +
        '<div class="coin-description"><h3>Описание</h3><p>' + descText + '</p>' +
        '<div class="coin-links">' +
        (details.links.homepage[0] ? '<a href="' + details.links.homepage[0] + '" target="_blank" rel="noopener">🌐 Официальный сайт</a>' : '') +
        explorerLink +
        (twitter ? '<a href="https://x.com/' + twitter + '" target="_blank" rel="noopener">🐦 X.com</a>' : '') +
        '</div></div>';
    document.querySelectorAll('.period-btn').forEach(function (btn) {
        btn.addEventListener('click', function () {
            if (chartLoading) return;
            document.querySelectorAll('.period-btn').forEach(function (b) { b.classList.remove('active'); });
            btn.classList.add('active');
            var days = parseInt(btn.dataset.days, 10);
            currentChartDays = days;
            loadChart(currentCoinId, days);
        });
    });
}

function minMax(values) {
    var min = values[0], max = values[0];
    for (var i = 1; i < values.length; i++) {
        if (values[i] < min) min = values[i];
        if (values[i] > max) max = values[i];
    }
    return { min: min, max: max };
}
function thinPoints(points) {
    if (points.length > 500) {
        var step = Math.ceil(points.length / 500);
        return points.filter(function (_, i) { return i % step === 0; });
    }
    return points;
}
async function binancePoints(symbol, days) {
    var cfg = days === 1 ? { interval: '15m', limit: 96 } : days === 7 ? { interval: '1h', limit: 168 } : { interval: '4h', limit: 180 };
    var url = 'https://api.binance.com/api/v3/klines?symbol=' + symbol.toUpperCase() + 'USDT&interval=' + cfg.interval + '&limit=' + cfg.limit;
    var arr = await fetchWithRetry(url);
    if (!Array.isArray(arr) || !arr.length) throw new Error('binance empty');
    return arr.map(function (k) { return [k[0], usdTo(parseFloat(k[4]))]; });
}
async function cryptoComparePoints(symbol, days) {
    var type = days === 30 ? 'histoday' : 'histohour';
    var limit = days === 1 ? 24 : days === 7 ? 168 : 30;
    var url = 'https://min-api.cryptocompare.com/data/v2/' + type + '?fsym=' + symbol.toUpperCase() + '&tsym=USD&limit=' + limit;
    var j = await fetchWithRetry(url);
    var rows = j && j.Data && j.Data.Data;
    if (!rows || !rows.length) throw new Error('cc empty');
    return rows.map(function (d) { return [d.time * 1000, usdTo(d.close)]; });
}
function saveChartCache(symbol, days, points) {
    try {
        var cache = JSON.parse(localStorage.getItem(CHART_CACHE_KEY) || '{}');
        cache[symbol + '_' + days] = { ts: Date.now(), points: points };
        localStorage.setItem(CHART_CACHE_KEY, JSON.stringify(cache));
    } catch (e) { }
}
function loadChartCache(symbol, days) {
    try {
        var cache = JSON.parse(localStorage.getItem(CHART_CACHE_KEY) || '{}');
        var entry = cache[symbol + '_' + days];
        if (entry && Date.now() - entry.ts < CHART_CACHE_TTL) {
            return entry.points;
        }
    } catch (e) { }
    return null;
}
async function fetchChartPoints(id, days) {
    var sym = symbolForId(id);
    var cached = sym ? loadChartCache(sym, days) : null;
    var attempts = [];
    if (chartSource === 'coingecko') attempts.push({ src: 'coingecko', id: id });
    if (sym) attempts.push({ src: 'binance', sym: sym });
    if (sym) attempts.push({ src: 'cryptocompare', sym: sym });
    if (chartSource !== 'coingecko') attempts.push({ src: 'coingecko', id: id });
    for (var i = 0; i < attempts.length; i++) {
        var a = attempts[i];
        try {
            var pts;
            if (a.src === 'coingecko') {
                var d = await fetchWithRetry('https://api.coingecko.com/api/v3/coins/' + a.id + '/market_chart?vs_currency=' + currentCurrency + '&days=' + days);
                if (d && d.prices && d.prices.length) pts = thinPoints(d.prices); else throw new Error('cg empty');
                chartSource = 'coingecko';
            } else if (a.src === 'binance') {
                pts = thinPoints(await binancePoints(a.sym, days));
                chartSource = 'binance';
            } else {
                pts = thinPoints(await cryptoComparePoints(a.sym, days));
                chartSource = 'cryptocompare';
            }
            localStorage.setItem('coinradar_chart_src', chartSource);
            if (sym) saveChartCache(sym, days, pts);
            return pts;
        } catch (e) { }
    }
    if (cached) return cached;
    throw new Error('no chart source');
}
function drawChart(points) {
    var canvas = document.getElementById('coinChart');
    if (!canvas || !points || !points.length) return;
    var ctx = canvas.getContext('2d');
    var rect = canvas.getBoundingClientRect();
    var dpr = window.devicePixelRatio || 1;
    canvas.width = rect.width * dpr;
    canvas.height = rect.height * dpr;
    ctx.scale(dpr, dpr);
    var width = rect.width, height = rect.height;
    var padding = { top: 20, right: 20, bottom: 40, left: 70 };
    var chartWidth = width - padding.left - padding.right;
    var chartHeight = height - padding.top - padding.bottom;
    var prices = points.map(function (p) { return p[1]; });
    var times = points.map(function (p) { return p[0]; });
    var mm = minMax(prices);
    var minPrice = mm.min, maxPrice = mm.max;
    var priceRange = maxPrice - minPrice || 1;
    var isUp = prices[prices.length - 1] >= prices[0];
    var styles = getComputedStyle(document.body);
    var lineColor = isUp ? (styles.getPropertyValue('--positive').trim() || '#10b981') : (styles.getPropertyValue('--negative').trim() || '#ef4444');
    var labelColor = styles.getPropertyValue('--text-secondary').trim() || '#64748b';
    var gridColor = 'rgba(148, 163, 184, 0.15)';
    ctx.clearRect(0, 0, width, height);
    ctx.font = '11px -apple-system, sans-serif';
    var gridLines = 5;
    ctx.textAlign = 'right';
    ctx.textBaseline = 'middle';
    for (var i = 0; i <= gridLines; i++) {
        var price = minPrice + (priceRange * i / gridLines);
        var y = padding.top + chartHeight - (chartHeight * i / gridLines);
        ctx.strokeStyle = gridColor; ctx.lineWidth = 1;
        ctx.beginPath(); ctx.moveTo(padding.left, y); ctx.lineTo(width - padding.right, y); ctx.stroke();
        ctx.fillStyle = labelColor;
        var label;
        if (price >= 1000) label = '$' + (price / 1000).toFixed(1) + 'k';
        else if (price >= 1) label = '$' + price.toFixed(2);
        else if (price >= 0.01) label = '$' + price.toFixed(4);
        else label = '$' + price.toPrecision(3);
        ctx.fillText(label, padding.left - 10, y);
    }
    var dateLabels = 6;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'top';
    for (var t = 0; t <= dateLabels; t++) {
        var idx = Math.floor(t * (points.length - 1) / dateLabels);
        var x = padding.left + (chartWidth * t / dateLabels);
        var date = new Date(times[idx]);
        ctx.strokeStyle = gridColor; ctx.lineWidth = 1;
        ctx.beginPath(); ctx.moveTo(x, padding.top); ctx.lineTo(x, height - padding.bottom); ctx.stroke();
        ctx.fillStyle = labelColor;
        var dl;
        if (currentChartDays === 1) dl = date.toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit' });
        else dl = date.toLocaleDateString('ru-RU', { day: 'numeric', month: 'short' });
        ctx.fillText(dl, x, height - padding.bottom + 10);
    }
    function getX(i) { return padding.left + (chartWidth * i / (points.length - 1)); }
    function getY(p) { return padding.top + chartHeight - (chartHeight * (p - minPrice) / priceRange); }
    var gradient = ctx.createLinearGradient(0, padding.top, 0, height - padding.bottom);
    if (isUp) { gradient.addColorStop(0, 'rgba(16,185,129,0.2)'); gradient.addColorStop(1, 'rgba(16,185,129,0)'); }
    else { gradient.addColorStop(0, 'rgba(239,68,68,0.2)'); gradient.addColorStop(1, 'rgba(239,68,68,0)'); }
    ctx.beginPath();
    ctx.moveTo(getX(0), height - padding.bottom);
    for (var a = 0; a < points.length; a++) ctx.lineTo(getX(a), getY(prices[a]));
    ctx.lineTo(getX(points.length - 1), height - padding.bottom);
    ctx.closePath(); ctx.fillStyle = gradient; ctx.fill();
    ctx.beginPath();
    ctx.moveTo(getX(0), getY(prices[0]));
    for (var b = 1; b < points.length; b++) ctx.lineTo(getX(b), getY(prices[b]));
    ctx.strokeStyle = lineColor; ctx.lineWidth = 2; ctx.lineJoin = 'round'; ctx.lineCap = 'round'; ctx.stroke();
    canvas._chartData = { points: points, padding: padding, chartWidth: chartWidth, chartHeight: chartHeight, minPrice: minPrice, priceRange: priceRange };
}
function setupChartTooltip() {
    var canvas = document.getElementById('coinChart');
    if (!canvas || !canvas._chartData) return;
    if (canvas._tooltipBound) return;
    canvas._tooltipBound = true;
    var container = canvas.parentElement;
    var crosshair = document.createElement('div'); crosshair.className = 'chart-crosshair'; container.appendChild(crosshair);
    var tooltip = document.createElement('div'); tooltip.className = 'chart-tooltip'; container.appendChild(tooltip);
    canvas.addEventListener('mousemove', function (e) {
        var data = canvas._chartData;
        if (!data) return;
        var rect = canvas.getBoundingClientRect();
        var x = e.clientX - rect.left, y = e.clientY - rect.top;
        if (x < data.padding.left || x > rect.width - data.padding.right || y < data.padding.top || y > rect.height - data.padding.bottom) {
            crosshair.style.opacity = '0'; tooltip.style.opacity = '0'; return;
        }
        var ratio = (x - data.padding.left) / data.chartWidth;
        var idx = Math.round(ratio * (data.points.length - 1));
        idx = Math.max(0, Math.min(data.points.length - 1, idx));
        var point = data.points[idx];
        var price = point[1], time = new Date(point[0]);
        var chartX = data.padding.left + (data.chartWidth * idx / (data.points.length - 1));
        var chartY = data.padding.top + data.chartHeight - (data.chartHeight * (price - data.minPrice) / data.priceRange);
        crosshair.style.left = chartX + 'px'; crosshair.style.opacity = '1';
        var dateStr = time.toLocaleString('ru-RU', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
        tooltip.innerHTML = '<div class="tt-price">' + formatPrice(price) + '</div><div class="tt-date">' + dateStr + '</div>';
        tooltip.style.opacity = '1';
        var ttLeft = chartX + 15;
        if (ttLeft + tooltip.offsetWidth > rect.width) ttLeft = chartX - tooltip.offsetWidth - 15;
        var ttTop = chartY - tooltip.offsetHeight - 10;
        if (ttTop < 0) ttTop = chartY + 15;
        tooltip.style.left = ttLeft + 'px'; tooltip.style.top = ttTop + 'px';
    });
    canvas.addEventListener('mouseleave', function () { crosshair.style.opacity = '0'; tooltip.style.opacity = '0'; });
}
async function loadChart(id, days) {
    if (chartLoading) return;
    chartLoading = true;
    var canvas = document.getElementById('coinChart');
    if (!canvas) { chartLoading = false; return; }
    var container = canvas.parentElement;
    container.querySelectorAll('.chart-error').forEach(function (el) { el.remove(); });
    canvas.style.display = 'block';
    try {
        var points = await fetchChartPoints(id, days);
        drawChart(points);
        setupChartTooltip();
    } catch (e) {
        canvas.style.display = 'none';
        var errDiv = document.createElement('div');
        errDiv.className = 'chart-error';
        errDiv.textContent = 'График недоступен. Попробуйте другой период.';
        container.appendChild(errDiv);
    } finally { chartLoading = false; }
}
function closeCoinPage() {
    history.pushState(null, '', '/');
    document.getElementById('mainView').style.display = 'block';
    document.getElementById('coinView').style.display = 'none';
    hideGlobalTooltip();
}

document.querySelectorAll('#cryptoTable th[data-col]').forEach(function (th, i) {
    th.addEventListener('click', function () {
        if (sortCol === i) sortAsc = !sortAsc; else { sortCol = i; sortAsc = true; }
        displayCryptoData();
    });
});
var searchInput = document.getElementById('searchInput');
var clearBtn = document.getElementById('clearSearch');
searchInput.addEventListener('input', function () {
    var term = searchInput.value.trim();
    clearBtn.style.display = term ? 'flex' : 'none';
    if (searchTimer) clearTimeout(searchTimer);
    if (!term) {
        searchMode = false; searchResults = []; setBanner('');
        displayCryptoData(); updateLoadMore(); return;
    }
    var local = currentData.filter(function (c) {
        return c.name.toLowerCase().includes(term.toLowerCase()) || c.symbol.toLowerCase().includes(term.toLowerCase());
    });
    if (local.length) {
        searchMode = false; searchResults = []; setBanner('');
        displayCryptoData(); updateLoadMore();
    } else {
        searchTimer = setTimeout(function () { globalSearch(term); }, 400);
    }
});
clearBtn.addEventListener('click', function () {
    searchInput.value = ''; clearBtn.style.display = 'none';
    searchMode = false; searchResults = []; setBanner('');
    displayCryptoData(); updateLoadMore(); searchInput.focus();
});
document.getElementById('currencySelect').addEventListener('change', function (e) {
    currentCurrency = e.target.value;
    searchMode = false; searchResults = []; setBanner('');
    fetchCryptoData();
});
document.getElementById('watchlistToggle').addEventListener('click', function () {
    showWatchlistOnly = !showWatchlistOnly;
    document.getElementById('watchlistToggle').classList.toggle('active');
    if (showWatchlistOnly) ensureWatchlistData();
    else { watchExtra = []; displayCryptoData(); }
    updateLoadMore();
});
document.getElementById('backButton').addEventListener('click', closeCoinPage);

function parseRoute() {
    var params = new URLSearchParams(window.location.search);
    var coin = params.get('coin');
    if (coin) {
        history.replaceState(null, '', '/' + coin.toLowerCase());
        return { type: 'coin', symbol: coin.toLowerCase() };
    }
    return { type: 'market' };
}
function handleRoute() {
    var route = parseRoute();
    if (route.type === 'coin') {
        openCoinBySymbol(route.symbol);
    }
}
window.addEventListener('popstate', function () {
    var route = parseRoute();
    if (route.type === 'coin') {
        openCoinBySymbol(route.symbol);
    } else {
        closeCoinPage();
    }
});

loadMarketsCache();
initExtraUI();
fetchCryptoData();
loadFx();
handleRoute();
setInterval(fetchCryptoData, 90000);
setInterval(loadFx, FX_CACHE_TTL);

var RSS_SOURCES = { forklog: { name: 'ForkLog', url: 'https://forklog.com/feed/' } };
var RSS_CACHE_KEY = 'coinradar_news_cache_v5';
var RSS_CACHE_TTL = 15 * 60 * 1000;
var newsLoaded = false;
var allNewsItems = [];
function parseRssXml(xmlText) {
    var doc = new DOMParser().parseFromString(xmlText, 'text/xml');
    if (doc.getElementsByTagName('parsererror').length) throw new Error('bad xml');
    var nodes = doc.getElementsByTagName('item');
    var out = [];
    for (var i = 0; i < nodes.length && i < 20; i++) {
        var it = nodes[i];
        var get = function (tag) {
            var el = it.getElementsByTagName(tag)[0];
            return el ? (el.textContent || '') : '';
        };
        out.push({ title: get('title'), link: get('link'), pubDate: get('pubDate'), content: get('description') });
    }
    if (!out.length) throw new Error('no items');
    return out;
}
async function fetchNewsRaw() {
    var url = RSS_SOURCES.forklog.url;
    var attempts = [
        function () {
            return fetch('https://api.rss2json.com/v1/api.json?rss_url=' + encodeURIComponent(url))
                .then(function (r) { return r.json(); })
                .then(function (data) {
                    if (data.status !== 'ok' || !data.items || !data.items.length) throw new Error('rss2json bad');
                    return data.items.map(function (item) {
                        return { title: item.title, link: item.link, pubDate: item.pubDate, content: item.content || item.description || '' };
                    });
                });
        },
        function () {
            return fetch('https://api.allorigins.win/get?url=' + encodeURIComponent(url))
                .then(function (r) { return r.json(); })
                .then(function (data) {
                    if (!data || !data.contents) throw new Error('allorigins bad');
                    return parseRssXml(data.contents);
                });
        },
        function () {
            return fetch('https://corsproxy.io/?url=' + encodeURIComponent(url))
                .then(function (r) { return r.text(); })
                .then(function (text) { return parseRssXml(text); });
        }
    ];
    for (var i = 0; i < attempts.length; i++) {
        try { return await attempts[i](); } catch (e) { }
    }
    throw new Error('all news proxies failed');
}
async function loadNews(force) {
    var container = document.getElementById('newsList');
    if (!force) {
        var cached = JSON.parse(localStorage.getItem(RSS_CACHE_KEY) || 'null');
        if (cached && (Date.now() - cached.ts < RSS_CACHE_TTL) && Array.isArray(cached.items) && cached.items.length) {
            allNewsItems = cached.items;
            allNewsItems.forEach(function (n, i) { n.uid = i; });
            renderNews();
            newsLoaded = true;
            return;
        }
    }
    container.innerHTML = '<div class="loading">Загрузка новостей...</div>';
    try {
        var items = await fetchNewsRaw();
        allNewsItems = items.map(function (it) {
            return { source: 'forklog', sourceName: 'ForkLog', title: it.title, link: it.link, pubDate: it.pubDate, content: it.content || '' };
        });
        allNewsItems.sort(function (a, b) { return new Date(b.pubDate) - new Date(a.pubDate); });
        allNewsItems.forEach(function (n, i) { n.uid = i; });
        try { localStorage.setItem(RSS_CACHE_KEY, JSON.stringify({ ts: Date.now(), items: allNewsItems })); } catch (e) { }
        renderNews();
        newsLoaded = true;
    } catch (e) {
        container.innerHTML = '<div class="news-empty">Не удалось загрузить новости. <button id="newsRetry" class="watchlist-btn" style="margin-left:10px;">Повторить</button></div>';
        var btn = document.getElementById('newsRetry');
        if (btn) btn.addEventListener('click', function () { loadNews(true); });
    }
}
function stripHtml(html) {
    var tmp = document.createElement('div');
    tmp.innerHTML = html || '';
    return (tmp.textContent || tmp.innerText || '').trim();
}
function renderNews() {
    var container = document.getElementById('newsList');
    if (allNewsItems.length === 0) {
        container.innerHTML = '<div class="news-empty">Не удалось загрузить новости. Попробуйте позже.</div>';
        return;
    }
    container.innerHTML = allNewsItems.map(function (n) {
        var date = new Date(n.pubDate).toLocaleDateString('ru-RU', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
        var excerpt = stripHtml(n.content).slice(0, 150);
        return '<div class="news-card" onclick="openArticle(' + n.uid + ')">' +
            '<span class="news-source">' + n.sourceName + '</span>' +
            '<div class="news-title">' + n.title + '</div>' +
            '<div class="news-excerpt">' + excerpt + (excerpt.length >= 150 ? '…' : '') + '</div>' +
            '<div class="news-meta"><span class="news-date">' + date + '</span><span class="news-read-more">Читать →</span></div></div>';
    }).join('');
}
function openArticle(uid) {
    var article = allNewsItems.find(function (n) { return n.uid === uid; });
    if (!article) return;
    document.querySelectorAll('.view').forEach(function (v) { v.classList.remove('active'); });
    document.getElementById('view-article').classList.add('active');
    window.scrollTo({ top: 0, behavior: 'smooth' });
    var container = document.getElementById('articleContent');
    var date = new Date(article.pubDate).toLocaleDateString('ru-RU', { day: 'numeric', month: 'long', year: 'numeric', hour: '2-digit', minute: '2-digit' });
    container.innerHTML = '<h1>' + article.title + '</h1>' +
        '<div class="post-meta-bar"><span>' + article.sourceName + '</span><span>' + date + '</span></div>' +
        '<div class="post-content">' + article.content + '</div>' +
        '<a href="' + article.link + '" target="_blank" rel="noopener" class="news-source-link">Источник: ' + article.sourceName + ' →</a>';
}
document.getElementById('backToNews').addEventListener('click', function () { switchView('news'); });
