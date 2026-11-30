const CACHE_NAME = 'leogoldx-shell-v63';
const SHELL_ASSETS = ['/', '/style.css', '/app.js', '/deriv-market.js', '/forex-strategies.js', '/forex-risk.js', '/forex-backtest.js', '/forex-contracts.js', '/forex-contract-backtest.js', '/forex-research.js', '/forex-proposal.js', '/forex-reconcile.js', '/forex-session.js', '/scanner-recommendation.js','/scanner-ranking.js','/historical-ranking.js','/global-research-evidence.js','/deriv-execution-protocol.js','/scanner-diagnostics.js','/build-info.js','/session-recommendation-rotation.js','/session-risk-metrics.js', '/session-ticket.js','/synthetic-session-ticket.js','/user-ticket.js','/trader-session-guard.js', '/trader-state-machine.js', '/journal-store.js', '/synthetic-strategies.js', '/synthetic-research.js', '/synthetic-contract-research.js', '/synthetic-proposal.js', '/synthetic-contracts.js', '/synthetic-contract-selection.js', '/market-quantitative-report.js', '/forex-quant-regime.js', '/quantitative-validation.js',  '/journal-analytics.js',  '/connect', '/connect.js', '/manifest.json', '/icons/icon-192.png', '/icons/icon-512.png'];

self.addEventListener('install', event => {
  event.waitUntil(caches.open(CACHE_NAME).then(cache => cache.addAll(SHELL_ASSETS)).catch(() => {}));
  self.skipWaiting();
});
self.addEventListener('activate', event => {
  event.waitUntil(caches.keys().then(keys => Promise.all(keys.filter(key => key !== CACHE_NAME).map(key => caches.delete(key)))));
  self.clients.claim();
});
// Ne jamais mettre en cache les routes API, les données de compte ou les réponses OAuth.
self.addEventListener('fetch', event => {
  const url = new URL(event.request.url);
  if (event.request.method !== 'GET' || url.origin !== self.location.origin || url.pathname.startsWith('/api/') || url.pathname === '/callback' || url.pathname === '/health') return;
  event.respondWith(fetch(event.request).then(response => {
    if (response.ok && (url.pathname === '/' || /\.(css|js|png|svg|json)$/.test(url.pathname) || url.pathname === '/connect')) {
      const copy = response.clone(); caches.open(CACHE_NAME).then(cache => cache.put(event.request, copy));
    }
    return response;
  }).catch(() => caches.match(event.request)));
});
