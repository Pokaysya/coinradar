console.log('CoinRadar script v20 loaded');
var currentData = [];
var leadersBase = [];
var watchlist = JSON.parse(localStorage.getItem('coinradar_watchlist') || '[]');
var currentCurrency = 'usd';
var showWatchlistOnly = false;
var sortCol = null;
var sortAsc = true;
var SORT_KEYS = {
    name: 'name',
    price: 'current_price',
    change24: 'price_change_percentage_24h',
    change7: 'price_change_percentage_7d_in_currency',
    marketCap: 'market_cap'
};
var visibleCount = 100;
var fxRates = null;
var currentCoinId = null;
var currentCoinDays = 7;
var chartLoading = false;
var lastDetails = null;
var dataTimestamp = null;
var currentFxDays = 7;
var newsLoaded = false;
var allNewsItems = [];
var serverDesc = null;
var serverDescPromise = null;
var LIVE_STALE_MS = 45 * 60 * 1000;
var LIVE_RETRY_MS = 10 * 60 * 1000;
var liveBusy = false;
var lastLiveTry = 0;
var listScrollY = 0;

var currencySymbols = { usd: '$', eur: '€', rub: '₽' };
var globalTooltip = document.getElementById('tooltip');
var CHART_CACHE_KEY = 'coinradar_chart_cache';
var DESC_CACHE_KEY = 'coinradar_desc_cache';
var CHART_TTL = 30 * 60 * 1000;
var DESC_TTL = 7 * 24 * 60 * 60 * 1000;

function num(v) { var n = Number(v); return isFinite(n) ? n : null; }
function usdTo(v) {
    if (!fxRates) return v;
    if (currentCurrency === 'eur') return v / fxRates.eur_usd;
    if (currentCurrency === 'rub') return v * fxRates.usd_rub;
    return v;
}
function iconUrl(symbol) {
    return 'https://raw.githubusercontent.com/spothq/cryptocurrency-icons/master/128/color/' + String(symbol || '').toLowerCase() + '.png';
}
function slugOf(symbol) {
    return String(symbol || '').toLowerCase().replace(/[^a-z0-9_-]/g, '');
}
function symOf(c) { return String((c && c.symbol) || '').toUpperCase(); }
function escHtml(s) {
    return String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}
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

function initAppShell() {
    if (document.getElementById('appShell')) return document.getElementById('appShell');
    var shell = document.createElement('div');
    shell.id = 'appShell';
    var keep = { tooltip: 1, toast: 1 };
    var nodes = Array.prototype.slice.call(document.body.childNodes);
    nodes.forEach(function (n) {
        if (n.nodeType === 1 && keep[n.id]) return;
        shell.appendChild(n);
    });
    document.body.insertBefore(shell, document.body.firstChild);
    return shell;
}

function setDetailMode(on) {
    var leaders = document.querySelector('.leaders-section');
    var search = document.querySelector('.search-box');
    if (leaders) leaders.style.display = on ? 'none' : '';
    if (search) search.style.display = on ? 'none' : '';
}

function showMain() {
    document.getElementById('mainView').style.display = 'block';
    document.getElementById('coinView').style.display = 'none';
    document.getElementById('fxView').style.display = 'none';
    setDetailMode(false);
    hideGlobalTooltip();
}

function scrollToDetail(viewId) {
    requestAnimationFrame(function () {
        requestAnimationFrame(function () {
            var el = document.getElementById(viewId);
            if (!el) return;
            var y = el.getBoundingClientRect().top + window.scrollY - 8;
            window.scrollTo(0, Math.max(0, y));
        });
    });
}

function switchView(viewName) {
    document.querySelectorAll('.view').forEach(function (v) { v.classList.remove('active'); });
    document.querySelectorAll('.nav-btn').forEach(function (b) { b.classList.remove('active'); });
    var target = document.getElementById('view-' + viewName);
    if (target) target.classList.add('active');
    var btn = document.querySelector('.nav-btn[data-view="' + viewName + '"]');
    if (btn) btn.classList.add('active');
    if (viewName === 'market') { showMain(); history.pushState(null, '', '/'); }
    else if (viewName === 'news') { history.pushState(null, '', '/news'); if (!newsLoaded) loadNews(); }
    window.scrollTo({ top: 0, behavior: 'smooth' });
}
document.querySelectorAll('.nav-btn').forEach(function (btn) {
    btn.addEventListener('click', function () { switchView(btn.dataset.view); });
});
document.querySelectorAll('.fx-card').forEach(function (a) {
    a.addEventListener('click', function (e) {
        var href = a.getAttribute('href') || '';
        var pair = href.replace(/^\//, '').replace(/\/$/, '');
        if (pair === 'usd-rub' || pair === 'eur-rub') {
            e.preventDefault();
            openFxAndPush(pair);
        }
    });
});

function formatPrice(price) {
    if (price === null || price === undefined || isNaN(price)) return '-';
    var sym = currencySymbols[currentCurrency];
    if (price >= 1) return sym + price.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
    return sym + price.toFixed(6);
}
function compactPrice(v) {
    if (v === null || v === undefined || isNaN(v)) return '-';
    var sym = currencySymbols[currentCurrency];
    var a = Math.abs(v);
    if (a >= 1000000) return sym + (v / 1000000).toFixed(1) + 'M';
    if (a >= 1000) return sym + (v / 1000).toFixed(1) + 'k';
    if (a >= 1) return sym + v.toFixed(2);
    if (a >= 0.01) return sym + v.toFixed(3);
    if (a === 0) return sym + '0';
    return sym + v.toPrecision(2);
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
function formatAthDate(iso) {
    if (!iso) return '';
    var d = new Date(iso);
    if (isNaN(d.getTime())) return '';
    return d.toLocaleDateString('ru-RU', { day: 'numeric', month: 'short', year: 'numeric' });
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
function formatTimeAgo(timestamp) {
    if (!timestamp) return '';
    var minutes = Math.floor((Date.now() - timestamp) / 60000);
    if (minutes < 1) return 'Обновлено только что';
    if (minutes < 60) return 'Обновлено ' + minutes + ' мин назад';
    var hours = Math.floor(minutes / 60);
    if (hours < 24) return 'Обновлено ' + hours + ' ч назад';
    var days = Math.floor(hours / 24);
    return 'Обновлено ' + days + ' дн назад';
}
function updateTimeHtml() {
    return dataTimestamp ? '<div class="update-time">' + formatTimeAgo(dataTimestamp) + '</div>' : '';
}
function refreshUpdateTimeLabels() {
    document.querySelectorAll('.update-time').forEach(function (el) {
        el.textContent = formatTimeAgo(dataTimestamp);
    });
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

async function fetchData() {
    try {
        var res = await fetch('/data.json?t=' + Date.now());
        if (!res.ok) throw new Error('data.json not found');
        return await res.json();
    } catch (e) {
        console.error('Failed to load data.json:', e);
        return null;
    }
}

async function fetchFxHistory() {
    try {
        var res = await fetch('/fx-history.json?t=' + Date.now());
        if (!res.ok) throw new Error('fx-history.json not found');
        return await res.json();
    } catch (e) {
        console.error('Failed to load fx-history.json:', e);
        return null;
    }
}

function getServerDescriptions() {
    if (serverDesc) return Promise.resolve(serverDesc);
    if (!serverDescPromise) {
        serverDescPromise = fetch('/descriptions.json?t=' + Date.now())
            .then(function (r) { return r.ok ? r.json() : {}; })
            .then(function (j) { serverDesc = j || {}; return serverDesc; })
            .catch(function () { serverDesc = {}; return serverDesc; });
    }
    return serverDescPromise;
}

function mapCoin(c, image) {
    return {
        id: c.id, symbol: c.symbol, name: c.name, market_cap_rank: c.market_cap_rank,
        current_price: c.current_price,
        price_change_percentage_24h: c.price_change_percentage_24h,
        price_change_percentage_7d_in_currency: c.price_change_percentage_7d_in_currency,
        market_cap: c.market_cap, sparkline_in_7d: c.sparkline_in_7d,
        ath: c.ath, ath_change_percentage: c.ath_change_percentage, ath_date: c.ath_date,
        image: image || null
    };
}

function buildDetails(c) {
    return {
        name: c.name, symbol: c.symbol, market_cap_rank: c.market_cap_rank,
        image: c.image,
        links: { homepage: [], explorer: [], twitter_screen_name: '' },
        platforms: {},
        market_data: {
            current_price: { usd: c.current_price },
            price_change_percentage_24h: c.price_change_percentage_24h || 0,
            price_change_percentage_7d: c.price_change_percentage_7d_in_currency || 0,
            market_cap: { usd: c.market_cap },
            ath: { usd: c.ath },
            ath_change_percentage: c.ath_change_percentage,
            ath_date: c.ath_date
        }
    };
}

function refreshCoinDetails() {
    if (document.getElementById('coinView').style.display !== 'block' || !currentCoinId) return;
    var c = findById(currentCoinId);
    if (!c) return;
    lastDetails = buildDetails(c);
    renderCoinPage(lastDetails);
    var cached = getChartCache(currentCoinId, currentCoinDays);
    if (cached) drawChart(cached, coinPriceFmt);
    else loadChart(c, currentCoinDays);
}

async function tryLiveRefresh(force) {
    if (liveBusy) return;
    if (!force) {
        if (dataTimestamp && (Date.now() - dataTimestamp) < LIVE_STALE_MS) return;
        if ((Date.now() - lastLiveTry) < LIVE_RETRY_MS) return;
    }
    lastLiveTry = Date.now();
    liveBusy = true;
    try {
        var r = await fetch('https://api.coingecko.com/api/v3/coins/markets?vs_currency=usd&order=market_cap_desc&per_page=250&page=1&sparkline=true&price_change_percentage=24h,7d');
        if (!r.ok) throw new Error('http ' + r.status);
        var arr = await r.json();
        if (!Array.isArray(arr) || !arr.length) throw new Error('empty');
        var imgBySym = {};
        currentData.forEach(function (c) { imgBySym[symOf(c)] = c.image; });
        currentData = arr.map(function (c) { return mapCoin(c, imgBySym[String(c.symbol).toUpperCase()]); });
        leadersBase = currentData.slice(0, 100);
        dataTimestamp = Date.now();
        displayCryptoData();
        displayLeaders();
        try {
            var fr = await fetch('https://open.er-api.com/v6/latest/USD');
            var fj = await fr.json();
            if (fj && fj.rates && fj.rates.RUB && fj.rates.EUR) {
                fxRates = {
                    usd_rub: fj.rates.RUB,
                    eur_rub: fj.rates.RUB / fj.rates.EUR,
                    eur_usd: 1 / fj.rates.EUR
                };
                renderFx();
                displayCryptoData();
            }
        } catch (e) { }
        refreshCoinDetails();
        refreshUpdateTimeLabels();
        console.log('Live refresh applied');
    } catch (e) {
        console.log('Live refresh unavailable, keeping cached data');
    } finally {
        liveBusy = false;
    }
}

async function refreshAll() {
    var data = await fetchData();
    if (data) processData(data);
    await tryLiveRefresh(true);
    refreshCoinDetails();
    refreshUpdateTimeLabels();
}

function processData(data) {
    if (!data || !data.coins) return;
    fxRates = {
        usd_rub: data.fx.usd_rub,
        eur_rub: data.fx.eur_rub,
        eur_usd: data.fx.eur_rub / data.fx.usd_rub
    };
    dataTimestamp = data.ts;
    currentData = data.coins.map(function (c) { return mapCoin(c, c.image); });
    leadersBase = currentData.slice(0, 100);
    displayCryptoData();
    displayLeaders();
    renderFx();
}

function renderFx() {
    if (!fxRates) return;
    document.getElementById('fxUsdRub').textContent = fxRates.usd_rub.toFixed(2);
    document.getElementById('fxEurRub').textContent = fxRates.eur_rub.toFixed(2);
}

function loadCoinIconInto(iconId, sources, name) {
    if (!sources.length) return;
    var si = 0;
    var img = new Image();
    img.referrerPolicy = 'no-referrer';
    img.onload = function () {
        var icon = document.getElementById(iconId);
        if (icon) icon.outerHTML = '<img class="crypto-img" src="' + img.src + '" alt="' + escHtml(name) + '" referrerpolicy="no-referrer">';
    };
    img.onerror = function () {
        si++;
        if (si < sources.length) img.src = sources[si];
    };
    img.src = sources[0];
}

function displayCryptoData() {
    var tbody = document.getElementById('cryptoList');
    tbody.innerHTML = '';
    var base = showWatchlistOnly ? currentData.filter(isWatched) : currentData;
    var filtered = base;
    var searchTerm = document.getElementById('searchInput').value.toLowerCase();
    if (searchTerm) {
        filtered = filtered.filter(function (c) {
            return c.name.toLowerCase().includes(searchTerm) || c.symbol.toLowerCase().includes(searchTerm);
        });
    }
    if (sortCol && SORT_KEYS[sortCol]) {
        var key = SORT_KEYS[sortCol];
        filtered = filtered.slice().sort(function (a, b) {
            var va = a[key], vb = b[key];
            if (va === null || va === undefined) return 1;
            if (vb === null || vb === undefined) return -1;
            if (typeof va === 'string') { va = va.toLowerCase(); vb = String(vb).toLowerCase(); }
            if (va < vb) return sortAsc ? -1 : 1;
            if (va > vb) return sortAsc ? 1 : -1;
            return 0;
        });
    }
    if (!showWatchlistOnly && !searchTerm) {
        filtered = filtered.slice(0, visibleCount);
    }
    if (!filtered.length) {
        var emptyRow = tbody.insertRow();
        var emptyCell = emptyRow.insertCell();
        emptyCell.colSpan = 7;
        emptyCell.className = 'loading';
        emptyCell.textContent = showWatchlistOnly ? 'В избранном пока пусто — нажмите ☆ у любой монеты.' : 'Ничего не найдено.';
        updateSortArrows();
        updateLoadMore();
        return;
    }
    filtered.forEach(function (crypto) {
        var row = tbody.insertRow();
        var nameCell = row.insertCell();
        var letter = (crypto.symbol || '?').toUpperCase()[0];
        var bg = colorForSymbol(crypto.symbol);
        nameCell.innerHTML =
            '<div class="crypto-name">' +
            '<div class="crypto-rank">' + (crypto.market_cap_rank || '-') + '</div>' +
            '<div class="crypto-icon" style="background:' + bg + ';" id="icon-' + escHtml(crypto.id) + '">' + escHtml(letter) + '</div>' +
            '<span class="crypto-label"><strong>' + escHtml(crypto.name) + '</strong> <span class="crypto-sym">' + escHtml(String(crypto.symbol).toUpperCase()) + '</span></span>' +
            '</div>';
        var sources = [];
        if (crypto.image) sources.push(crypto.image);
        sources.push(iconUrl(crypto.symbol));
        loadCoinIconInto('icon-' + crypto.id, sources, crypto.name);
        row.insertCell().textContent = formatPrice(usdTo(crypto.current_price));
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
        row.insertCell().textContent = formatMarketCap(usdTo(crypto.market_cap));
        var starCell = row.insertCell();
        starCell.innerHTML = '<button class="watchlist-star" data-id="' + escHtml(crypto.id) + '" aria-label="В избранное">' + (isWatched(crypto) ? '⭐' : '☆') + '</button>';
        starCell.firstChild.addEventListener('click', function (e) {
            e.stopPropagation();
            toggleWatchlistById(crypto.id);
        });
        row.addEventListener('click', function (e) {
            if (e.target.closest && e.target.closest('.watchlist-star')) return;
            openCoinAndPush(crypto.id);
        });
    });
    attachSparklineTooltips();
    updateSortArrows();
    updateLoadMore();
}
function updateSortArrows() {
    document.querySelectorAll('#cryptoTable th[data-col]').forEach(function (th) {
        var arrow = th.querySelector('.sort-arrow');
        if (!arrow) return;
        th.classList.remove('sorted');
        if (sortCol === th.dataset.col) {
            th.classList.add('sorted');
            arrow.textContent = sortAsc ? '↑' : '↓';
        } else {
            arrow.textContent = '⇅';
        }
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
            showGlobalTooltip(e.clientX, e.clientY, formatPrice(usdTo(prices[idx])));
        });
        svg.addEventListener('mouseleave', hideGlobalTooltip);
    });
}
function wireLeaderIcons(rootId) {
    document.querySelectorAll('#' + rootId + ' .leader-icon').forEach(function (im) {
        var fb = im.getAttribute('data-fb');
        var bg = im.getAttribute('data-bg');
        var letter = im.getAttribute('data-letter');
        var sources = [im.getAttribute('src')];
        if (fb) sources.push(fb);
        var si = 0;
        im.addEventListener('error', function () {
            si++;
            if (si < sources.length) {
                im.src = sources[si];
            } else {
                im.outerHTML = '<div class="leader-icon-fallback" style="background:' + bg + '">' + letter + '</div>';
            }
        });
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
            var src = c.image || '';
            var icon = '<img class="leader-icon" src="' + src + '" data-fb="' + iconUrl(c.symbol) + '" data-bg="' + bg + '" data-letter="' + escHtml(letter) + '" alt="' + escHtml(c.name) + '" referrerpolicy="no-referrer">';
            return '<div class="leader-item" onclick="openCoinAndPush(\'' + c.id + '\')">' + icon +
                '<span class="leader-name">' + escHtml(c.name) + ' (' + escHtml(String(c.symbol).toUpperCase()) + ')</span>' +
                '<span class="leader-change ' + cls + '">' + sign + c.price_change_percentage_24h.toFixed(2) + '%</span></div>';
        }).join('');
    }
    document.getElementById('topGainers').innerHTML = render(gainers, 'positive', '+');
    document.getElementById('topLosers').innerHTML = render(losers, 'negative', '');
    wireLeaderIcons('topGainers');
    wireLeaderIcons('topLosers');
}

function isWatched(c) {
    var s = symOf(c);
    return watchlist.indexOf(s) !== -1 || watchlist.indexOf(c.id) !== -1;
}
function findById(id) {
    return currentData.find(function (x) { return x.id === id; }) || null;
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
}

function initExtraUI() {
    var mv = document.getElementById('mainView');
    if (document.getElementById('loadMoreWrap')) return;
    var wrap = document.createElement('div');
    wrap.id = 'loadMoreWrap'; wrap.className = 'load-more-wrap';
    var btn = document.createElement('button');
    btn.id = 'loadMoreBtn'; btn.className = 'load-more-btn'; btn.textContent = 'Показать ещё 100';
    btn.addEventListener('click', function () {
        visibleCount += 100;
        displayCryptoData();
    });
    wrap.appendChild(btn); mv.appendChild(wrap);
}
function updateLoadMore() {
    var wrap = document.getElementById('loadMoreWrap');
    if (!wrap) return;
    var term = document.getElementById('searchInput').value.trim();
    var show = !showWatchlistOnly && !term && currentData.length > visibleCount;
    wrap.style.display = show ? 'flex' : 'none';
}

document.querySelectorAll('#cryptoTable th[data-col]').forEach(function (th) {
    th.addEventListener('click', function () {
        var col = th.dataset.col;
        if (sortCol === col) {
            sortAsc = !sortAsc;
        } else {
            sortCol = col;
            sortAsc = (col === 'name');
        }
        displayCryptoData();
    });
});
var searchInput = document.getElementById('searchInput');
var clearBtn = document.getElementById('clearSearch');
searchInput.addEventListener('input', function () {
    var term = searchInput.value.trim();
    clearBtn.style.display = term ? 'flex' : 'none';
    displayCryptoData();
});
clearBtn.addEventListener('click', function () {
    searchInput.value = ''; clearBtn.style.display = 'none';
    displayCryptoData(); searchInput.focus();
});
document.getElementById('currencySelect').addEventListener('change', function (e) {
    currentCurrency = e.target.value;
    displayCryptoData();
    if (document.getElementById('coinView').style.display === 'block' && lastDetails) {
        renderCoinPage(lastDetails);
        var cached = getChartCache(currentCoinId, currentCoinDays);
        if (cached) drawChart(cached, coinPriceFmt);
    }
});
document.getElementById('watchlistToggle').addEventListener('click', function () {
    showWatchlistOnly = !showWatchlistOnly;
    document.getElementById('watchlistToggle').classList.toggle('active');
    displayCryptoData();
});

function coinPriceFmt(p) { return formatPrice(usdTo(p)); }
function fxPriceFmt(p) { return p.toFixed(2); }

function openCoinAndPush(id) {
    var coin = findById(id);
    if (coin) history.pushState(null, '', '/' + slugOf(coin.symbol) + '/');
    document.querySelectorAll('.view').forEach(function (v) { v.classList.remove('active'); });
    document.getElementById('view-market').classList.add('active');
    document.querySelectorAll('.nav-btn').forEach(function (b) { b.classList.remove('active'); });
    var mb = document.querySelector('.nav-btn[data-view="market"]');
    if (mb) mb.classList.add('active');
    openCoinPage(id);
}

function openFxAndPush(pair) {
    document.querySelectorAll('.view').forEach(function (v) { v.classList.remove('active'); });
    document.getElementById('view-market').classList.add('active');
    document.querySelectorAll('.nav-btn').forEach(function (b) { b.classList.remove('active'); });
    var mb = document.querySelector('.nav-btn[data-view="market"]');
    if (mb) mb.classList.add('active');
    history.pushState(null, '', '/' + pair + '/');
    openFxPage(pair);
}

async function openCoinPage(id) {
    if (document.getElementById('mainView').style.display !== 'none') {
        listScrollY = window.scrollY;
    }
    currentCoinId = id;
    currentCoinDays = 7;
    chartLoading = false;
    setDetailMode(true);
    document.getElementById('mainView').style.display = 'none';
    document.getElementById('coinView').style.display = 'block';
    document.getElementById('fxView').style.display = 'none';
    document.getElementById('coinContent').innerHTML = '<div class="loading">Загрузка данных монеты...</div>';
    scrollToDetail('coinView');

    var coin = findById(id);
    if (!coin) {
        document.getElementById('coinContent').innerHTML = '<div class="loading">Монета не найдена</div>';
        return;
    }

    lastDetails = buildDetails(coin);
    renderCoinPage(lastDetails);
    loadChart(coin, 7);
    loadDescription(id);
    scrollToDetail('coinView');
}

function renderCoinPage(details) {
    var md = details.market_data;
    var contract = getContractInfo(details);
    var contractHtml;
    if (contract) {
        contractHtml = '<div class="contract-chip">' +
            '<span class="contract-net">Контракт · <b>' + escHtml(contract.network) + '</b></span>' +
            '<span class="contract-addr" data-full="' + escHtml(contract.address) + '" title="Клик — скопировать" onclick="copyContract(this)">' + escHtml(shortAddr(contract.address)) + '</span>' +
            (contract.explorerUrl ? '<a class="contract-exp" href="' + contract.explorerUrl + '" target="_blank" rel="noopener">🔗 ' + escHtml(contract.explorerName) + '</a>' : '') +
            '</div>';
    } else contractHtml = '<div class="contract-none">Нативный токен — не имеет адреса контракта</div>';
    var savedDesc = (document.getElementById('coinDesc') || {}).textContent || '';
    var savedNote = (document.getElementById('coinDescNote') || {}).textContent || '';
    var letter = (details.symbol || '?').toUpperCase()[0];
    var bg = colorForSymbol(details.symbol);
    var sources = [];
    if (details.image) sources.push(details.image);
    sources.push(iconUrl(details.symbol));
    var imgSrc = sources[0];

    var athVal = md.ath && md.ath.usd != null ? md.ath.usd : null;
    var athSub = '';
    if (athVal != null) {
        var parts = [];
        if (md.ath_change_percentage != null && !isNaN(md.ath_change_percentage)) {
            parts.push(formatChange(md.ath_change_percentage) + ' от ATH');
        }
        var athDate = formatAthDate(md.ath_date);
        if (athDate) parts.push(athDate);
        athSub = parts.join(' · ');
    }

    document.getElementById('coinContent').innerHTML =
        '<div class="coin-header">' +
        '<img class="coin-header-img" src="' + imgSrc + '" alt="' + escHtml(details.name) + '" referrerpolicy="no-referrer">' +
        '<div><h2>' + escHtml(details.name) + ' <span class="symbol">' + escHtml(String(details.symbol).toUpperCase()) + '</span></h2>' +
        '<p style="color: var(--text-secondary); font-size: 0.9em;">Ранг #' + (details.market_cap_rank || '-') + '</p></div></div>' +
        contractHtml +
        '<div class="coin-stats">' +
        '<div class="stat-card"><div class="stat-label">Цена</div><div class="stat-value">' + formatPrice(usdTo(md.current_price.usd)) + '</div></div>' +
        '<div class="stat-card"><div class="stat-label">24ч изменение</div><div class="stat-value ' + (md.price_change_percentage_24h >= 0 ? 'positive' : 'negative') + '">' + formatChange(md.price_change_percentage_24h) + '</div></div>' +
        '<div class="stat-card"><div class="stat-label">7д изменение</div><div class="stat-value ' + (md.price_change_percentage_7d >= 0 ? 'positive' : 'negative') + '">' + formatChange(md.price_change_percentage_7d) + '</div></div>' +
        '<div class="stat-card"><div class="stat-label">ATH (максимум)</div><div class="stat-value">' + (athVal != null ? formatPrice(usdTo(athVal)) : '—') + '</div>' + (athSub ? '<div class="stat-sub">' + athSub + '</div>' : '') + '</div>' +
        '</div>' +
        '<div class="chart-container"><h3>График</h3>' +
        '<div class="chart-periods">' +
        '<button class="period-btn' + (currentCoinDays === 1 ? ' active' : '') + '" data-days="1">1Д</button>' +
        '<button class="period-btn' + (currentCoinDays === 7 ? ' active' : '') + '" data-days="7">7Д</button>' +
        '<button class="period-btn' + (currentCoinDays === 30 ? ' active' : '') + '" data-days="30">30Д</button>' +
        '</div><canvas id="coinChart"></canvas>' + updateTimeHtml() + '</div>' +
        '<div class="coin-description"><h3>Описание</h3><p id="coinDesc">' + escHtml(savedDesc || 'Загрузка описания...') + '</p><p id="coinDescNote" class="desc-note">' + escHtml(savedNote) + '</p></div>';
    var hdr = document.querySelector('#coinContent .coin-header-img');
    if (hdr) {
        var hi = 0;
        hdr.addEventListener('error', function () {
            hi++;
            if (hi < sources.length) {
                hdr.src = sources[hi];
            } else {
                hdr.outerHTML = '<div class="coin-header-fallback" style="background:' + bg + '">' + escHtml(letter) + '</div>';
            }
        });
    }
    document.querySelectorAll('#coinContent .period-btn').forEach(function (btn) {
        btn.addEventListener('click', function () {
            if (chartLoading) return;
            document.querySelectorAll('#coinContent .period-btn').forEach(function (b) { b.classList.remove('active'); });
            btn.classList.add('active');
            currentCoinDays = parseInt(btn.dataset.days, 10);
            loadChart(findById(currentCoinId), currentCoinDays);
        });
    });
}

function getChartCache(id, days) {
    try {
        var c = JSON.parse(localStorage.getItem(CHART_CACHE_KEY) || '{}');
        var e = c[id + '_' + days];
        if (e && (Date.now() - e.ts < CHART_TTL)) return e.points;
    } catch (err) { }
    return null;
}
function setChartCache(id, days, points) {
    try {
        var c = JSON.parse(localStorage.getItem(CHART_CACHE_KEY) || '{}');
        c[id + '_' + days] = { ts: Date.now(), points: points };
        localStorage.setItem(CHART_CACHE_KEY, JSON.stringify(c));
    } catch (err) { }
}

async function loadChart(coin, days) {
    if (!coin) return;
    var canvas = document.getElementById('coinChart');
    if (!canvas) return;
    var container = canvas.parentElement;
    container.querySelectorAll('.chart-error').forEach(function (el) { el.remove(); });
    canvas.style.display = 'block';

    var cached = getChartCache(coin.id, days);
    if (cached) { drawChart(cached, coinPriceFmt); return; }

    chartLoading = true;
    try {
        var res = await fetch('https://api.coingecko.com/api/v3/coins/' + coin.id + '/market_chart?vs_currency=usd&days=' + days);
        if (!res.ok) throw new Error('http ' + res.status);
        var d = await res.json();
        if (!d.prices || !d.prices.length) throw new Error('empty');
        var pts = d.prices;
        if (pts.length > 500) { var st = Math.ceil(pts.length / 500); pts = pts.filter(function (_, i) { return i % st === 0; }); }
        setChartCache(coin.id, days, pts);
        drawChart(pts, coinPriceFmt);
    } catch (e) {
        if (days === 7 && coin.sparkline_in_7d && coin.sparkline_in_7d.price) {
            var prices = coin.sparkline_in_7d.price;
            var pts2 = prices.map(function (p, i) {
                return [Date.now() - (7 - i / prices.length * 7) * 24 * 60 * 60 * 1000, p];
            });
            drawChart(pts2, coinPriceFmt);
        } else {
            canvas.style.display = 'none';
            var errDiv = document.createElement('div');
            errDiv.className = 'chart-error';
            errDiv.textContent = 'График недоступен. Попробуйте другой период.';
            container.insertBefore(errDiv, container.querySelector('.update-time') || null);
        }
    } finally { chartLoading = false; }
}

function showDescription(text, note) {
    var target = document.getElementById('coinDesc');
    var noteEl = document.getElementById('coinDescNote');
    if (target) target.textContent = text;
    if (noteEl) noteEl.textContent = note || '';
}

async function loadDescription(id) {
    var el = document.getElementById('coinDesc');
    if (!el) return;

    var server = await getServerDescriptions();
    if (currentCoinId !== id) return;
    var entry = server[id];
    if (entry && entry.text) {
        var note = '';
        if (entry.translated) note = 'Перевод автоматический';
        else if (entry.lang === 'en') note = 'Описание на английском (перевод недоступен)';
        showDescription(entry.text, note);
        return;
    }

    try {
        var cache = JSON.parse(localStorage.getItem(DESC_CACHE_KEY) || '{}');
        var e = cache[id];
        if (e && (Date.now() - e.ts < DESC_TTL)) { showDescription(e.text, ''); return; }
    } catch (err) { }

    try {
        var res = await fetch('https://api.coingecko.com/api/v3/coins/' + id + '?localization=true&tickers=false&market_data=false&community_data=false&developer_data=false');
        if (!res.ok) throw new Error('http ' + res.status);
        var d = await res.json();
        var text = 'Описание недоступно.';
        if (d.description) {
            if (d.description.ru && d.description.ru.trim()) text = d.description.ru.trim();
            else if (d.description.en && d.description.en.trim()) text = d.description.en.trim();
        }
        if (currentCoinId !== id) return;
        showDescription(text, '');
        try {
            var cache2 = JSON.parse(localStorage.getItem(DESC_CACHE_KEY) || '{}');
            cache2[id] = { ts: Date.now(), text: text };
            localStorage.setItem(DESC_CACHE_KEY, JSON.stringify(cache2));
        } catch (err) { }
    } catch (err) {
        if (currentCoinId !== id) return;
        showDescription('Описание недоступно.', '');
    }
}

function minMax(values) {
    var min = values[0], max = values[0];
    for (var i = 1; i < values.length; i++) {
        if (values[i] < min) min = values[i];
        if (values[i] > max) max = values[i];
    }
    return { min: min, max: max };
}

function attachChartInteraction(canvas, fmtPrice) {
    var data = canvas._chartData;
    if (!data) return;
    var container = canvas.parentElement;
    container.querySelectorAll('.chart-crosshair, .chart-dot, .chart-tooltip').forEach(function (el) {
        el.remove();
    });
    if (canvas._ttCleanup) canvas._ttCleanup.forEach(function (fn) { fn(); });

    var crosshair = document.createElement('div');
    crosshair.className = 'chart-crosshair';
    var dot = document.createElement('div');
    dot.className = 'chart-dot';
    var tooltip = document.createElement('div');
    tooltip.className = 'chart-tooltip';
    container.appendChild(crosshair);
    container.appendChild(dot);
    container.appendChild(tooltip);

    var cleanup = [];
    function on(el, ev, fn) {
        el.addEventListener(ev, fn);
        cleanup.push(function () { el.removeEventListener(ev, fn); });
    }
    function hide() {
        crosshair.style.opacity = '0'; dot.style.opacity = '0'; tooltip.style.opacity = '0';
    }

    var ox = canvas.offsetLeft;
    var oy = canvas.offsetTop;
    var span = data.points[data.points.length - 1][0] - data.points[0][0];
    var withTime = span < 48 * 3600 * 1000;

    var onMove = function (e) {
        var rect = canvas.getBoundingClientRect();
        var x = e.clientX - rect.left;
        var y = e.clientY - rect.top;
        if (x < data.padding.left || x > rect.width - data.padding.right || y < data.padding.top || y > rect.height - data.padding.bottom) {
            hide();
            return;
        }
        var ratio = (x - data.padding.left) / data.chartWidth;
        var idx = Math.round(ratio * (data.points.length - 1));
        idx = Math.max(0, Math.min(data.points.length - 1, idx));
        var point = data.points[idx];
        var price = point[1];
        var time = new Date(point[0]);
        var px = data.padding.left + (data.chartWidth * idx / (data.points.length - 1));
        var py = data.padding.top + data.chartHeight - (data.chartHeight * (price - data.minPrice) / data.priceRange);
        crosshair.style.left = (ox + px) + 'px';
        crosshair.style.top = (oy + data.padding.top) + 'px';
        crosshair.style.height = data.chartHeight + 'px';
        crosshair.style.opacity = '1';
        dot.style.left = (ox + px) + 'px';
        dot.style.top = (oy + py) + 'px';
        dot.style.opacity = '1';
        var dateStr = withTime
            ? time.toLocaleString('ru-RU', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })
            : time.toLocaleDateString('ru-RU', { day: 'numeric', month: 'short', year: 'numeric' });
        tooltip.innerHTML = '<div class="tt-price">' + fmtPrice(price) + '</div><div class="tt-date">' + dateStr + '</div>';
        tooltip.style.opacity = '1';
        var ttLeft = ox + px + 15;
        if (ttLeft + tooltip.offsetWidth > ox + rect.width) ttLeft = ox + px - tooltip.offsetWidth - 15;
        if (ttLeft < 2) ttLeft = 2;
        var ttTop = oy + py - tooltip.offsetHeight - 10;
        if (ttTop < oy) ttTop = oy + py + 15;
        tooltip.style.left = ttLeft + 'px';
        tooltip.style.top = ttTop + 'px';
    };
    var onLeave = function (e) {
        if (e.pointerType === 'touch') return;
        hide();
    };
    var onDocDown = function (e) {
        if (e.target !== canvas) hide();
    };

    on(canvas, 'pointermove', onMove);
    on(canvas, 'pointerdown', onMove);
    on(canvas, 'pointerleave', onLeave);
    on(canvas, 'pointercancel', hide);
    on(document, 'pointerdown', onDocDown);
    canvas._ttCleanup = cleanup;
}

function drawChart(points, fmtPrice) {
    var canvas = document.getElementById('coinChart');
    if (!canvas || !points || !points.length) return;
    var ctx = canvas.getContext('2d');
    var rect = canvas.getBoundingClientRect();
    var dpr = window.devicePixelRatio || 1;
    canvas.width = rect.width * dpr;
    canvas.height = rect.height * dpr;
    ctx.scale(dpr, dpr);
    var width = rect.width, height = rect.height;
    var isMobile = width < 520;
    var padding = { top: 16, right: isMobile ? 10 : 20, bottom: isMobile ? 32 : 40, left: isMobile ? 48 : 70 };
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
    ctx.font = (isMobile ? '10px' : '11px') + ' -apple-system, sans-serif';
    var gridLines = isMobile ? 4 : 5;
    ctx.textAlign = 'right';
    ctx.textBaseline = 'middle';
    for (var i = 0; i <= gridLines; i++) {
        var price = minPrice + (priceRange * i / gridLines);
        var y = padding.top + chartHeight - (chartHeight * i / gridLines);
        ctx.strokeStyle = gridColor; ctx.lineWidth = 1;
        ctx.beginPath(); ctx.moveTo(padding.left, y); ctx.lineTo(width - padding.right, y); ctx.stroke();
        ctx.fillStyle = labelColor;
        ctx.fillText(isMobile ? compactPrice(usdTo(price)) : fmtPrice(price), padding.left - 6, y);
    }
    var dateLabels = Math.max(2, Math.min(6, Math.floor(chartWidth / 70)));
    ctx.textAlign = 'center';
    ctx.textBaseline = 'top';
    for (var t = 0; t <= dateLabels; t++) {
        var idx = Math.floor(t * (points.length - 1) / dateLabels);
        var x = padding.left + (chartWidth * t / dateLabels);
        var date = new Date(times[idx]);
        ctx.strokeStyle = gridColor; ctx.lineWidth = 1;
        ctx.beginPath(); ctx.moveTo(x, padding.top); ctx.lineTo(x, height - padding.bottom); ctx.stroke();
        ctx.fillStyle = labelColor;
        ctx.fillText(date.toLocaleDateString('ru-RU', { day: 'numeric', month: 'short' }), x, height - padding.bottom + 8);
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
    attachChartInteraction(canvas, fmtPrice);
}

function drawFxChart(points, fmtPrice) {
    var canvas = document.getElementById('fxChart');
    if (!canvas || !points || !points.length) return;
    var ctx = canvas.getContext('2d');
    var rect = canvas.getBoundingClientRect();
    var dpr = window.devicePixelRatio || 1;
    canvas.width = rect.width * dpr;
    canvas.height = rect.height * dpr;
    ctx.scale(dpr, dpr);
    var width = rect.width, height = rect.height;
    var isMobile = width < 520;
    var padding = { top: 16, right: isMobile ? 10 : 20, bottom: isMobile ? 32 : 40, left: isMobile ? 48 : 70 };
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
    ctx.font = (isMobile ? '10px' : '11px') + ' -apple-system, sans-serif';
    var gridLines = isMobile ? 4 : 5;
    ctx.textAlign = 'right';
    ctx.textBaseline = 'middle';
    for (var i = 0; i <= gridLines; i++) {
        var price = minPrice + (priceRange * i / gridLines);
        var y = padding.top + chartHeight - (chartHeight * i / gridLines);
        ctx.strokeStyle = gridColor; ctx.lineWidth = 1;
        ctx.beginPath(); ctx.moveTo(padding.left, y); ctx.lineTo(width - padding.right, y); ctx.stroke();
        ctx.fillStyle = labelColor;
        ctx.fillText(fmtPrice(price), padding.left - 6, y);
    }
    var dateLabels = Math.max(2, Math.min(6, Math.floor(chartWidth / 70)));
    ctx.textAlign = 'center';
    ctx.textBaseline = 'top';
    for (var t = 0; t <= dateLabels; t++) {
        var idx = Math.floor(t * (points.length - 1) / dateLabels);
        var x = padding.left + (chartWidth * t / dateLabels);
        var date = new Date(times[idx]);
        ctx.strokeStyle = gridColor; ctx.lineWidth = 1;
        ctx.beginPath(); ctx.moveTo(x, padding.top); ctx.lineTo(x, height - padding.bottom); ctx.stroke();
        ctx.fillStyle = labelColor;
        ctx.fillText(date.toLocaleDateString('ru-RU', { day: 'numeric', month: 'short' }), x, height - padding.bottom + 8);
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
    var dotR = isMobile ? 2.5 : 3;
    for (var m = 0; m < points.length; m++) {
        var mx = getX(m);
        var my = getY(prices[m]);
        ctx.beginPath();
        ctx.arc(mx, my, dotR, 0, Math.PI * 2);
        ctx.fillStyle = lineColor;
        ctx.fill();
        ctx.strokeStyle = '#ffffff';
        ctx.lineWidth = 1;
        ctx.stroke();
    }
    canvas._chartData = { points: points, padding: padding, chartWidth: chartWidth, chartHeight: chartHeight, minPrice: minPrice, priceRange: priceRange };
    attachChartInteraction(canvas, fmtPrice);
}

function closeCoinPage() {
    history.pushState(null, '', '/');
    showMain();
    window.scrollTo(0, listScrollY);
}

document.getElementById('backButton').addEventListener('click', closeCoinPage);
document.getElementById('backToMarket').addEventListener('click', closeCoinPage);

var FX_META = {
    'usd-rub': { pair: 'USD/RUB', name: 'Доллар США к российскому рублю', desc: 'Курс доллара США к рублю показывает, сколько рублей стоит один доллар. Это ключевая валютная пара для российского рынка: от неё зависят цены на импорт, расчёты по внешним контрактам и стоимость зарубежных активов в рублёвом выражении.' },
    'eur-rub': { pair: 'EUR/RUB', name: 'Евро к российскому рублю', desc: 'Курс евро к рублю отражает стоимость единой европейской валюты в рублях. Пара важна для расчётов с европейскими партнёрами, оценки стоимости евро-активов и планирования валютных операций.' }
};

async function openFxPage(pair) {
    if (document.getElementById('mainView').style.display !== 'none') {
        listScrollY = window.scrollY;
    }
    currentFxDays = 7;
    setDetailMode(true);
    document.getElementById('mainView').style.display = 'none';
    document.getElementById('coinView').style.display = 'none';
    document.getElementById('fxView').style.display = 'block';
    document.getElementById('fxContent').innerHTML = '<div class="loading">Загрузка истории курса...</div>';
    scrollToDetail('fxView');

    var hist = await fetchFxHistory();
    if (!hist || !hist[pair] || hist[pair].length < 2) {
        document.getElementById('fxContent').innerHTML = '<div class="loading">История курса ещё не накоплена. Данные появятся после обновления воркфлоу.</div>';
        return;
    }
    renderFxPage(pair, hist[pair]);
    scrollToDetail('fxView');
}

function renderFxPage(pair, history) {
    var meta = FX_META[pair] || { pair: pair.toUpperCase().replace('-', '/'), name: 'Курс валют', desc: '' };
    var data = history.slice(-currentFxDays);
    var prices = data.map(function (d) { return d.rate; });
    var currentRate = prices[prices.length - 1];
    var firstRate = prices[0];
    var change = firstRate ? ((currentRate - firstRate) / firstRate * 100) : 0;

    document.getElementById('fxContent').innerHTML =
        '<div class="fx-header">' +
        '<h2>' + meta.pair + '</h2>' +
        '<span class="pair">Курс валют</span>' +
        '</div>' +
        '<div class="fx-stats">' +
        '<div class="stat-card"><div class="stat-label">Текущий курс</div><div class="stat-value">' + currentRate.toFixed(2) + ' ₽</div></div>' +
        '<div class="stat-card"><div class="stat-label">Изменение за ' + currentFxDays + ' дн</div><div class="stat-value ' + (change >= 0 ? 'positive' : 'negative') + '">' + (change >= 0 ? '+' : '') + change.toFixed(2) + '%</div></div>' +
        '</div>' +
        '<div class="chart-container"><h3>График курса</h3>' +
        '<div class="chart-periods">' +
        '<button class="period-btn' + (currentFxDays === 7 ? ' active' : '') + '" data-days="7">7д</button>' +
        '<button class="period-btn' + (currentFxDays === 30 ? ' active' : '') + '" data-days="30">30д</button>' +
        '<button class="period-btn' + (currentFxDays === 90 ? ' active' : '') + '" data-days="90">90д</button>' +
        '</div><canvas id="fxChart"></canvas>' + updateTimeHtml() + '</div>' +
        '<div class="coin-description"><h3>О курсе ' + meta.pair + '</h3>' +
        '<p>' + meta.desc + '</p>' +
        '<p>Исторические значения на графике — официальный курс Банка России (обновляется ежедневно). Текущий курс в шапке сайта — рыночный, обновляется каждые 15 минут. Наведите курсор или палец на график, чтобы увидеть точное значение и дату любой точки.</p>' +
        '</div>';

    document.querySelectorAll('#fxContent .period-btn').forEach(function (btn) {
        btn.addEventListener('click', function () {
            document.querySelectorAll('#fxContent .period-btn').forEach(function (b) { b.classList.remove('active'); });
            btn.classList.add('active');
            currentFxDays = parseInt(btn.dataset.days, 10);
            renderFxPage(pair, history);
        });
    });

    var points = data.map(function (d) { return [new Date(d.date).getTime(), d.rate]; });
    drawFxChart(points, fxPriceFmt);
}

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
    var url = 'https://forklog.com/feed/';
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
        var cached = null;
        try { cached = JSON.parse(localStorage.getItem('coinradar_news_cache') || 'null'); } catch (e) { }
        if (cached && (Date.now() - cached.ts < 15 * 60 * 1000) && Array.isArray(cached.items) && cached.items.length) {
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
        try { localStorage.setItem('coinradar_news_cache', JSON.stringify({ ts: Date.now(), items: allNewsItems })); } catch (e) { }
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
        container.innerHTML = '<div class="news-empty">Не удалось загрузить новости.</div>';
        return;
    }
    container.innerHTML = allNewsItems.map(function (n) {
        var date = new Date(n.pubDate).toLocaleDateString('ru-RU', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
        var excerpt = stripHtml(n.content).slice(0, 150);
        return '<div class="news-card" onclick="openArticle(' + n.uid + ')">' +
            '<span class="news-source">' + n.sourceName + '</span>' +
            '<div class="news-title">' + escHtml(n.title) + '</div>' +
            '<div class="news-excerpt">' + escHtml(excerpt) + (excerpt.length >= 150 ? '…' : '') + '</div>' +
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
    container.innerHTML = '<h1>' + escHtml(article.title) + '</h1>' +
        '<div class="post-meta-bar"><span>' + article.sourceName + '</span><span>' + date + '</span></div>' +
        '<div class="post-content">' + article.content + '</div>' +
        '<a href="' + article.link + '" target="_blank" rel="noopener" class="news-source-link">Источник: ' + article.sourceName + ' →</a>';
}
document.getElementById('backToNews').addEventListener('click', function () { switchView('news'); });

function parseRoute() {
    var params = new URLSearchParams(window.location.search);
    var coin = params.get('coin');
    var fx = params.get('fx');
    var view = params.get('view');
    if (view === 'news') return { type: 'news' };
    if (fx === 'usd-rub' || fx === 'eur-rub') return { type: 'fx', pair: fx };
    if (coin) return { type: 'coin', symbol: slugOf(coin) };
    var path = window.location.pathname.replace(/^\//, '').replace(/\/$/, '');
    if (path === 'news') return { type: 'news' };
    if (path === 'usd-rub' || path === 'eur-rub') return { type: 'fx', pair: path };
    if (path) return { type: 'coin', symbol: path };
    return { type: 'market' };
}

async function handleRoute() {
    var route = parseRoute();
    var data = await fetchData();
    if (data) processData(data);

    if (route.type === 'news') {
        switchView('news');
    } else if (route.type === 'fx') {
        document.querySelectorAll('.view').forEach(function (v) { v.classList.remove('active'); });
        document.getElementById('view-market').classList.add('active');
        document.querySelectorAll('.nav-btn').forEach(function (b) { b.classList.remove('active'); });
        var mbtn = document.querySelector('.nav-btn[data-view="market"]');
        if (mbtn) mbtn.classList.add('active');
        openFxPage(route.pair);
    } else if (route.type === 'coin') {
        document.querySelectorAll('.view').forEach(function (v) { v.classList.remove('active'); });
        document.getElementById('view-market').classList.add('active');
        document.querySelectorAll('.nav-btn').forEach(function (b) { b.classList.remove('active'); });
        var mbtn2 = document.querySelector('.nav-btn[data-view="market"]');
        if (mbtn2) mbtn2.classList.add('active');
        var coin = currentData.find(function (c) { return slugOf(c.symbol) === route.symbol; });
        if (coin) {
            openCoinPage(coin.id);
        } else {
            showMain();
        }
    } else {
        document.querySelectorAll('.view').forEach(function (v) { v.classList.remove('active'); });
        document.getElementById('view-market').classList.add('active');
        document.querySelectorAll('.nav-btn').forEach(function (b) { b.classList.remove('active'); });
        var mbtn3 = document.querySelector('.nav-btn[data-view="market"]');
        if (mbtn3) mbtn3.classList.add('active');
        showMain();
        window.scrollTo(0, listScrollY);
    }
    tryLiveRefresh();
}

window.addEventListener('popstate', handleRoute);

function initPullToRefresh(shell) {
    var touchOk = ('ontouchstart' in window) || (navigator.maxTouchPoints > 0);
    if (!touchOk || !shell) return;

    var ind = document.createElement('div');
    ind.className = 'ptr-indicator';
    ind.innerHTML =
        '<div class="ptr-circle">' +
        '<svg class="ptr-arrow" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="M12 4 V20"/><path d="M6 14 L12 20 L18 14"/></svg>' +
        '<span class="ptr-spin"></span><span class="ptr-check">✓</span>' +
        '</div><div class="ptr-text">Потяните для обновления</div>';
    document.body.appendChild(ind);
    var arrowEl = ind.querySelector('.ptr-arrow');
    var textEl = ind.querySelector('.ptr-text');

    var startY = null, startX = null;
    var engaged = false, refreshing = false;
    var THRESHOLD = 70, MAXPULL = 120, HOLD = 84;

    function paint(offset, animate, withText) {
        if (animate) shell.classList.add('ptr-anim'); else shell.classList.remove('ptr-anim');
        shell.style.transform = offset > 0 ? 'translateY(' + offset + 'px)' : '';
        var half = withText ? 35 : 23;
        ind.style.transform = 'translate(-50%, ' + (offset / 2 - half) + 'px)';
        ind.classList.toggle('visible', offset > 6);
    }
    function collapse() {
        paint(0, true, false);
        ind.classList.remove('ready', 'refreshing', 'done');
        setTimeout(function () {
            if (!refreshing) { ind.classList.remove('visible'); shell.classList.remove('ptr-anim'); shell.style.transform = ''; }
        }, 300);
    }
    function reset() { startY = null; startX = null; engaged = false; }

    document.addEventListener('touchstart', function (e) {
        if (refreshing) { reset(); return; }
        if (window.scrollY > 0 || e.touches.length !== 1) { reset(); return; }
        var t = e.target;
        if (t && t.closest && (t.closest('canvas') || t.closest('.sparkline') || t.closest('.table-container') || t.closest('.ios-hint') || t.closest('select') || t.closest('input') || t.closest('button') || t.closest('a'))) { reset(); return; }
        startY = e.touches[0].clientY;
        startX = e.touches[0].clientX;
        engaged = false;
    }, { passive: true });

    document.addEventListener('touchmove', function (e) {
        if (startY === null || refreshing || e.touches.length !== 1) return;
        var dy = e.touches[0].clientY - startY;
        var dx = e.touches[0].clientX - startX;
        if (!engaged) {
            if (dy > 6 && dy > Math.abs(dx) * 1.2 && window.scrollY <= 0) engaged = true;
            else return;
        }
        if (window.scrollY > 0 || dy <= 0) { engaged = false; collapse(); return; }
        if (e.cancelable) e.preventDefault();
        var offset = Math.min(dy * 0.5, MAXPULL);
        var ready = offset >= THRESHOLD;
        paint(offset, false, true);
        arrowEl.style.transform = 'rotate(' + (Math.min(offset / THRESHOLD, 1) * 180) + 'deg)';
        ind.classList.toggle('ready', ready);
        textEl.textContent = ready ? 'Отпустите для обновления' : 'Потяните для обновления';
    }, { passive: false });

    document.addEventListener('touchend', function () {
        if (refreshing) { reset(); return; }
        var ready = engaged && ind.classList.contains('ready');
        reset();
        if (!ready) { collapse(); return; }
        refreshing = true;
        ind.classList.remove('ready');
        ind.classList.add('refreshing');
        textEl.textContent = 'Обновление…';
        paint(HOLD, true, true);
        refreshAll().then(function () {
            ind.classList.remove('refreshing');
            ind.classList.add('done');
            textEl.textContent = 'Обновлено';
            setTimeout(function () {
                refreshing = false;
                collapse();
            }, 800);
        }).catch(function () {
            refreshing = false;
            collapse();
        });
    }, { passive: true });

    document.addEventListener('touchcancel', function () {
        if (!refreshing) { reset(); collapse(); }
    }, { passive: true });
}

function initIosInstallHint() {
    try {
        if (localStorage.getItem('coinradar_ios_hint')) return;
        var ua = navigator.userAgent || '';
        var isIos = /iP(hone|ad|od)/.test(ua) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
        if (!isIos) return;
        var isSafari = /Safari/.test(ua) && !/CriOS|FxiOS|EdgiOS|OPiOS|YaBrowser|YaSearchBrowser|DuckDuckGo|Coast/.test(ua);
        if (!isSafari) return;
        var standalone = (navigator.standalone === true) || window.matchMedia('(display-mode: standalone)').matches;
        if (standalone) return;

        setTimeout(function () {
            var hint = document.createElement('div');
            hint.className = 'ios-hint';
            hint.innerHTML =
                '<div class="ios-hint-icon"><svg viewBox="0 0 64 64"><circle cx="32" cy="32" r="28" fill="none" stroke="#60a5fa" stroke-width="2" opacity="0.5"/><circle cx="32" cy="32" r="18" fill="none" stroke="#60a5fa" stroke-width="2" opacity="0.7"/><circle cx="32" cy="32" r="8" fill="none" stroke="#60a5fa" stroke-width="2"/><line x1="32" y1="32" x2="32" y2="6" stroke="#34d399" stroke-width="3"/><circle cx="32" cy="32" r="3" fill="#34d399"/></svg></div>' +
                '<div class="ios-hint-body">' +
                '<div class="ios-hint-title">Установите CoinRadar</div>' +
                '<div class="ios-hint-text">Нажмите <b>«Поделиться»</b> (квадрат со стрелкой, или <b>•••</b> → Поделиться), затем <b>«На экран "Домой"»</b> — иконка появится на рабочем столе, а сайт откроется как приложение.</div>' +
                '<div class="ios-hint-actions"><button class="ios-hint-ok">Понятно</button></div>' +
                '</div>' +
                '<button class="ios-hint-close" aria-label="Закрыть">✕</button>';
            document.body.appendChild(hint);
            requestAnimationFrame(function () {
                requestAnimationFrame(function () { hint.classList.add('show'); });
            });
            function dismiss() {
                localStorage.setItem('coinradar_ios_hint', '1');
                hint.classList.remove('show');
                setTimeout(function () { hint.remove(); }, 400);
            }
            hint.querySelector('.ios-hint-ok').addEventListener('click', dismiss);
            hint.querySelector('.ios-hint-close').addEventListener('click', dismiss);
        }, 2500);
    } catch (e) { }
}

var appShell = initAppShell();
initExtraUI();
initPullToRefresh(appShell);
initIosInstallHint();
handleRoute();
setInterval(tryLiveRefresh, 5 * 60 * 1000);
