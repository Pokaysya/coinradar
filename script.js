let currentData = [];
let previousData = {};
let watchlist = JSON.parse(localStorage.getItem('coinradar_watchlist') || '[]');
let currentCurrency = 'usd';
let showWatchlistOnly = false;
let sortCol = -1;
let sortAsc = true;
let retryCount = 0;

const currencySymbols = { usd: '$', eur: '€', rub: '₽' };
const globalTooltip = document.getElementById('tooltip');

// ============================================================
// НАВИГАЦИЯ МЕЖДУ VIEW
// ============================================================
function switchView(viewName) {
    document.querySelectorAll('.view').forEach(v => v.classList.remove('active'));
    document.querySelectorAll('.nav-btn').forEach(b => b.classList.remove('active'));
    const target = document.getElementById(`view-${viewName}`);
    if (target) target.classList.add('active');
    const btn = document.querySelector(`.nav-btn[data-view="${viewName}"]`);
    if (btn) btn.classList.add('active');
    window.scrollTo({ top: 0, behavior: 'smooth' });

    // Ленивая загрузка
    if (viewName === 'news' && !newsLoaded) loadNews();
    if (viewName === 'blog') renderBlogList();
}

document.querySelectorAll('.nav-btn').forEach(btn => {
    btn.addEventListener('click', () => switchView(btn.dataset.view));
});

// ============================================================
// РЫНОК: форматирование, цвета, прокси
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
    document.getElementById('mainView').style.display = 'none';
    document.getElementById('coinView').style.display = 'block';
    document.getElementById('coinContent').innerHTML = '<div class="loading">Загрузка данных монеты...</div>';
    try {
        const [details, chart] = await Promise.all([
            fetchWithRetry(`https://api.coingecko.com/api/v3/coins/${id}?localization=true&tickers=false&market_data=true&community_data=false&developer_data=false`),
            fetchWithRetry(`https://api.coingecko.com/api/v3/coins/${id}/market_chart?vs_currency=${currentCurrency}&days=7`)
        ]);
        const descText = getDescription(details);
        renderCoinPage(details, chart, descText);
    } catch (error) {
        document.getElementById('coinContent').innerHTML = '<div class="loading">⚠️ Ошибка загрузки</div>';
    }
}

function renderCoinPage(details, chart, descText) {
    const md = details.market_data;
    const prices = chart.prices.map(p => p[1]);
    document.getElementById('coinContent').innerHTML = `
        <div class="coin-header">
            <img src="${details.image.large}" alt="${details.name}" referrerpolicy="no-referrer"
                 onerror="this.style.display='none'">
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
            <h3>Описание</h3>
            <p>${descText}</p>
            <div class="coin-links">
                ${details.links.homepage[0] ? `<a href="${details.links.homepage[0]}" target="_blank" rel="noopener">🌐 Официальный сайт</a>` : ''}
                ${details.links.blockchain_site[0] ? `<a href="${details.links.blockchain_site[0]}" target="_blank" rel="noopener">🔗 Explorer</a>` : ''}
                ${details.links.subreddit_url ? `<a href="${details.links.subreddit_url}" target="_blank" rel="noopener">💬 Reddit</a>` : ''}
            </div>
        </div>`;
    drawChart(prices);
    setupChartInteraction(document.getElementById('coinChart'), chart.prices);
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

function setupChartInteraction(canvas, points) {
    if (!canvas || !points || !points.length) return;
    const container = canvas.parentElement;
    let crosshair = container.querySelector('.chart-crosshair');
    let tooltip = container.querySelector('.chart-tooltip');
    if (!crosshair) { crosshair = document.createElement('div'); crosshair.className = 'chart-crosshair'; container.appendChild(crosshair); }
    if (!tooltip) { tooltip = document.createElement('div'); tooltip.className = 'chart-tooltip'; container.appendChild(tooltip); }

    const prices = points.map(p => p[1]);
    const ts = points.map(p => p[0]);
    const rect = canvas.getBoundingClientRect();
    const width = rect.width, height = rect.height, padding = 20;
    const min = Math.min(...prices), max = Math.max(...prices);
    const range = max - min || 1;
    const step = (width - padding * 2) / (prices.length - 1);

    canvas.addEventListener('mousemove', (e) => {
        const r = canvas.getBoundingClientRect();
        const x = e.clientX - r.left;
        let idx = Math.round((x - padding) / step);
        idx = Math.max(0, Math.min(prices.length - 1, idx));
        const cx = padding + idx * step;
        const cy = height - padding - ((prices[idx] - min) / range) * (height - padding * 2);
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
    canvas.addEventListener('mouseleave', () => {
        crosshair.style.opacity = '0';
        tooltip.style.opacity = '0';
    });
}

function closeCoinPage() {
    document.getElementById('mainView').style.display = 'block';
    document.getElementById('coinView').style.display = 'none';
    hideGlobalTooltip();
}

document.querySelectorAll('#cryptoTable th').forEach((th, i) => {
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
document.getElementById('themeToggle').addEventListener('click', () => {
    document.body.classList.toggle('light-theme');
    document.getElementById('themeToggle').textContent = document.body.classList.contains('light-theme') ? '☀️' : '🌙';
});
document.getElementById('backButton').addEventListener('click', closeCoinPage);

fetchCryptoData();
setInterval(fetchCryptoData, 90000);

// ============================================================
// НОВОСТИ: RSS через rss2json
// ============================================================
const RSS_SOURCES = {
    forklog: { name: 'ForkLog', url: 'https://forklog.com/feed/' },
    bits: { name: 'Bits.media', url: 'https://bits.media/feed/' },
    coindesk: { name: 'CoinDesk', url: 'https://www.coindesk.com/arc/outboundfeeds/rss/' }
};
const RSS_CACHE_KEY = 'coinradar_news_cache';
const RSS_CACHE_TTL = 15 * 60 * 1000; // 15 минут
let newsLoaded = false;
let allNewsItems = [];
let currentNewsSource = 'all';

async function loadNews() {
    const container = document.getElementById('newsList');
    const cached = JSON.parse(localStorage.getItem(RSS_CACHE_KEY) || 'null');
    
    if (cached && (Date.now() - cached.ts < RSS_CACHE_TTL)) {
        allNewsItems = cached.items;
        renderNews();
        newsLoaded = true;
        return;
    }

    container.innerHTML = '<div class="loading">Загрузка новостей...</div>';
    
    const results = await Promise.allSettled(
        Object.entries(RSS_SOURCES).map(([key, src]) =>
            fetch(`https://api.rss2json.com/v1/api.json?rss_url=${encodeURIComponent(src.url)}&count=10`)
                .then(r => r.json())
                .then(data => {
                    if (data.status !== 'ok') throw new Error('RSS error');
                    return data.items.map(item => ({
                        source: key,
                        sourceName: src.name,
                        title: item.title,
                        link: item.link,
                        pubDate: item.pubDate,
                        thumbnail: item.thumbnail || item.enclosure?.link || null,
                        description: stripHtml(item.description || '').slice(0, 180)
                    }));
                })
        )
    );

    allNewsItems = [];
    results.forEach(r => {
        if (r.status === 'fulfilled' && Array.isArray(r.value)) {
            allNewsItems.push(...r.value);
        }
    });

    // Сортировка по дате (новые сверху)
    allNewsItems.sort((a, b) => new Date(b.pubDate) - new Date(a.pubDate));

    localStorage.setItem(RSS_CACHE_KEY, JSON.stringify({ ts: Date.now(), items: allNewsItems }));
    renderNews();
    newsLoaded = true;
}

function stripHtml(html) {
    const tmp = document.createElement('div');
    tmp.innerHTML = html;
    return tmp.textContent || tmp.innerText || '';
}

function renderNews() {
    const container = document.getElementById('newsList');
    const filtered = currentNewsSource === 'all' 
        ? allNewsItems 
        : allNewsItems.filter(n => n.source === currentNewsSource);

    if (filtered.length === 0) {
        container.innerHTML = '<div class="loading">Новостей пока нет</div>';
        return;
    }

    container.innerHTML = filtered.map(n => {
        const date = new Date(n.pubDate).toLocaleDateString('ru-RU', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
        return `
        <a class="news-card" href="${n.link}" target="_blank" rel="noopener">
            <span class="news-source">${n.sourceName}</span>
            <div class="news-title">${n.title}</div>
            <div class="news-excerpt">${n.description}${n.description.length >= 180 ? '...' : ''}</div>
            <div class="news-meta">
                <span class="news-date">${date}</span>
                <span class="news-read-more">Читать →</span>
            </div>
        </a>`;
    }).join('');
}

document.querySelectorAll('.source-btn').forEach(btn => {
    btn.addEventListener('click', () => {
        document.querySelectorAll('.source-btn').forEach(b => b.classList.remove('active'));
        btn.classList.add('active');
        currentNewsSource = btn.dataset.source;
        renderNews();
    });
});

// ============================================================
// БЛОГ: статьи из posts.json + markdown через marked.js
// ============================================================
// Чтобы добавить новую статью:
// 1. Создай файл posts/slug.md в репозитории
// 2. Добавь запись в массив POSTS_LIST ниже
const POSTS_LIST = [
    {
        slug: 'xrp-prognoz-2030',
        title: 'XRP в 2030: реальный взгляд без хайпа',
        excerpt: 'Разбираем факторы, которые реально влияют на цену XRP: институциональное внедрение, регуляция, ISO 20022. Без сказок про $589.',
        date: '2026-12-20',
        author: 'Команда CoinRadar',
        tags: ['XRP', 'Аналитика', 'Прогноз'],
        readTime: '7 мин'
    }
    // Добавляй новые статьи сюда
];

let blogPostsCache = {};

function renderBlogList() {
    const container = document.getElementById('blogList');
    if (POSTS_LIST.length === 0) {
        container.innerHTML = '<div class="loading">Статей пока нет. Загляни позже!</div>';
        return;
    }
    container.innerHTML = POSTS_LIST.map(post => {
        const date = new Date(post.date).toLocaleDateString('ru-RU', { day: 'numeric', month: 'long', year: 'numeric' });
        return `
        <div class="blog-card" onclick="openPost('${post.slug}')">
            <div class="blog-tags">
                ${post.tags.map(t => `<span class="blog-tag">${t}</span>`).join('')}
            </div>
            <div class="blog-title">${post.title}</div>
            <div class="blog-excerpt">${post.excerpt}</div>
            <div class="blog-meta">
                <span class="blog-author">${post.author}</span>
                <span>${date} · ${post.readTime}</span>
            </div>
        </div>`;
    }).join('');
}

async function openPost(slug) {
    document.querySelectorAll('.view').forEach(v => v.classList.remove('active'));
    document.getElementById('view-post').classList.add('active');
    document.querySelectorAll('.nav-btn').forEach(b => b.classList.remove('active'));
    window.scrollTo({ top: 0, behavior: 'smooth' });

    const container = document.getElementById('postContent');
    container.innerHTML = '<div class="loading">Загрузка статьи...</div>';

    // Удаляем старый Giscus если был
    const oldGiscus = document.querySelector('#giscus-container script[src*="giscus"]');
    if (oldGiscus) oldGiscus.remove();
    const oldFrame = document.querySelector('#giscus-container iframe');
    if (oldFrame) oldFrame.remove();

    try {
        // Пробуем загрузить .md файл из папки posts/
        let mdContent = blogPostsCache[slug];
        if (!mdContent) {
            const resp = await fetch(`posts/${slug}.md`);
            if (!resp.ok) throw new Error('Файл не найден');
            mdContent = await resp.text();
            blogPostsCache[slug] = mdContent;
        }

        const postMeta = POSTS_LIST.find(p => p.slug === slug);
        if (!postMeta) throw new Error('Метаданные не найдены');

        // Парсим frontmatter (если есть) и контент
        const { meta, content } = parseFrontmatter(mdContent);
        const htmlContent = marked.parse(content);
        const date = new Date(postMeta.date).toLocaleDateString('ru-RU', { day: 'numeric', month: 'long', year: 'numeric' });

        container.innerHTML = `
            <h1>${postMeta.title}</h1>
            <div class="post-meta-bar">
                <span class="blog-author">✍️ ${postMeta.author}</span>
                <span>📅 ${date}</span>
                <span>⏱️ ${postMeta.readTime}</span>
                <div class="blog-tags">
                    ${postMeta.tags.map(t => `<span class="blog-tag">${t}</span>`).join('')}
                </div>
            </div>
            <div class="post-content">${htmlContent}</div>
        `;

        // Загружаем Giscus
        loadGiscus(slug);
    } catch (error) {
        console.error('Ошибка загрузки поста:', error);
        container.innerHTML = `
            <h1>${POSTS_LIST.find(p => p.slug === slug)?.title || 'Статья'}</h1>
            <div class="post-content"><p>⚠️ Не удалось загрузить текст статьи. Попробуйте позже.</p></div>
        `;
    }
}

function parseFrontmatter(md) {
    const match = md.match(/^---\n([\s\S]*?)\n---\n([\s\S]*)$/);
    if (!match) return { meta: {}, content: md };
    const meta = {};
    match[1].split('\n').forEach(line => {
        const [key, ...vals] = line.split(':');
        if (key && vals.length) meta[key.trim()] = vals.join(':').trim();
    });
    return { meta, content: match[2] };
}

document.getElementById('backToBlog').addEventListener('click', () => switchView('blog'));

// ============================================================
// GISCUS: комментарии через GitHub Discussions
// ============================================================
function loadGiscus(postId) {
    const container = document.getElementById('giscus-container');
    
    // ЗАМЕНИ эти значения на свои после настройки на giscus.app
    const GISCUS_REPO = 'pokaysya/coinradar'; // твой репо
    const GISCUS_REPO_ID = 'ЗАМЕНИ_НА_СВОЙ_R'; // получить на giscus.app
    const GISCUS_CATEGORY = 'Announcements'; // категория Discussions
    const GISCUS_CATEGORY_ID = 'ЗАМЕНИ_НА_СВОЙ_C'; // получить на giscus.app

    // Если ID не заменены — показываем плейсхолдер
    if (GISCUS_REPO_ID.includes('ЗАМЕНИ') || GISCUS_CATEGORY_ID.includes('ЗАМЕНИ')) {
        container.innerHTML += `
            <div class="giscus-placeholder">
                <p>💬 Комментарии скоро появятся</p>
                <p style="font-size: 0.85em; margin-top: 8px;">Владелец сайта настраивает Giscus через giscus.app</p>
            </div>`;
        return;
    }

    const script = document.createElement('script');
    script.src = 'https://giscus.app/client.js';
    script.setAttribute('data-repo', GISCUS_REPO);
    script.setAttribute('data-repo-id', GISCUS_REPO_ID);
    script.setAttribute('data-category', GISCUS_CATEGORY);
    script.setAttribute('data-category-id', GISCUS_CATEGORY_ID);
    script.setAttribute('data-mapping', 'specific');
    script.setAttribute('data-term', postId);
    script.setAttribute('data-strict', '0');
    script.setAttribute('data-reactions-enabled', '1');
    script.setAttribute('data-emit-metadata', '0');
    script.setAttribute('data-input-position', 'bottom');
    script.setAttribute('data-theme', 'dark_dimmed');
    script.setAttribute('data-lang', 'ru');
    script.setAttribute('crossorigin', 'anonymous');
    script.async = true;
    container.appendChild(script);
}