const fs = require('fs');
const path = require('path');

function slugOf(sym) { return String(sym || '').toLowerCase().replace(/[^a-z0-9_-]/g, ''); }
function esc(s) { return String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;'); }
function fmtPrice(p) {
  if (p == null || isNaN(p)) return '—';
  if (p >= 1) return '$' + p.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  if (p >= 0.01) return '$' + p.toFixed(4);
  return '$' + p.toFixed(6);
}
function fmtCap(m) {
  if (!m) return '—';
  if (m >= 1e12) return '$' + (m / 1e12).toFixed(2) + 'T';
  if (m >= 1e9) return '$' + (m / 1e9).toFixed(2) + 'B';
  if (m >= 1e6) return '$' + (m / 1e6).toFixed(2) + 'M';
  return '$' + m.toLocaleString();
}
function fmtChange(c) { if (c == null || isNaN(c)) return '0.00%'; return (c >= 0 ? '+' : '') + c.toFixed(2) + '%'; }
function fmtDate(iso) {
  if (!iso) return '';
  const d = new Date(iso);
  if (isNaN(d.getTime())) return '';
  return d.toLocaleDateString('ru-RU', { day: 'numeric', month: 'short', year: 'numeric' });
}

const BADGE_UP = '<span class="leader-badge leader-badge-up" aria-hidden="true"><svg viewBox="0 0 16 16"><path d="M2 11.5 L6 7.5 L9 10 L14 4.5" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/><path d="M10.5 4.5 H14 V8" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg></span>';
const BADGE_DOWN = '<span class="leader-badge leader-badge-down" aria-hidden="true"><svg viewBox="0 0 16 16"><path d="M2 4.5 L6 8.5 L9 6 L14 11.5" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/><path d="M10.5 11.5 H14 V8" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg></span>';

const IC = {
  price: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="9"/><path d="M14.5 9.2c-.5-.9-1.5-1.4-2.6-1.4-1.6 0-2.7.8-2.7 2s1 1.7 2.8 2.1c1.9.4 2.9 1 2.9 2.2 0 1.3-1.2 2.1-2.9 2.1-1.3 0-2.4-.5-2.9-1.5"/><path d="M12 6.2v11.6"/></svg>',
  clock: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="9"/><path d="M12 7v5.2l3.4 2"/></svg>',
  calendar: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="3.5" y="5" width="17" height="15.5" rx="2.5"/><path d="M3.5 10h17M8.5 3v4M15.5 3v4"/></svg>',
  peak: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M2.5 19h19"/><path d="M4 15.5l4.6-6.4 3.3 3.6 3.2-5.2 4.9 8"/><circle cx="15.1" cy="7.5" r="1.6"/></svg>',
  low: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M2.5 5h19"/><path d="M4 8.5l4.6 6.4 3.3-3.6 3.2 5.2 4.9-8"/></svg>',
  rub: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="9"/><path d="M9.5 17V7.5h3.2a2.9 2.9 0 010 5.8H8.2M8.2 15.4h5"/></svg>'
};
function metric(cls, icon, label, value, tone, sub, bar) {
  return '<div class="metric ' + cls + '"><div class="metric-icon">' + icon + '</div>' +
    '<div class="metric-label">' + esc(label) + '</div>' +
    '<div class="metric-value ' + (tone || '') + '">' + esc(value) + '</div>' +
    (bar != null ? '<div class="metric-bar"><span style="width:' + Math.max(2, Math.min(100, bar)) + '%"></span></div>' : '') +
    (sub ? '<div class="metric-sub">' + esc(sub) + '</div>' : '') + '</div>';
}

const SEO_BLOCK = '<section class="seo-block" aria-label="О сервисе">' +
'<h2>Курс криптовалют онлайн в реальном времени</h2>' +
'<p>CoinRadar — бесплатный сервис мониторинга криптовалют. Здесь вы найдёте актуальный <strong>курс биткоина (BTC)</strong>, <strong>курс эфира (ETH)</strong> и более 100 других монет: цену, изменение за 24 часа и 7 дней, рыночную капитализацию, исторический максимум (ATH) и интерактивные графики. Данные обновляются автоматически, поэтому вы всегда видите свежий <strong>курс криптовалют онлайн</strong>.</p>' +
'<p>Сервис показывает <strong>лидеры роста и падения</strong> рынка, позволяет искать монеты, добавлять их в избранное и переключать валюту отображения (USD, EUR, RUB). В шапке сайта доступны актуальные <strong>курс доллара к рублю</strong> и <strong>курс евро к рублю</strong> с графиками за 7, 30 и 90 дней.</p>' +
'<h2>Новости криптовалют</h2>' +
'<p>В разделе «Новости» собраны свежие <strong>новости криптовалют</strong> и блокчейн-индустрии: регулирование, DeFi, NFT, майнинг и рыночная аналитика. Читайте материалы, не покидая сайт.</p>' +
'<h2>Частые вопросы</h2>' +
'<details><summary>Где смотреть курс криптовалют онлайн?</summary><p>На CoinRadar: таблица из 100+ монет с ценой, процентом изменения и графиком обновляется автоматически каждые 15 минут.</p></details>' +
'<details><summary>Как узнать курс доллара и евро к рублю?</summary><p>Актуальные пары USD/RUB и EUR/RUB отображаются в шапке сайта; клик по карточке открывает график курса за 7, 30 и 90 дней.</p></details>' +
'<details><summary>Что такое ATH?</summary><p>ATH (All-Time High) — исторический максимум цены монеты за всё время наблюдений. На странице каждой монеты показаны значение ATH и отклонение текущей цены от него.</p></details>' +
'<details><summary>Где читать новости криптовалют?</summary><p>В разделе «Новости» CoinRadar — свежие материалы криптоиндустрии из источника ForkLog.</p></details>' +
'</section>';

const METRIKA_BLOCK =
    '<!-- Yandex.Metrika counter -->\n' +
    '<script type="text/javascript">\n' +
    '    (function(m,e,t,r,i,k,a){\n' +
    '        m[i]=m[i]||function(){(m[i].a=m[i].a||[]).push(arguments)};\n' +
    '        m[i].l=1*new Date();\n' +
    '        for (var j = 0; j < document.scripts.length; j++) {if (document.scripts[j].src === r) { return; }}\n' +
    '        k=e.createElement(t),a=e.getElementsByTagName(t)[0],k.async=1,k.src=r,a.parentNode.insertBefore(k,a)\n' +
    '    })(window, document,\'script\',\'https://mc.yandex.ru/metrika/tag.js?id=116898091\', \'ym\');\n' +
    '    ym(116898091, \'init\', {ssr:true, webvisor:true, clickmap:true, ecommerce:"dataLayer", referrer: document.referrer, url: location.href, accurateTrackBounce:true, trackLinks:true});\n' +
    '</script>\n' +
    '<noscript><div><img src="https://mc.yandex.ru/watch/116898091" style="position:absolute; left:-9999px;" alt="" /></div></noscript>\n' +
    '<!-- /Yandex.Metrika counter -->\n';

function shell(opts) {
  return '<!DOCTYPE html>\n<html lang="ru">\n<head>\n' +
    '<meta charset="UTF-8">\n<meta name="viewport" content="width=device-width, initial-scale=1.0">\n' +
    '<title>' + esc(opts.title) + '</title>\n' +
    '<meta name="description" content="' + esc(opts.desc) + '">\n' +
    '<meta name="robots" content="index, follow">\n' +
    '<link rel="canonical" href="' + esc(opts.canonical) + '">\n' +
    '<meta property="og:type" content="website">\n<meta property="og:site_name" content="CoinRadar">\n' +
    '<meta property="og:title" content="' + esc(opts.title) + '">\n' +
    '<meta property="og:description" content="' + esc(opts.desc) + '">\n' +
    '<meta property="og:url" content="' + esc(opts.canonical) + '">\n<meta property="og:locale" content="ru_RU">\n' +
    '<link rel="manifest" href="/manifest.json">\n<link rel="apple-touch-icon" href="/apple-touch-icon.png">\n' +
    '<meta name="apple-mobile-web-app-capable" content="yes">\n<meta name="mobile-web-app-capable" content="yes">\n' +
    '<meta name="apple-mobile-web-app-status-bar-style" content="default">\n' +
    '<meta name="apple-mobile-web-app-title" content="CoinRadar">\n<meta name="theme-color" content="#ffffff">\n' +
    '<link rel="icon" href="data:image/svg+xml,%3Csvg xmlns=\'http://www.w3.org/2000/svg\' viewBox=\'0 0 64 64\'%3E%3Ccircle cx=\'32\' cy=\'32\' r=\'30\' fill=\'%23ffffff\'/%3E%3Ccircle cx=\'32\' cy=\'32\' r=\'20\' fill=\'none\' stroke=\'%233b82f6\' stroke-width=\'2\'/%3E%3Cline x1=\'32\' y1=\'32\' x2=\'32\' y2=\'6\' stroke=\'%2310b981\' stroke-width=\'3\'/%3E%3Ccircle cx=\'32\' cy=\'32\' r=\'3\' fill=\'%2310b981\'/%3E%3C/svg%3E">\n' +
    '<link rel="stylesheet" href="/style.css?v=23">\n</head>\n<body>\n' +
    METRIKA_BLOCK +
    '<header>\n<div class="header-inner">\n<div class="header-left"></div>\n' +
    '<a href="/" class="brand">\n<svg viewBox="0 0 64 64" class="radar-logo" aria-hidden="true"><circle cx="32" cy="32" r="28" fill="none" stroke="currentColor" stroke-width="1" opacity="0.3"/><circle cx="32" cy="32" r="18" fill="none" stroke="currentColor" stroke-width="1" opacity="0.5"/><circle cx="32" cy="32" r="8" fill="none" stroke="currentColor" stroke-width="1" opacity="0.7"/><line class="radar-sweep" x1="32" y1="32" x2="32" y2="6" stroke="currentColor" stroke-width="1.5"/><circle cx="32" cy="32" r="2.5" fill="currentColor"/><circle class="radar-dot" cx="44" cy="22" r="2" fill="var(--positive)"/><circle class="radar-dot" cx="22" cy="40" r="2" fill="var(--accent)"/></svg>\n<h1>CoinRadar <span class="beta-badge">BETA</span></h1>\n</a>\n' +
    '<div class="header-right">\n<div class="header-controls">\n' +
    '<a href="/usd-rub" class="fx-card"><span class="fx-pair">USD/RUB</span><span class="fx-value" id="fxUsdRub">—</span></a>\n' +
    '<a href="/eur-rub" class="fx-card"><span class="fx-pair">EUR/RUB</span><span class="fx-value" id="fxEurRub">—</span></a>\n' +
    '<select id="currencySelect" aria-label="Валюта отображения"><option value="usd">USD $</option><option value="eur">EUR €</option><option value="rub">RUB ₽</option></select>\n' +
    '<button id="themeToggle" class="theme-btn" aria-label="Переключить тему">🌙</button>\n' +
    '</div>\n</div>\n</div>\n' +
    '<nav class="main-nav" aria-label="Основная навигация">\n<button class="nav-btn active" data-view="market">Рынок</button>\n<button class="nav-btn" data-view="news">Новости</button>\n</nav>\n' +
    '<p class="subtitle">Мониторинг криптовалют в реальном времени</p>\n</header>\n' +
    '<main class="container">\n<section id="view-market" class="view active">\n' +
    '<div class="leaders-section">\n<div class="leaders-block"><h3>' + BADGE_UP + 'Лидеры роста</h3><div id="topGainers" class="leaders-list"></div></div>\n<div class="leaders-block"><h3>' + BADGE_DOWN + 'Лидеры падения</h3><div id="topLosers" class="leaders-list"></div></div>\n</div>\n' +
    '<div class="search-box">\n<div class="search-input-wrap"><input type="text" id="searchInput" placeholder="🔍 Найти монету (например, Bitcoin или BTC)..."><button id="clearSearch" class="clear-search-btn" aria-label="Очистить" style="display:none;">✕</button></div>\n<button id="watchlistToggle" class="watchlist-btn">⭐ Избранное</button>\n</div>\n' +
    '<div id="mainView" class="table-container">\n<table id="cryptoTable">\n<thead><tr>\n' +
    '<th data-col="name"><span class="th-inner">Монета <span class="sort-arrow">⇅</span></span></th>\n' +
    '<th data-col="price"><span class="th-inner">Цена <span class="sort-arrow">⇅</span></span></th>\n' +
    '<th data-col="change24"><span class="th-inner">24ч % <span class="sort-arrow">⇅</span></span></th>\n' +
    '<th data-col="change7"><span class="th-inner">7д % <span class="sort-arrow">⇅</span></span></th>\n' +
    '<th><span class="th-inner">График 7д</span></th>\n' +
    '<th data-col="marketCap"><span class="th-inner">Капитализация <span class="sort-arrow">⇅</span></span></th>\n' +
    '<th><span class="th-inner">⭐</span></th>\n' +
    '</tr></thead>\n<tbody id="cryptoList"><tr><td colspan="7" class="loading">Загрузка данных...</td></tr></tbody>\n</table>\n</div>\n' +
    '<div id="coinView" class="coin-details" style="display:none;">\n<button id="backButton" class="back-btn">← Назад к списку</button>\n<div id="coinContent">' + opts.coinStatic + '</div>\n</div>\n' +
    '<div id="fxView" class="coin-details" style="display:none;">\n<button id="backToMarket" class="back-btn">← Назад к рынку</button>\n<div id="fxContent">' + opts.fxStatic + '</div>\n</div>\n' +
    '</section>\n' +
    '<section id="view-news" class="view">\n<div class="section-header"><h2>Новости криптоиндустрии</h2><p class="section-desc">ForkLog</p></div>\n<div id="newsList" class="news-grid">' + opts.newsStatic + '</div>\n</section>\n' +
    '<section id="view-article" class="view">\n<button id="backToNews" class="back-btn">← Назад к новостям</button>\n<article id="articleContent" class="post-article"></article>\n</section>\n' +
    '</main>\n' + SEO_BLOCK + '\n' +
    '<footer><div class="container"><p>© 2026 CoinRadar. Данные: CoinGecko API, ЦБ РФ. Новости: ForkLog.</p></div></footer>\n' +
    '<div id="tooltip" class="global-tooltip" style="display:none;"></div>\n<div id="toast" class="toast">✓ Скопировано</div>\n' +
    '<script src="/script.js?v=26"></script>\n</body>\n</html>\n';
}

const LOADING_NEWS = '<div class="loading">Загрузка новостей...</div>';
const EMPTY = '';

function run() {
  const data = JSON.parse(fs.readFileSync('data.json', 'utf8'));
  let count = 0;
  const seenSlug = {};

  data.coins.forEach(function (c) {
    const slug = slugOf(c.symbol);
    if (!slug || seenSlug[slug]) return;
    seenSlug[slug] = 1;
    const sym = String(c.symbol).toUpperCase();
    const price = fmtPrice(c.current_price);
    const ch24 = fmtChange(c.price_change_percentage_24h);
    const ch7 = fmtChange(c.price_change_percentage_7d_in_currency);
    const cap = fmtCap(c.market_cap);
    const ath = c.ath != null ? fmtPrice(c.ath) : null;
    const athPct = (c.ath && c.ath > 0 && c.current_price != null) ? (c.current_price / c.ath) * 100 : null;
    const title = c.name + ' (' + sym + ') — цена, график и ATH | CoinRadar';
    const desc = 'Цена ' + c.name + ' (' + sym + ') сегодня: ' + price + '. Изменение за 24 часа: ' + ch24 + ', за 7 дней: ' + ch7 + (ath ? '. ATH: ' + ath : '') + '. Капитализация: ' + cap + '. График и актуальные данные на CoinRadar.';

    const metrics = '<div class="metrics">' +
      metric('m-price', IC.price, 'Цена', price, '', '', null) +
      metric(c.price_change_percentage_24h >= 0 ? 'm-up' : 'm-down', IC.clock, '24 часа', ch24, c.price_change_percentage_24h >= 0 ? 'up' : 'down', '', null) +
      metric(c.price_change_percentage_7d_in_currency >= 0 ? 'm-up' : 'm-down', IC.calendar, '7 дней', ch7, c.price_change_percentage_7d_in_currency >= 0 ? 'up' : 'down', '', null) +
      metric('m-ath', IC.peak, 'ATH · максимум', ath || '—', '', athPct != null ? athPct.toFixed(1) + '% от максимума · ' + fmtDate(c.ath_date) : '', athPct) +
      '</div>';

    const staticHtml = '<div class="coin-static">\n<h1>' + esc(c.name) + ' (' + esc(sym) + ')</h1>\n' +
      '<p>Цена ' + esc(c.name) + ' сегодня: <strong>' + esc(price) + '</strong>. Изменение за 24 часа: <strong>' + esc(ch24) + '</strong>, за 7 дней: <strong>' + esc(ch7) + '</strong>. Рыночная капитализация: <strong>' + esc(cap) + '</strong>, место в рейтинге: <strong>#' + esc(c.market_cap_rank || '—') + '</strong>.</p>\n' +
      (ath ? '<p>Исторический максимум (ATH): <strong>' + esc(ath) + '</strong>' + (c.ath_change_percentage != null ? ' (' + esc(fmtChange(c.ath_change_percentage)) + ' от текущей цены)' : '') + '.</p>\n' : '') +
      metrics +
      '<p>Страница обновляется автоматически. Интерактивный график, описание и курс в выбранной валюте доступны в полной версии страницы.</p>\n</div>\n';

    fs.mkdirSync(slug, { recursive: true });
    fs.writeFileSync(path.join(slug, 'index.html'), shell({
      title: title, desc: desc, canonical: 'https://coinradar.ru/' + slug + '/',
      coinStatic: staticHtml, fxStatic: EMPTY, newsStatic: LOADING_NEWS
    }));
    count++;
  });

  const fxPages = [
    { slug: 'usd-rub', pair: 'USD/RUB', name: 'Доллар США к российскому рублю', rate: data.fx.usd_rub.toFixed(2), desc: 'Курс доллара США к рублю показывает, сколько рублей стоит один доллар. Ключевая валютная пара для российского рынка.' },
    { slug: 'eur-rub', pair: 'EUR/RUB', name: 'Евро к российскому рублю', rate: data.fx.eur_rub.toFixed(2), desc: 'Курс евро к рублю отражает стоимость единой европейской валюты в рублях. Важен для расчётов с европейскими партнёрами.' }
  ];
  fxPages.forEach(function (p) {
    const metrics = '<div class="metrics">' + metric('m-price', IC.rub, 'Текущий курс', p.rate + ' ₽', '', 'за 1 ' + (p.slug === 'usd-rub' ? 'доллар' : 'евро'), null) + '</div>';
    const staticHtml = '<div class="coin-static">\n<h1>' + esc(p.pair) + ' — ' + esc(p.name) + '</h1>\n' +
      '<p>Текущий курс: <strong>' + esc(p.rate) + ' ₽</strong>. ' + esc(p.desc) + '</p>\n' + metrics +
      '<p>На странице доступен график курса за 7, 30 и 90 дней с точными значениями по датам. Исторические значения — официальный курс Банка России.</p>\n</div>\n';
    fs.mkdirSync(p.slug, { recursive: true });
    fs.writeFileSync(path.join(p.slug, 'index.html'), shell({
      title: p.pair + ' — курс на сегодня: ' + p.rate + ' ₽ | CoinRadar',
      desc: 'Текущий курс ' + p.pair + ': ' + p.rate + ' ₽. График курса за 7, 30 и 90 дней, история и динамика изменения на CoinRadar.',
      canonical: 'https://coinradar.ru/' + p.slug + '/',
      coinStatic: EMPTY, fxStatic: staticHtml, newsStatic: LOADING_NEWS
    }));
    count++;
  });

  fs.mkdirSync('news', { recursive: true });
  fs.writeFileSync(path.join('news', 'index.html'), shell({
    title: 'Новости криптовалют — ForkLog | CoinRadar',
    desc: 'Свежие новости криптовалют и блокчейн-индустрии: регулирование, DeFi, NFT, майнинг и рыночная аналитика. Источник: ForkLog.',
    canonical: 'https://coinradar.ru/news/',
    coinStatic: EMPTY, fxStatic: EMPTY,
    newsStatic: '<div class="news-card"><span class="news-source">ForkLog</span><div class="news-title">Новости криптовалют онлайн</div><div class="news-excerpt">Свежие материалы криптоиндустрии: регулирование, DeFi, NFT, майнинг и рыночная аналитика. Список обновляется в реальном времени.</div></div>'
  }));
  count++;

  // 404.html — с Метрикой и плашкой "не найдено"
  {
    const html = shell({
      title: 'Страница не найдена — CoinRadar',
      desc: 'Запрошенная страница не существует. Вернитесь на главную CoinRadar: актуальные курсы криптовалют, графики и новости рынка.',
      canonical: 'https://coinradar.ru/',
      banner: '<div class="coin-static" style="margin-bottom:16px;"><h1>404 — страница не найдена</h1><p>Такого адреса нет. Вернитесь на <a href="/" style="color:var(--accent);text-decoration:none;font-weight:600;">главную</a> — там таблица курсов, графики и новости, или найдите монету поиском ниже.</p></div>',
      coinStatic: EMPTY,
      fxStatic: EMPTY,
      newsStatic: LOADING_NEWS
    }).replace('<meta name="robots" content="index, follow">', '<meta name="robots" content="noindex, follow">');
    fs.writeFileSync('404.html', html);
    count++;
  }

  console.log('SEO pages generated:', count);
}

run();
