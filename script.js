let currentData = [];
let previousData = {};
let watchlist = JSON.parse(localStorage.getItem('coinradar_watchlist') || '[]');
let currentCurrency = 'usd';
let showWatchlistOnly = false;
let sortCol = -1;
let sortAsc = true;
let retryCount = 0;
let fxRates = null;

// Для графика с периодами
let currentCoinId = null;
let currentChartDays = 7;
let chartPoints = [];
let chartInteractionBound = false;
let isChartLoading = false; // дебаунс

const currencySymbols = { usd: '$', eur: '€', rub: '₽' };
const globalTooltip = document.getElementById('tooltip');

// ============================================================
// ТОСТ
// ============================================================
function showToast(msg) {
    const toast = document.getElementById('toast');
    toast.textContent = msg;
    toast.classList.add('show');
    setTimeout(() => toast.classList.remove('show'), 1500);
}

// ============================================================
// ТЕМА
// ============================================================
function applyTheme(theme) {
    if (theme === 'dark') {
        document.body.classList.add('dark-theme');
        document.getElementById('themeToggle').textContent = '☀️';
    } else {
        document.body.classList.remove('dark-theme');
        document.getElementById('themeToggle').textContent = '🌙';
    }
}
function initTheme() {
    const saved = localStorage.getItem('coinradar_theme');
    applyTheme(saved || 'light');
}
document.getElementById('themeToggle').addEventListener('click', () => {
    const isDark = document.body.classList.toggle('dark-theme');
    const newTheme = isDark ? 'dark' : 'light';
    localStorage.setItem('coinradar_theme', newTheme);
    document.getElementById('themeToggle').textContent = isDark ? '☀️' : '🌙';
});
initTheme();

// ============================================================
// НАВИГАЦИЯ
// ============================================================
function switchView(viewName) {
    document.querySelectorAll('.view').forEach(v => v.classList.remove('active'));
    document.querySelectorAll('.nav-btn').forEach(b => b.classList.remove('active'));
    const target = document.getElementById(`view-${viewName}`);
    if (target) target.classList.add('active');
    const btn = document.querySelector(`.nav-btn[data-view="${viewName}"]`);
    if (btn) btn.classList.add('active');
    window.scrollTo({ top: 0, behavior: 'smooth' });
    if (viewName === 'news' && !newsLoaded) loadNews();
}
document.querySelectorAll('.nav-btn').forEach(btn => {
    btn.addEventListener('click', () => switchView(btn.dataset.view));
});

// ============================================================
// КУРСЫ ВАЛЮТ
// ============================================================
const FX_CACHE_KEY = 'coinradar_fx';
const FX_CACHE_TTL = 60 * 60 * 1000;

async function loadFx() {
    const cached = JSON.parse(localStorage.getItem(FX_CACHE_KEY) || 'null');
    if (cached && (Date.now() - cached.ts < FX_CACHE_TTL) && cached.rates) {
        fxRates = cached.rates;
        renderFx();
        return;
    }
    document.getElementById('fxUsdRub').textContent = '…';
    document.getElementById('fxEurRub').textContent = '…';
    try {
        const r = await fetch('https://open.er-api.com/v6/latest/USD');
        const data = await r.json();
        if (!data.rates || !data.rates.RUB || !data.rates.EUR) throw new Error('bad fx');
        fxRates = data.rates;
        localStorage.setItem(FX_CACHE_KEY, JSON.stringify({ ts: Date.now(), rates: fxRates }));
        renderFx();
    } catch (e) {
        document.getElementById('fxUsdRub').textContent = '—';
        document.getElementById('fxEurRub').textContent = '—';
    }
}

function fmtNum(v, d) {
    return v.toLocaleString('ru-RU', { minimumFractionDigits: d, maximumFractionDigits: d });
}

function renderFx() {
    if (!fxRates) return;
    const usdRub = fxRates.RUB;
    const eurRub = fxRates.RUB / fxRates.EUR;
    document.getElementById('fxUsdRub').textContent = fmtNum(usdRub, 2);
    document.getElementById('fxEurRub').textContent = fmtNum(eurRub, 2);
}

// ============================================================
// РЫНОК: хелперы
// ============================================================
function formatPrice(price) {
    const sym = currencySymbols[currentCurrency];
    if (price >= 1) return sym + price.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
    return sym + price.toFixed(6);
}
function formatChange(change) {
    if (change === null || change === undefined) return '0.00%';
    return (change >= 0 ? '+' : '') + change.toFixed(2) + '%';
}
function formatMarketCap(marketCap) {
    if (!marketCap) return '-';
    const sym = currencySymbols[currentCurrency];
    if (marketCap >= 1e12) return sym + (marketCap / 1e12).toFixed(2) + 'T';
    if (marketCap >= 1e9) return sym + (marketCap / 1e9).toFixed(2) + 'B';
    if (marketCap >= 1e6) return sym + (marketCap / 1e6).toFixed(2) + 'M';
    return sym + marketCap.toLocaleString();
}
function colorForSymbol(symbol) {
    const colors = {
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
    if (details.description && details.description.ru && details.description.ru.trim()) {
        return details.description.ru.trim();
    }
    const en = details.description && details.description.en ? details.description.en.trim() : '';
    if (en) return en;
    return 'Описание недоступно.';
}

// --- Смарт-контракт ---
const NETWORK_NAMES = {
    ethereum: 'Ethereum', 'binance-smart-chain': 'BNB Chain', bsc: 'BNB Chain',
    solana: 'Solana', 'polygon-pos': 'Polygon', base: 'Base', 'arbitrum-one': 'Arbitrum',
    optimism: 'Optimism', avalanche: 'Avalanche', tron: 'Tron', fantom: 'Fantom',
    cardano: 'Cardano', ton: 'TON', toncoin: 'TON', aptos: 'Aptos', sui: 'Sui',
    xdai: 'Gnosis', harmony: 'Harmony'
};
const EXPLORERS = {
    ethereum: { name: 'Etherscan', base: 'https://etherscan.io/token/' },
    'binance-smart-chain': { name: 'BscScan', base: 'https://bscscan.com/token/' },
    bsc: { name: 'BscScan', base: 'https://bscscan.com/token/' },
    solana: { name: 'Solscan', base: 'https://solscan.io/token/' },
    'polygon-pos': { name: 'Polygonscan', base: 'https://polygonscan.com/token/' },
    base: { name: 'BaseScan', base: 'https://basescan.org/token/' },
    'arbitrum-one': { name: 'Arbiscan', base: 'https://arbiscan.io/token/' },
    optimism: { name: 'Optimistic Etherscan', base: 'https://optimistic.etherscan.io/token/' },
    avalanche: { name: 'Snowtrace', base: 'https://snowtrace.io/token/' },
    tron: { name: 'Tronscan', base: 'https://tronscan.org/#/token2.0/' },
    fantom: { name: 'FTMScan', base: 'https://ftmscan.com/token/' },
    cardano: { name: 'Cexplorer', base: 'https://cexplorer.io/asset/' },
    ton: { name: 'Tonviewer', base: 'https://tonviewer.com/' },
    toncoin: { name: 'Tonviewer', base: 'https://tonviewer.com/' },
    aptos: { name: 'Aptos Explorer', base: 'https://explorer.aptoslabs.com/account/' },
    sui: { name: 'SuiScan', base: 'https://suiscan.xyz/mainnet/coin/' },
    xdai: { name: 'Gnosisscan', base: 'https://gnosisscan.io/token/' }
};
function getContractInfo(details) {
    const platforms = details.platforms || {};
    let net = null, addr = null;
    for (const key of Object.keys(platforms)) {
        const val = platforms[key];
        if (val && typeof val === 'string' && val.trim()) { net = key; addr = val.trim(); break; }
    }
    if (!net) return null;
    const exp = EXPLORERS[net];
    return {
        network: NETWORK_NAMES[net] || net,
        address: addr,
        explorerName: exp ? exp.name : 'Explorer',
        explorerUrl: exp ? exp.base + addr : null
    };
}
function shortAddr(a) {
    if (a.length <= 16) return a;
    return a.slice(0, 10) + '…' + a.slice(-6);
}
function copyContract(el) {
    const full = el.dataset.full;
    const done = () => showToast('✓ Скопировано');
    if (navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText(full).then(done).catch(() => fallbackCopy(full, done));
    } else fallbackCopy(full, done);
}
function fallbackCopy(text, done) {
    const ta = document.createElement('textarea');
    ta.value = text; ta.style.position = 'fixed'; ta.style.opacity = '0';
    document.body.appendChild(ta); ta.select();
    try { document.execCommand('copy'); done(); } catch (e) {}
    document.body.removeChild(ta);
}

async function fetchWithRetry(url, retries = 3, delay = 2000) {
    for (let i = 0; i < retries; i++) {
        try {
            const response = await fetch(url);
            if (response.status === 429) {
                if (i < retries - 1) { await new Promise(r => setTimeout(r, delay * (i + 1))); continue; }
                throw new Error('Превышен лимит запросов');
            }
            if (!response.ok) throw new Error('Ошибка сети');
            return await response.json();
        } catch (error) {
            if (i === retries - 1) throw error;
            await new Promise(r => setTimeout(r, delay));
        }
    }
}

async function fetchCryptoData() {
    try {
        const data = await fetchWithRetry(
            `https://api.coingecko.com/api/v3/coins/markets?vs_currency=${currentCurrency}&order=market_cap_desc&per_page=100&page=1&sparkline=true&price_change_percentage=24h,7d`
        );
        data.forEach(coin => {
            if (previousData[coin.id] !== undefined) {
                const oldPrice = previousData[coin.id];
                if (coin.current_price > oldPrice) coin.flash = 'up';
                else if (coin.current_price < oldPrice) coin.flash = 'down';
            }
            previousData[coin.id] = coin.current_price;
        });
        currentData = data;
        retryCount = 0;
        displayCryptoData();
        displayLeaders();
    } catch (error) {
        console.error('Ошибка:', error);
        retryCount++;
        if (retryCount <= 3) {
            setTimeout(fetchCryptoData, retryCount * 3000);
        } else {
            document.getElementById('cryptoList').innerHTML =
                '<tr><td colspan="8" class="loading">⚠️ Не удалось загрузить данные. Попробуйте позже.</td></tr>';
        }
    }
}

function displayCryptoData() {
    const tbody = document.getElementById('cryptoList');
    tbody.innerHTML = '';
    let filtered = currentData;
    if (showWatchlistOnly) filtered = filtered.filter(c => watchlist.includes(c.id));
    const searchTerm = document.getElementById('searchInput').value.toLowerCase();
    if (searchTerm) {
        filtered = filtered.filter(c =>
            c.name.toLowerCase().includes(searchTerm) || c.symbol.toLowerCase().includes(searchTerm));
    }
    if (sortCol >= 0) {
        const keys = ['market_cap_rank', 'name', 'current_price', 'price_change_percentage_24h',
            'price_change_percentage_7d_in_currency', null, 'market_cap', null];
        const key = keys[sortCol];
        if (key) {
            filtered = [...filtered].sort((a, b) => {
                let va = a[key], vb = b[key];
                if (va === null || va === undefined) return 1;
                if (vb === null || vb === undefined) return -1;
                if (typeof va === 'string') { va = va.toLowerCase(); vb = vb.toLowerCase(); }
                if (va < vb) return sortAsc ? -1 : 1;
                if (va > vb) return sortAsc ? 1 : -1;
                return 0;
            });
        }
    }
    filtered.forEach(crypto => {
        const row = tbody.insertRow();
        if (crypto.flash) row.classList.add(crypto.flash === 'up' ? 'flash-up' : 'flash-down');
        row.insertCell().textContent = crypto.market_cap_rank || '-';
        const nameCell = row.insertCell();
        nameCell.className = 'crypto-name';
        const letter = (crypto.symbol || '?').toUpperCase()[0];
        const bg = colorForSymbol(crypto.symbol);
        nameCell.innerHTML = `
            <div class="crypto-icon" style="background:${bg};" id="icon-${crypto.id}">${letter}</div>
            <span><strong>${crypto.name}</strong> <span style="color: var(--text-secondary);">${crypto.symbol.toUpperCase()}</span></span>
        `;
        if (crypto.image) {
            const img = new Image();
            img.referrerPolicy = 'no-referrer';
            img.onload = () => {
                const icon = document.getElementById(`icon-${crypto.id}`);
                if (icon) icon.outerHTML = `<img class="crypto-img" src="${crypto.image}" alt="${crypto.name}" referrerpolicy="no-referrer">`;
            };
            img.onerror = () => {};
            img.src = crypto.image;
        }
        row.insertCell().textContent = formatPrice(crypto.current_price);
        const c24 = crypto.price_change_percentage_24h;
        const cell24 = row.insertCell();
        cell24.textContent = formatChange(c24);
        cell24.className = c24 >= 0 ? 'positive' : 'negative';
        const c7 = crypto.price_change_percentage_7d_in_currency;
        const cell7 = row.insertCell();
        cell7.textContent = formatChange(c7);
        cell7.className = c7 >= 0 ? 'positive' : 'negative';
        row.insertCell().innerHTML = makeSparkline(crypto.sparkline_in_7d && crypto.sparkline_in_7d.price);
        row.insertCell().textContent = formatMarketCap(crypto.market_cap);
        const isWatched = watchlist.includes(crypto.id);
        row.insertCell().innerHTML = `<button class="watchlist-star" data-id="${crypto.id}">${isWatched ? '⭐' : '☆'}</button>`;
        row.addEventListener('click', (e) => {
            if (!e.target.classList.contains('watchlist-star')) openCoinPage(crypto.id);
        });
    });
    document.querySelectorAll('.watchlist-star').forEach(btn => {
        btn.addEventListener('click', (e) => { e.stopPropagation(); toggleWatchlist(btn.dataset.id); });
    });
    attachSparklineTooltips();
    updateSortArrows();
}

function updateSortArrows() {
    document.querySelectorAll('#cryptoTable th[data-col]').forEach((th, i) => {
        const arrow = th.querySelector('.sort-arrow');
        if (!arrow) return;
        th.classList.remove('sorted');
        if (sortCol === i) {
            th.classList.add('sorted');
            arrow.textContent = sortAsc ? '↑' : '↓';
        } else {
            arrow.textContent = '⇅';
        }
    });
}

function makeSparkline(prices) {
    if (!prices || prices.length === 0) return '-';
    const width = 100, height = 32;
    const min = Math.min(...prices), max = Math.max(...prices);
    const range = max - min || 1;
    const step = width / (prices.length - 1);
    const isUp = prices[prices.length - 1] >= prices[0];
    const color = isUp ? 'var(--positive)' : 'var(--negative)';
    let path = `M 0 ${height - ((prices[0] - min) / range) * height}`;
    for (let i = 1; i < prices.length; i++) {
        path += ` L ${i * step} ${height - ((prices[i] - min) / range) * height}`;
    }
    return `<svg class="sparkline" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}" data-prices="${JSON.stringify(prices)}">
        <path d="${path}" fill="none" stroke="${color}" stroke-width="1.5"/></svg>`;
}

function attachSparklineTooltips() {
    document.querySelectorAll('.sparkline').forEach(svg => {
        if (svg._bound) return;
        svg._bound = true;
        let prices;
        try { prices = JSON.parse(svg.dataset.prices); } catch (e) { return; }
        if (!prices || !prices.length) return;
        svg.addEventListener('mousemove', (e) => {
            const r = svg.getBoundingClientRect();
            const ratio = (e.clientX - r.left) / r.width;
            let idx = Math.round(ratio * (prices.length - 1));
            idx = Math.max(0, Math.min(prices.length - 1, idx));
            showGlobalTooltip(e.clientX, e.clientY, formatPrice(prices[idx]));
        });
        svg.addEventListener('mouseleave', hideGlobalTooltip);
    });
}

function displayLeaders() {
    const valid = currentData.filter(c => c.price_change_percentage_24h !== null);
    const gainers = [...valid].sort((a, b) => b.price_change_percentage_24h - a.price_change_percentage_24h).slice(0, 3);
    const losers = [...valid].sort((a, b) => a.price_change_percentage_24h - b.price_change_percentage_24h).slice(0, 3);
    const render = (arr, cls, sign) => arr.map(c => {
        const letter = (c.symbol || '?').toUpperCase()[0];
        const bg = colorForSymbol(c.symbol);
        return `
        <div class="leader-item" onclick="openCoinPage('${c.id}')">
            <img class="leader-icon" src="${c.image}" alt="${c.name}" referrerpolicy="no-referrer"
                 onerror="this.outerHTML='<div class=\\'leader-icon-fallback\\' style=\\'background:${bg}\\'>${letter}</div>'">
            <span class="leader-name">${c.name} (${c.symbol.toUpperCase()})</span>
            <span class="leader-change ${cls}">${sign}${c.price_change_percentage_24h.toFixed(2)}%</span>
        </div>`;
    }).join('');
    document.getElementById('topGainers').innerHTML = render(gainers, 'positive', '+');
    document.getElementById('topLosers').innerHTML = render(losers, 'negative', '');
}

function toggleWatchlist(id) {
    const idx = watchlist.indexOf(id);
    if (idx > -1) watchlist.splice(idx, 1); else watchlist.push(id);
    localStorage.setItem('coinradar_watchlist', JSON.stringify(watchlist));
    displayCryptoData();
}

async function openCoinPage(id) {
    currentCoinId = id;
    currentChartDays = 7;
    chartInteractionBound = false;
    isChartLoading = false;
    document.getElementById('mainView').style.display = 'none';
    document.getElementById('coinView').style.display = 'block';
    document.getElementById('coinContent').innerHTML = '<div class="loading">Загрузка данных монеты...</div>';
    try {
        const details = await fetchWithRetry(`https://api.coingecko.com/api/v3/coins/${id}?localization=true&tickers=false&market_data=true&community_data=false&developer_data=false`);
        const descText = getDescription(details);
        renderCoinPage(details, descText);
        await loadChart(id, 7);
    } catch (error) {
        document.getElementById('coinContent').innerHTML = '<div class="loading">⚠️ Ошибка загрузки</div>';
    }
}

function renderCoinPage(details, descText) {
    const md = details.market_data;
    const contract = getContractInfo(details);
    const twitter = details.links && details.links.twitter_screen_name;

    const contractHtml = contract ? `
        <div class="contract-chip">
            <span class="contract-net">Контракт · <b>${contract.network}</b></span>
            <span class="contract-addr" data-full="${contract.address}" title="Клик — скопировать" onclick="copyContract(this)">${shortAddr(contract.address)}</span>
            ${contract.explorerUrl ? `<a class="contract-exp" href="${contract.explorerUrl}" target="_blank" rel="noopener">🔗 ${contract.explorerName}</a>` : ''}
        </div>` : `
        <div class="contract-none">Нативный токен — не имеет адреса контракта</div>`;

    document.getElementById('coinContent').innerHTML = `
        <div class="coin-header">
            <img src="${details.image.large}" alt="${details.name}" referrerpolicy="no-referrer"
                 onerror="this.style.display='none'">
            <div>
                <h2>${details.name} <span class="symbol">${details.symbol.toUpperCase()}</span></h2>
                <p style="color: var(--text-secondary); font-size: 0.9em;">Ранг #${details.market_cap_rank}</p>
            </div>
        </div>
        ${contractHtml}
        <div class="coin-stats">
            <div class="stat-card"><div class="stat-label">Цена</div><div class="stat-value">${formatPrice(md.current_price[currentCurrency])}</div></div>
            <div class="stat-card"><div class="stat-label">24ч изменение</div><div class="stat-value ${md.price_change_percentage_24h >= 0 ? 'positive' : 'negative'}">${formatChange(md.price_change_percentage_24h)}</div></div>
            <div class="stat-card"><div class="stat-label">7д изменение</div><div class="stat-value ${md.price_change_percentage_7d >= 0 ? 'positive' : 'negative'}">${formatChange(md.price_change_percentage_7d)}</div></div>
            <div class="stat-card"><div class="stat-label">Капитализация</div><div class="stat-value">${formatMarketCap(md.market_cap[currentCurrency])}</div></div>
            <div class="stat-card"><div class="stat-label">Объём 24ч</div><div class="stat-value">${formatMarketCap(md.total_volume[currentCurrency])}</div></div>
            <div class="stat-card"><div class="stat-label">ATH</div><div class="stat-value">${formatPrice(md.ath[currentCurrency])}</div></div>
        </div>
        <div class="chart-container">
            <h3>График</h3>
            <div class="chart-periods">
                <button class="period-btn" data-days="1">1Д</button>
                <button class="period-btn active" data-days="7">1Н</button>
                <button class="period-btn" data-days="30">1М</button>
                <button class="period-btn" data-days="365">1Г</button>
                <button class="period-btn" data-days="max">Всё</button>
            </div>
            <canvas id="coinChart"></canvas>
        </div>
        <div class="coin-description">
            <h3>Описание</h3>
            <p>${descText}</p>
            <div class="coin-links">
                ${details.links.homepage[0] ? `<a href="${details.links.homepage[0]}" target="_blank" rel="noopener">🌐 Официальный сайт</a>` : ''}
                ${contract && contract.explorerUrl ? `<a href="${contract.explorerUrl}" target="_blank" rel="noopener">🔗 Explorer</a>` : ''}
                ${twitter ? `<a href="https://x.com/${twitter}" target="_blank" rel="noopener">🐦 X.com</a>` : ''}
            </div>
        </div>`;

    // Обработчики периодов с дебаунсом
    document.querySelectorAll('.period-btn').forEach(btn => {
        btn.addEventListener('click', () => {
            if (isChartLoading) return; // игнорируем клики во время загрузки
            document.querySelectorAll('.period-btn').forEach(b => b.classList.remove('active'));
            btn.classList.add('active');
            const days = btn.dataset.days;
            currentChartDays = days === 'max' ? 'max' : parseInt(days);
            loadChart(currentCoinId, currentChartDays);
        });
    });
}

// ============================================================
// ГРАФИК — ИСПРАВЛЕННАЯ ВЕРСИЯ
// ============================================================
function chartLayout(canvas) {
    const rect = canvas.getBoundingClientRect();
    const W = rect.width, H = 300;
    const padL = 64, padR = 16, padT = 16, padB = 34;
    return { W, H, padL, padR, padT, padB, plotW: W - padL - padR, plotH: H - padT - padB };
}
function axisPrice(v) {
    if (v >= 1000) return '$' + (v / 1000).toFixed(1) + 'k';
    if (v >= 1) return '$' + v.toFixed(2);
    if (v >= 0.01) return '$' + v.toFixed(4);
    return '$' + v.toPrecision(3);
}
function getVar(name) { return getComputedStyle(document.body).getPropertyValue(name).trim(); }

function safeMin(arr) {
    let m = arr[0];
    for (let i = 1; i < arr.length; i++) if (arr[i] < m) m = arr[i];
    return m;
}
function safeMax(arr) {
    let m = arr[0];
    for (let i = 1; i < arr.length; i++) if (arr[i] > m) m = arr[i];
    return m;
}

function downsample(points, maxPoints) {
    if (points.length <= maxPoints) return points;
    const step = points.length / maxPoints;
    const result = [];
    for (let i = 0; i < maxPoints; i++) {
        result.push(points[Math.floor(i * step)]);
    }
    return result;
}

async function loadChart(id, days) {
    const canvas = document.getElementById('coinChart');
    if (!canvas) return;
    if (isChartLoading) return; // дебаунс
    isChartLoading = true;

    const container = canvas.parentElement;
    // Удаляем старые errDiv и лоадеры
    container.querySelectorAll('.chart-error, .chart-loader').forEach(el => el.remove());
    // Скрываем canvas, показываем лоадер
    canvas.style.display = 'none';
    const loader = document.createElement('div');
    loader.className = 'chart-loader';
    loader.textContent = 'Загрузка графика…';
    container.appendChild(loader);

    // Сброс тултипа/крестлайна
    container.querySelectorAll('.chart-crosshair, .chart-tooltip').forEach(el => el.remove());
    chartInteractionBound = false;

    try {
        const data = await fetchWithRetry(`https://api.coingecko.com/api/v3/coins/${id}/market_chart?vs_currency=${currentCurrency}&days=${days}`);
        let points = data.prices;
        if (points.length > 400) {
            points = downsample(points, 400);
        }
        chartPoints = points;
        // Убираем лоадер, показываем canvas
        loader.remove();
        canvas.style.display = 'block';
        drawChart(points);
        setupChartInteraction(canvas, points);
    } catch (e) {
        console.error('Ошибка графика:', e);
        loader.remove();
        canvas.style.display = 'none';
        const errDiv = document.createElement('div');
        errDiv.className = 'chart-error';
        // Отдельный текст для 429
        if (e.message && e.message.includes('лимит')) {
            errDiv.textContent = '⚠️ Лимит API исчерпан. Подождите минуту и попробуйте снова.';
        } else {
            errDiv.textContent = '⚠️ График недоступен. Попробуйте другой период.';
        }
        container.appendChild(errDiv);
    } finally {
        isChartLoading = false;
    }
}

function drawChart(points) {
    const canvas = document.getElementById('coinChart');
    if (!canvas || !points || !points.length) return;
    const ctx = canvas.getContext('2d');
    const dpr = window.devicePixelRatio || 1;
    const { W, H, padL, padR, padT, padB, plotW, plotH } = chartLayout(canvas);
    canvas.width = W * dpr; canvas.height = H * dpr;
    ctx.scale(dpr, dpr);

    const prices = points.map(p => p[1]);
    const times = points.map(p => p[0]);
    const min = safeMin(prices), max = safeMax(prices);
    const range = max - min || 1;
    const n = points.length;
    const xFor = i => padL + (i / (n - 1)) * plotW;
    const yFor = v => padT + (1 - (v - min) / range) * plotH;
    const gridColor = 'rgba(148,163,184,0.12)';
    const labelColor = getVar('--text-secondary') || '#94a3b8';
    ctx.font = '11px -apple-system, Segoe UI, Roboto, sans-serif';

    const gridLines = 4;
    for (let g = 0; g <= gridLines; g++) {
        const val = min + range * (g / gridLines);
        const y = yFor(val);
        ctx.strokeStyle = gridColor; ctx.lineWidth = 1;
        ctx.beginPath(); ctx.moveTo(padL, y); ctx.lineTo(W - padR, y); ctx.stroke();
        ctx.fillStyle = labelColor; ctx.textAlign = 'right'; ctx.textBaseline = 'middle';
        ctx.fillText(axisPrice(val), padL - 8, y);
    }
    const ticks = 6;
    for (let t = 0; t <= ticks; t++) {
        const idx = Math.round((t / ticks) * (n - 1));
        const x = xFor(idx);
        ctx.strokeStyle = gridColor; ctx.lineWidth = 1;
        ctx.beginPath(); ctx.moveTo(x, padT); ctx.lineTo(x, padT + plotH); ctx.stroke();
        const d = new Date(times[idx]);
        let label;
        if (currentChartDays === 1) {
            label = d.toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit' });
        } else if (currentChartDays === 'max' || currentChartDays >= 365) {
            label = d.toLocaleDateString('ru-RU', { month: 'short', year: '2-digit' });
        } else {
            label = d.toLocaleDateString('ru-RU', { day: 'numeric', month: 'short' });
        }
        ctx.fillStyle = labelColor; ctx.textAlign = 'center'; ctx.textBaseline = 'top';
        ctx.fillText(label, x, padT + plotH + 8);
    }
    const isUp = prices[prices.length - 1] >= prices[0];
    const color = isUp ? getVar('--positive') || '#10b981' : getVar('--negative') || '#ef4444';
    const grad = ctx.createLinearGradient(0, padT, 0, padT + plotH);
    grad.addColorStop(0, isUp ? 'rgba(16,185,129,0.22)' : 'rgba(239,68,68,0.22)');
    grad.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.beginPath();
    ctx.moveTo(xFor(0), padT + plotH);
    prices.forEach((p, i) => ctx.lineTo(xFor(i), yFor(p)));
    ctx.lineTo(xFor(n - 1), padT + plotH);
    ctx.closePath();
    ctx.fillStyle = grad; ctx.fill();
    ctx.beginPath();
    prices.forEach((p, i) => { const x = xFor(i), y = yFor(p); if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y); });
    ctx.strokeStyle = color; ctx.lineWidth = 2; ctx.lineJoin = 'round'; ctx.lineCap = 'round';
    ctx.stroke();
}

function setupChartInteraction(canvas, points) {
    if (!canvas || !points || !points.length) return;
    if (chartInteractionBound) return;
    chartInteractionBound = true;

    const container = canvas.parentElement;
    const crosshair = document.createElement('div');
    crosshair.className = 'chart-crosshair';
    container.appendChild(crosshair);
    const tooltip = document.createElement('div');
    tooltip.className = 'chart-tooltip';
    container.appendChild(tooltip);

    canvas.addEventListener('mousemove', (e) => {
        const pts = chartPoints;
        if (!pts || !pts.length) return;
        const { padL, padT, plotW, plotH } = chartLayout(canvas);
        const prices = pts.map(p => p[1]);
        const ts = pts.map(p => p[0]);
        const min = safeMin(prices), max = safeMax(prices);
        const range = max - min || 1;
        const n = prices.length;
        const step = plotW / (n - 1);

        const r = canvas.getBoundingClientRect();
        const x = e.clientX - r.left;
        let idx = Math.round((x - padL) / step);
        idx = Math.max(0, Math.min(n - 1, idx));
        const cx = padL + idx * step;
        const cy = padT + (1 - (prices[idx] - min) / range) * plotH;
        crosshair.style.left = (cx + canvas.offsetLeft) + 'px';
        crosshair.style.opacity = '1';
        const dateStr = new Date(ts[idx]).toLocaleString('ru-RU', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
        tooltip.innerHTML = `<div class="tt-price">${formatPrice(prices[idx])}</div><div class="tt-date">${dateStr}</div>`;
        tooltip.style.opacity = '1';
        let ttLeft = cx + canvas.offsetLeft + 12;
        if (ttLeft + tooltip.offsetWidth > container.clientWidth) ttLeft = cx + canvas.offsetLeft - tooltip.offsetWidth - 12;
        let ttTop = cy + canvas.offsetTop - tooltip.offsetHeight - 12;
        if (ttTop < 0) ttTop = cy + canvas.offsetTop + 12;
        tooltip.style.left = ttLeft + 'px';
        tooltip.style.top = ttTop + 'px';
    });
    canvas.addEventListener('mouseleave', () => { crosshair.style.opacity = '0'; tooltip.style.opacity = '0'; });
}

function closeCoinPage() {
    document.getElementById('mainView').style.display = 'block';
    document.getElementById('coinView').style.display = 'none';
    hideGlobalTooltip();
}

document.querySelectorAll('#cryptoTable th[data-col]').forEach((th, i) => {
    th.addEventListener('click', () => {
        if (sortCol === i) sortAsc = !sortAsc; else { sortCol = i; sortAsc = true; }
        displayCryptoData();
    });
});

const searchInput = document.getElementById('searchInput');
const clearBtn = document.getElementById('clearSearch');
searchInput.addEventListener('input', () => {
    clearBtn.style.display = searchInput.value ? 'flex' : 'none';
    displayCryptoData();
});
clearBtn.addEventListener('click', () => {
    searchInput.value = '';
    clearBtn.style.display = 'none';
    displayCryptoData();
    searchInput.focus();
});

document.getElementById('currencySelect').addEventListener('change', (e) => { currentCurrency = e.target.value; fetchCryptoData(); });
document.getElementById('watchlistToggle').addEventListener('click', () => {
    showWatchlistOnly = !showWatchlistOnly;
    document.getElementById('watchlistToggle').classList.toggle('active');
    displayCryptoData();
});
document.getElementById('backButton').addEventListener('click', closeCoinPage);

fetchCryptoData();
loadFx();
setInterval(fetchCryptoData, 90000);
setInterval(loadFx, FX_CACHE_TTL);

// ============================================================
// НОВОСТИ: только ForkLog
// ============================================================
const RSS_SOURCES = {
    forklog: { name: 'ForkLog', url: 'https://forklog.com/feed/' }
};
const RSS_CACHE_KEY = 'coinradar_news_cache_v4';
const RSS_CACHE_TTL = 15 * 60 * 1000;
let newsLoaded = false;
let allNewsItems = [];

async function loadNews() {
    const container = document.getElementById('newsList');
    const cached = JSON.parse(localStorage.getItem(RSS_CACHE_KEY) || 'null');
    if (cached && (Date.now() - cached.ts < RSS_CACHE_TTL) && Array.isArray(cached.items)) {
        allNewsItems = cached.items.filter(n => RSS_SOURCES[n.source]);
        allNewsItems.forEach((n, i) => n.uid = i);
        renderNews();
        newsLoaded = true;
        return;
    }
    container.innerHTML = '<div class="loading">Загрузка новостей...</div>';
    const results = await Promise.allSettled(
        Object.entries(RSS_SOURCES).map(([key, src]) =>
            fetch(`https://api.rss2json.com/v1/api.json?rss_url=${encodeURIComponent(src.url)}&count=20`)
                .then(r => r.json())
                .then(data => {
                    if (data.status !== 'ok') throw new Error('RSS error');
                    return data.items.map(item => ({
                        source: key, sourceName: src.name,
                        title: item.title, link: item.link, pubDate: item.pubDate,
                        content: item.content || item.description || ''
                    }));
                })
        )
    );
    allNewsItems = [];
    results.forEach(r => { if (r.status === 'fulfilled' && Array.isArray(r.value)) allNewsItems.push(...r.value); });
    allNewsItems.sort((a, b) => new Date(b.pubDate) - new Date(a.pubDate));
    allNewsItems.forEach((n, i) => n.uid = i);
    localStorage.setItem(RSS_CACHE_KEY, JSON.stringify({ ts: Date.now(), items: allNewsItems }));
    renderNews();
    newsLoaded = true;
}

function stripHtml(html) {
    const tmp = document.createElement('div');
    tmp.innerHTML = html || '';
    return (tmp.textContent || tmp.innerText || '').trim();
}

function renderNews() {
    const container = document.getElementById('newsList');
    if (allNewsItems.length === 0) {
        container.innerHTML = '<div class="news-empty">⚠️ Не удалось загрузить новости. Попробуйте позже.</div>';
        return;
    }
    container.innerHTML = allNewsItems.map(n => {
        const date = new Date(n.pubDate).toLocaleDateString('ru-RU', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
        const excerpt = stripHtml(n.content).slice(0, 150);
        return `
        <div class="news-card" onclick="openArticle(${n.uid})">
            <span class="news-source">${n.sourceName}</span>
            <div class="news-title">${n.title}</div>
            <div class="news-excerpt">${excerpt}${excerpt.length >= 150 ? '…' : ''}</div>
            <div class="news-meta">
                <span class="news-date">${date}</span>
                <span class="news-read-more">Читать →</span>
            </div>
        </div>`;
    }).join('');
}

function openArticle(uid) {
    const article = allNewsItems.find(n => n.uid === uid);
    if (!article) return;
    document.querySelectorAll('.view').forEach(v => v.classList.remove('active'));
    document.getElementById('view-article').classList.add('active');
    window.scrollTo({ top: 0, behavior: 'smooth' });
    const container = document.getElementById('articleContent');
    const date = new Date(article.pubDate).toLocaleDateString('ru-RU', { day: 'numeric', month: 'long', year: 'numeric', hour: '2-digit', minute: '2-digit' });
    container.innerHTML = `
        <h1>${article.title}</h1>
        <div class="post-meta-bar"><span>${article.sourceName}</span><span>${date}</span></div>
        <div class="post-content">${article.content}</div>
        <a href="${article.link}" target="_blank" rel="noopener" class="news-source-link">Источник: ${article.sourceName} →</a>`;
}

document.getElementById('backToNews').addEventListener('click', () => switchView('news'));