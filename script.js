let currentData = [];
let previousData = {};
let watchlist = JSON.parse(localStorage.getItem('coinradar_watchlist') || '[]');
let currentCurrency = 'usd';
let showWatchlistOnly = false;
let sortCol = -1;
let sortAsc = true;
let retryCount = 0;

const currencySymbols = { usd: '$', eur: '€', rub: '₽' };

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
        strk: '#000000', tusd: '#0074d4'
    };
    return colors[(symbol || '').toLowerCase()] || '#3b82f6';
}

// --- Перевод ---
function splitIntoChunks(text, maxLen) {
    if (text.length <= maxLen) return [text];
    const words = text.split(' ');
    const chunks = [];
    let current = '';
    for (const w of words) {
        if ((current + ' ' + w).trim().length > maxLen) {
            chunks.push(current.trim());
            current = w;
        } else {
            current = (current ? current + ' ' : '') + w;
        }
    }
    if (current.trim()) chunks.push(current.trim());
    return chunks;
}
function translateText(text) {
    const chunks = splitIntoChunks(text, 450);
    return Promise.all(chunks.map(chunk =>
        fetch(`https://api.mymemory.translated.net/get?q=${encodeURIComponent(chunk)}&langpair=en|ru`)
            .then(r => r.json())
            .then(d => (d.responseData && d.responseData.translatedText) ? d.responseData.translatedText : chunk)
            .catch(() => chunk)
    )).then(parts => parts.join(' '));
}
function withTimeout(promise, ms) {
    return Promise.race([promise, new Promise((_, rej) => setTimeout(() => rej(new Error('timeout')), ms))]);
}
async function getRussianDescription(details) {
    if (details.description && details.description.ru && details.description.ru.trim()) {
        return { text: details.description.ru.trim(), source: 'coingecko' };
    }
    const en = details.description && details.description.en ? details.description.en.trim() : '';
    if (!en) return { text: 'Описание недоступно.', source: 'none' };
    const toTranslate = en.length > 2000 ? en.slice(0, 2000).replace(/\s+\S*$/, '') + '…' : en;
    try {
        const translated = await withTimeout(translateText(toTranslate), 10000);
        return { text: translated, source: 'auto' };
    } catch (e) {
        return { text: en, source: 'none' };
    }
}

// --- Загрузка с ретраями ---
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
            img.onload = () => {
                const icon = document.getElementById(`icon-${crypto.id}`);
                if (icon) icon.outerHTML = `<img class="crypto-img" src="${crypto.image}" alt="${crypto.name}">`;
            };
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
    return `<svg class="sparkline" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">
        <path d="${path}" fill="none" stroke="${color}" stroke-width="1.5"/></svg>`;
}

function displayLeaders() {
    const valid = currentData.filter(c => c.price_change_percentage_24h !== null);
    const gainers = [...valid].sort((a, b) => b.price_change_percentage_24h - a.price_change_percentage_24h).slice(0, 3);
    const losers = [...valid].sort((a, b) => a.price_change_percentage_24h - b.price_change_percentage_24h).slice(0, 3);
    document.getElementById('topGainers').innerHTML = gainers.map(c => `
        <div class="leader-item" onclick="openCoinPage('${c.id}')">
            <span class="leader-name">${c.name} (${c.symbol.toUpperCase()})</span>
            <span class="leader-change positive">+${c.price_change_percentage_24h.toFixed(2)}%</span>
        </div>`).join('');
    document.getElementById('topLosers').innerHTML = losers.map(c => `
        <div class="leader-item" onclick="openCoinPage('${c.id}')">
            <span class="leader-name">${c.name} (${c.symbol.toUpperCase()})</span>
            <span class="leader-change negative">${c.price_change_percentage_24h.toFixed(2)}%</span>
        </div>`).join('');
}

function toggleWatchlist(id) {
    const idx = watchlist.indexOf(id);
    if (idx > -1) watchlist.splice(idx, 1); else watchlist.push(id);
    localStorage.setItem('coinradar_watchlist', JSON.stringify(watchlist));
    displayCryptoData();
}

async function openCoinPage(id) {
    document.getElementById('mainView').style.display = 'none';
    document.getElementById('coinView').style.display = 'block';
    document.getElementById('coinContent').innerHTML = '<div class="loading">Загрузка данных монеты...</div>';
    try {
        const [details, chart] = await Promise.all([
            fetchWithRetry(`https://api.coingecko.com/api/v3/coins/${id}?localization=true&tickers=false&market_data=true&community_data=false&developer_data=false`),
            fetchWithRetry(`https://api.coingecko.com/api/v3/coins/${id}/market_chart?vs_currency=${currentCurrency}&days=7`)
        ]);
        const descInfo = await getRussianDescription(details);
        renderCoinPage(details, chart, descInfo);
    } catch (error) {
        document.getElementById('coinContent').innerHTML = '<div class="loading">⚠️ Ошибка загрузки</div>';
    }
}

function renderCoinPage(details, chart, descInfo) {
    const md = details.market_data;
    const prices = chart.prices.map(p => p[1]);
    let badgeHtml = '';
    if (descInfo.source === 'auto') badgeHtml = `<span class="desc-badge">🤖 Автоматический перевод с английского</span>`;
    else if (descInfo.source === 'none') badgeHtml = `<span class="desc-badge warn">⚠️ Перевод недоступен — оригинал (EN)</span>`;
    document.getElementById('coinContent').innerHTML = `
        <div class="coin-header">
            <img src="${details.image.large}" alt="${details.name}">
            <div>
                <h2>${details.name} <span class="symbol">${details.symbol.toUpperCase()}</span></h2>
                <p style="color: var(--text-secondary); font-size: 0.9em;">Ранг #${details.market_cap_rank}</p>
            </div>
        </div>
        <div class="coin-stats">
            <div class="stat-card"><div class="stat-label">Цена</div><div class="stat-value">${formatPrice(md.current_price[currentCurrency])}</div></div>
            <div class="stat-card"><div class="stat-label">24ч изменение</div><div class="stat-value ${md.price_change_percentage_24h >= 0 ? 'positive' : 'negative'}">${formatChange(md.price_change_percentage_24h)}</div></div>
            <div class="stat-card"><div class="stat-label">7д изменение</div><div class="stat-value ${md.price_change_percentage_7d >= 0 ? 'positive' : 'negative'}">${formatChange(md.price_change_percentage_7d)}</div></div>
            <div class="stat-card"><div class="stat-label">Капитализация</div><div class="stat-value">${formatMarketCap(md.market_cap[currentCurrency])}</div></div>
            <div class="stat-card"><div class="stat-label">Объём 24ч</div><div class="stat-value">${formatMarketCap(md.total_volume[currentCurrency])}</div></div>
            <div class="stat-card"><div class="stat-label">ATH</div><div class="stat-value">${formatPrice(md.ath[currentCurrency])}</div></div>
        </div>
        <div class="chart-container">
            <h3>График за 7 дней</h3>
            <canvas id="coinChart"></canvas>
        </div>
        <div class="coin-description">
            <h3>Описание ${badgeHtml}</h3>
            <p>${descInfo.text}</p>
            <div class="coin-links">
                ${details.links.homepage[0] ? `<a href="${details.links.homepage[0]}" target="_blank">🌐 Официальный сайт</a>` : ''}
                ${details.links.blockchain_site[0] ? `<a href="${details.links.blockchain_site[0]}" target="_blank">🔗 Explorer</a>` : ''}
                ${details.links.subreddit_url ? `<a href="${details.links.subreddit_url}" target="_blank">💬 Reddit</a>` : ''}
            </div>
        </div>`;
    drawChart(prices);
}

function drawChart(prices) {
    const canvas = document.getElementById('coinChart');
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    const rect = canvas.getBoundingClientRect();
    canvas.width = rect.width;
    canvas.height = 280;
    const width = canvas.width, height = canvas.height, padding = 20;
    const min = Math.min(...prices), max = Math.max(...prices);
    const range = max - min || 1;
    const step = (width - padding * 2) / (prices.length - 1);
    const isUp = prices[prices.length - 1] >= prices[0];
    const color = isUp ? '#10b981' : '#ef4444';
    ctx.clearRect(0, 0, width, height);
    ctx.strokeStyle = color;
    ctx.lineWidth = 2;
    ctx.lineJoin = 'round';
    ctx.beginPath();
    prices.forEach((price, i) => {
        const x = padding + i * step;
        const y = height - padding - ((price - min) / range) * (height - padding * 2);
        if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
    });
    ctx.stroke();
}

function closeCoinPage() {
    document.getElementById('mainView').style.display = 'block';
    document.getElementById('coinView').style.display = 'none';
}

document.querySelectorAll('#cryptoTable th').forEach((th, i) => {
    th.addEventListener('click', () => {
        if (sortCol === i) sortAsc = !sortAsc; else { sortCol = i; sortAsc = true; }
        displayCryptoData();
    });
});
document.getElementById('searchInput').addEventListener('input', () => displayCryptoData());
document.getElementById('currencySelect').addEventListener('change', (e) => { currentCurrency = e.target.value; fetchCryptoData(); });
document.getElementById('watchlistToggle').addEventListener('click', () => {
    showWatchlistOnly = !showWatchlistOnly;
    document.getElementById('watchlistToggle').classList.toggle('active');
    displayCryptoData();
});
document.getElementById('themeToggle').addEventListener('click', () => {
    document.body.classList.toggle('light-theme');
    document.getElementById('themeToggle').textContent = document.body.classList.contains('light-theme') ? '☀️' : '🌙';
});
document.getElementById('backButton').addEventListener('click', closeCoinPage);

fetchCryptoData();
setInterval(fetchCryptoData, 90000);