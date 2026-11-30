import http from 'node:http';
import { readFile, stat } from 'node:fs/promises';
import { createHash, randomBytes } from 'node:crypto';
import { extname, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { appendJournalEntry, readJournalEntries, sanitizeJournalPayload } from './public/journal-store.js';
import { appendGlobalSnapshot, readGlobalHistory, aggregateGlobalHistory, aggregateSettledDemoTrades } from './lib/global-scanner-store.js';
import { appendMarketHistory, readMarketHistory } from './lib/global-market-history-store.js';
import { appendResearchCache, readResearchCache } from './lib/research-cache-store.js';
import { GlobalResearchWorker } from './lib/global-research-worker.mjs';

const ROOT = fileURLToPath(new URL('.', import.meta.url));
const PUBLIC_ROOT = resolve(ROOT, 'public');
const DATA_ROOT = resolve(ROOT, 'data');
const JOURNAL_FILE = resolve(DATA_ROOT, 'journal.jsonl');
const GLOBAL_SCANNER_FILE = resolve(DATA_ROOT, 'global-scanner.jsonl');
const GLOBAL_MARKET_HISTORY_FILE = resolve(DATA_ROOT, 'global-market-history.jsonl');
const GLOBAL_RESEARCH_CACHE_FILE = resolve(DATA_ROOT, 'global-research-cache.jsonl');
const GLOBAL_RESEARCH_WORKER_STATE = resolve(DATA_ROOT, 'global-research-worker-state.json');
const globalResearchWorker = new GlobalResearchWorker({ stateFile: GLOBAL_RESEARCH_WORKER_STATE });
let engineLease = null;
const ENGINE_LEASE_MS = 60_000;
const activeEngineLease = () => engineLease && engineLease.expiresAt > Date.now() ? engineLease : (engineLease = null, null);
const API = 'https://api.derivws.com';

// Tiny .env loader: environment variables supplied by the shell take precedence.
try {
  const envText = await readFile(resolve(ROOT, '.env'), 'utf8');
  for (const line of envText.split(/\r?\n/)) {
    const match = line.match(/^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*?)\s*$/);
    if (match && process.env[match[1]] === undefined) process.env[match[1]] = match[2].replace(/^(['"])(.*)\1$/, '$2');
  }
} catch {}

const PORT = Number(process.env.PORT || 4173);
// App ID déjà présent dans le projet initial de l'utilisateur. Il s'agit d'un identifiant public, pas d'un jeton d'accès.
const APP_ID = process.env.DERIV_APP_ID || '33W6987KKrU9N8A8fXVGv';
const REDIRECT_URI = process.env.DERIV_REDIRECT_URI || `http://localhost:${PORT}/callback`;
let accessToken = null;
let tokenExpiresAt = 0;
let oauthAttempt = null;
let selectedAccountId = null;
let selectedAccount = null;
let journalHistoryCache = null;

const send = (res, status, data, headers = {}) => {
  res.writeHead(status, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', 'x-content-type-options': 'nosniff', ...headers });
  res.end(JSON.stringify(data));
};
const readBody = async (req, maxBytes = 16_384) => {
  let body = '';
  for await (const chunk of req) {
    body += chunk;
    if (body.length > maxBytes) throw new Error('REQUEST_TOO_LARGE');
  }
  if (!body) return {};
  if (!String(req.headers['content-type'] || '').toLowerCase().startsWith('application/json')) throw new Error('INVALID_CONTENT_TYPE');
  try { return JSON.parse(body); } catch { throw new Error('INVALID_JSON'); }
};
const sha = value => createHash('sha256').update(value).digest('base64url');
const escapeHtml = value => String(value ?? '').replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[ch]);
const isAuthenticated = () => !!accessToken && Date.now() < tokenExpiresAt;
function isAllowedLocalMutation(req) {
  const fetchSite = String(req.headers['sec-fetch-site'] || '').toLowerCase();
  if (fetchSite === 'cross-site') return false;
  const origin = req.headers.origin;
  if (!origin) return true; // CLI local / Termux diagnostics; browser requests carry Origin.
  try {
    const parsed = new URL(origin);
    return parsed.protocol === 'http:'
      && ['localhost', '127.0.0.1'].includes(parsed.hostname)
      && Number(parsed.port || 80) === PORT;
  } catch { return false; }
}

async function readCompleteJournal(accountKey) {
  let info;
  try { info = await stat(JOURNAL_FILE); } catch (error) { if (error.code === 'ENOENT') return []; throw error; }
  if (journalHistoryCache?.accountKey === accountKey && journalHistoryCache.size === info.size && journalHistoryCache.mtimeMs === info.mtimeMs) return journalHistoryCache.rows;
  const rows = await readJournalEntries(JOURNAL_FILE, accountKey, Infinity);
  journalHistoryCache = { accountKey, size: info.size, mtimeMs: info.mtimeMs, rows };
  return rows;
}

async function deriv(path, options = {}) {
  if (!isAuthenticated()) throw new Error('SESSION_EXPIRED');
  const response = await fetch(`${API}${path}`, {
    ...options,
    signal: options.signal || AbortSignal.timeout(15000),
    headers: { accept: 'application/json', authorization: `Bearer ${accessToken}`, ...(options.headers || {}) }
  });
  const raw = await response.text();
  let data;
  try { data = raw ? JSON.parse(raw) : {}; } catch { data = { message: raw.slice(0, 300) }; }
  if (!response.ok) {
    const detail = data?.error?.message || data?.message || data?.errors?.map?.(item => item?.message).filter(Boolean).join(' ; ') || data?.error_description || 'Erreur API Deriv';
    throw new Error(`DERIV_HTTP_${response.status}: ${detail}`);
  }
  return data;
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, `http://${req.headers.host || 'localhost'}`);
  try {
    if (req.method === 'POST' && !isAllowedLocalMutation(req)) return send(res, 403, { error: 'Origine de requête refusée.' });
    if (req.method === 'GET' && url.pathname === '/api/journal') {
      if (!selectedAccountId) return send(res, 401, { error: 'Aucun compte Deriv sélectionné pour ce journal.' });
      const rows = await readJournalEntries(JOURNAL_FILE, sha(String(selectedAccountId)), Number(url.searchParams.get('limit') || 5000));
      return send(res, 200, { ok: true, entries: rows });
    }

    if (req.method === 'POST' && url.pathname === '/api/journal') {
      if (!selectedAccountId) return send(res, 401, { error: 'Aucun compte Deriv sélectionné pour ce journal.' });
      const body = await readBody(req);
      try {
        const row = await appendJournalEntry(JOURNAL_FILE, { ...body, payload: sanitizeJournalPayload(body.payload), accountKey: sha(String(selectedAccountId)) });
        return send(res, 201, { ok: true, eventId: row.eventId, at: row.at });
      } catch (error) {
        const status = error.message === 'PAYLOAD_TOO_LARGE' ? 413 : 400;
        return send(res, status, { error: error.message || 'Événement de journal invalide.' });
      }
    }

    if (req.method === 'POST' && url.pathname === '/api/global-scanner/snapshot') {
      if (!selectedAccountId) return send(res, 401, { error: 'Sélectionne un compte avant de conserver les recherches Global.' });
      const body = await readBody(req, 1_100_000);
      try {
        const result = await appendGlobalSnapshot(GLOBAL_SCANNER_FILE, body, sha(String(selectedAccountId)));
        return send(res, result.duplicate ? 200 : 201, { ok: true, ...result });
      } catch (error) {
        const status = error.message === 'SNAPSHOT_TOO_LARGE' ? 413 : 400;
        return send(res, status, { error: error.message || 'Snapshot Global invalide.' });
      }
    }

    if (req.method === 'GET' && url.pathname === '/api/global-scanner/research-cache') {
      if (!selectedAccountId) return send(res, 401, { error: 'Sélectionne un compte pour consulter le cache de recherche.' });
      try {
        const result = await readResearchCache(GLOBAL_RESEARCH_CACHE_FILE, sha(String(selectedAccountId)), {
          engine: url.searchParams.get('engine'), symbol: url.searchParams.get('symbol'), fingerprint: url.searchParams.get('fingerprint') || undefined,
          limit: url.searchParams.get('limit') || 2000, includeResults: url.searchParams.get('summary') !== '1'
        });
        return send(res, 200, { ok: true, ...result });
      } catch (error) { return send(res, 400, { error: error.message || 'Lecture du cache de recherche impossible.' }); }
    }

    if (req.method === 'POST' && url.pathname === '/api/global-scanner/research-cache') {
      if (!selectedAccountId) return send(res, 401, { error: 'Sélectionne un compte pour conserver le cache de recherche.' });
      const body = await readBody(req, 500_000);
      try {
        const result = await appendResearchCache(GLOBAL_RESEARCH_CACHE_FILE, body, sha(String(selectedAccountId)));
        return send(res, result.duplicate ? 200 : 201, { ok: true, ...result });
      } catch (error) { return send(res, 400, { error: error.message || 'Écriture du cache de recherche impossible.' }); }
    }

    if (req.method === 'POST' && url.pathname === '/api/global-scanner/market-history') {
      if (!selectedAccountId) return send(res, 401, { error: 'Sélectionne un compte Deriv pour archiver les données de marché.' });
      const body = await readBody(req, 2_500_000);
      try {
        const result = await appendMarketHistory(GLOBAL_MARKET_HISTORY_FILE, body, sha(String(selectedAccountId)));
        return send(res, 201, { ok: true, ...result });
      } catch (error) {
        const status = error.message === 'MARKET_ROWS_INVALID' ? 413 : 400;
        return send(res, status, { error: error.message || 'Données historiques de marché invalides.' });
      }
    }

    if (req.method === 'GET' && url.pathname === '/api/global-scanner/market-history') {
      if (!selectedAccountId) return send(res, 401, { error: 'Sélectionne un compte Deriv pour lire les données historiques.' });
      try {
        const symbol = url.searchParams.get('symbol');
        const granularity = url.searchParams.get('granularity');
        const history = await readMarketHistory(GLOBAL_MARKET_HISTORY_FILE, sha(String(selectedAccountId)), {
          symbol, granularity, limit: url.searchParams.get('limit') || 20000
        });
        return send(res, 200, { ok: true, symbol, granularity: String(granularity), ...history });
      } catch (error) { return send(res, 400, { error: error.message || 'Lecture historique impossible.' }); }
    }

    if (req.method === 'GET' && url.pathname === '/api/global-scanner/history') {
      if (!selectedAccountId) return send(res, 401, { error: 'Sélectionne un compte pour consulter son historique Global.' });
      try {
        const period = url.searchParams.get('period') || 'daily';
        const key = url.searchParams.get('key');
        const accountKey = sha(String(selectedAccountId));
        const allRows = await readGlobalHistory(GLOBAL_SCANNER_FILE, accountKey, { period, key, limit: Infinity });
        const requestedLimit = Number(url.searchParams.get('limit') || 100);
        const limit = Number.isFinite(requestedLimit) ? Math.max(1, Math.min(500, Math.floor(requestedLimit))) : 100;
        const snapshots = allRows.slice(-limit);
        const journalRows = await readCompleteJournal(accountKey);
        const demoTrades = aggregateSettledDemoTrades(journalRows, { period, key });
        return send(res, 200, { ok: true, period, key, scans: allRows.length, configurations: aggregateGlobalHistory(allRows), demoTrades,
          snapshots: snapshots.map(row => ({ scanId: row.scanId, issuedAt: row.issuedAt, completedAt: row.completedAt, durationMs: row.durationMs, status: row.status, configurationCount: row.configurations.length, rejectedCount: row.rejected.length })) });
      } catch (error) { return send(res, 400, { error: error.message || 'Paramètres historiques invalides.' }); }
    }

    if (req.method === 'POST' && url.pathname === '/api/engine-coordination/acquire') {
      const body = await readBody(req);
      if (!['manual','bot'].includes(body.owner)) return send(res, 400, { error: 'Propriétaire du moteur invalide.' });
      if (activeEngineLease()) return send(res, 409, { error: `Moteur déjà réservé par ${engineLease.owner}.` });
      if (globalResearchWorker.running || globalResearchWorker.busy) return send(res, 409, { error: 'Le Global Scanner détient encore le moteur.' });
      engineLease = { owner: body.owner, token: randomBytes(24).toString('hex'), acquiredAt: Date.now(), expiresAt: Date.now() + ENGINE_LEASE_MS };
      return send(res, 200, { ok: true, token: engineLease.token, owner: engineLease.owner, expiresAt: engineLease.expiresAt });
    }
    if (req.method === 'POST' && url.pathname === '/api/engine-coordination/heartbeat') {
      const body = await readBody(req), lease = activeEngineLease();
      if (!lease || body.token !== lease.token) return send(res, 409, { error: 'Réservation du moteur expirée ou invalide.' });
      lease.expiresAt = Date.now() + ENGINE_LEASE_MS;
      return send(res, 200, { ok: true, owner: lease.owner, expiresAt: lease.expiresAt });
    }
    if (req.method === 'POST' && url.pathname === '/api/engine-coordination/release') {
      const body = await readBody(req), lease = activeEngineLease();
      if (!lease) return send(res, 200, { ok: true, released: false });
      if (body.token !== lease.token) return send(res, 409, { error: 'Seul le détenteur de la réservation peut libérer le moteur.' });
      engineLease = null;
      return send(res, 200, { ok: true, released: true });
    }

    if (req.method === 'GET' && url.pathname === '/api/global-research-worker/status') {
      return send(res, 200, { ok: true, worker: globalResearchWorker.status() });
    }

    if (req.method === 'POST' && url.pathname === '/api/global-research-worker/start') {
      if (activeEngineLease()) return send(res, 409, { error: `Démarrage Global refusé : le moteur est réservé par ${engineLease.owner}.` });
      const result = await globalResearchWorker.start();
      return send(res, 200, { ok: true, worker: result });
    }

    if (req.method === 'POST' && url.pathname === '/api/global-research-worker/heartbeat') {
      const result = await globalResearchWorker.heartbeat();
      return send(res, 200, { ok: true, worker: result });
    }

    if (req.method === 'POST' && url.pathname === '/api/global-research-worker/stop') {
      const result = await globalResearchWorker.stop();
      return send(res, 200, { ok: true, worker: result });
    }

    if (req.method === 'GET' && url.pathname === '/api/status') {
      return send(res, 200, {
        authenticated: isAuthenticated(),
        appId: APP_ID,
        expiresAt: tokenExpiresAt || null,
        selectedAccountId,
        selectedAccount,
        tradingEnabled: false,
        phase: '1.9.30-quantitative-validation-strengthening'
      });
    }

    if (req.method === 'GET' && url.pathname === '/api/auth/diagnostics') {
      return send(res, 200, { server: 'ok', appId: APP_ID, appIdConfigured: Boolean(APP_ID), redirectUri: REDIRECT_URI, callbackPath: '/callback', oauthEndpoint: 'https://auth.deriv.com/oauth2/auth', tokenEndpoint: 'https://auth.deriv.com/oauth2/token', scopes: ['trade', 'account_manage'], authenticated: isAuthenticated() });
    }

    if (req.method === 'POST' && url.pathname === '/api/auth/start') {
      if (!APP_ID) return send(res, 503, { error: 'App ID Deriv indisponible dans la configuration.' });
      const verifier = randomBytes(48).toString('base64url');
      const state = randomBytes(24).toString('hex');
      oauthAttempt = { verifier, state, createdAt: Date.now() };
      const auth = new URL('https://auth.deriv.com/oauth2/auth');
      auth.searchParams.set('response_type', 'code');
      auth.searchParams.set('client_id', APP_ID);
      auth.searchParams.set('redirect_uri', REDIRECT_URI);
      auth.searchParams.set('scope', 'trade account_manage');
      auth.searchParams.set('state', state);
      auth.searchParams.set('code_challenge', sha(verifier));
      auth.searchParams.set('code_challenge_method', 'S256');
      console.log(`[OAuth] Demande préparée · client=${APP_ID} · redirect=${REDIRECT_URI} · scopes=trade,account_manage`);
      return send(res, 200, { url: auth.toString(), clientId: APP_ID, redirectUri: REDIRECT_URI, scopes: ['trade', 'account_manage'] });
    }

    if (req.method === 'GET' && url.pathname === '/callback') {
      console.log(`[OAuth] Callback reçu · code=${url.searchParams.has('code')} · state=${url.searchParams.has('state')} · error=${url.searchParams.get('error') || 'aucune'}`);
      const code = url.searchParams.get('code');
      const state = url.searchParams.get('state');
      const error = url.searchParams.get('error');
      if (error) {
        oauthAttempt = null;
        return html(res, 400, pageMessage('Connexion refusée', url.searchParams.get('error_description') || error));
      }
      if (!oauthAttempt || Date.now() - oauthAttempt.createdAt > 10 * 60 * 1000 || state !== oauthAttempt.state || !code) {
        oauthAttempt = null;
        return html(res, 400, pageMessage('Connexion non validée', 'État OAuth invalide ou expiré. Retourne dans leoGoldx et recommence.'));
      }
      const attempt = oauthAttempt;
      oauthAttempt = null;
      const tokenBody = new URLSearchParams({ grant_type: 'authorization_code', client_id: APP_ID, code, redirect_uri: REDIRECT_URI, code_verifier: attempt.verifier });
      const tokenRes = await fetch('https://auth.deriv.com/oauth2/token', {
        method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded', accept: 'application/json' }, body: tokenBody,
        signal: AbortSignal.timeout(20000)
      });
      const tokenRaw = await tokenRes.text();
      let tokenData = {};
      try { tokenData = tokenRaw ? JSON.parse(tokenRaw) : {}; } catch { tokenData = { error_description: tokenRaw.slice(0, 240) }; }
      if (!tokenRes.ok || !tokenData.access_token) {
        const reason = tokenData?.error_description || tokenData?.error || `Réponse HTTP ${tokenRes.status}`;
        console.error(`[OAuth] Échange du code refusé · HTTP ${tokenRes.status} · ${String(reason).slice(0, 180)}`);
        return html(res, 400, pageMessage('Échange du code échoué', `${reason}. Vérifie le client OAuth, les permissions et l’URL de retour.`));
      }
      console.log('[OAuth] Échange du code réussi · token reçu (valeur masquée).');
      accessToken = tokenData.access_token;
      tokenExpiresAt = Date.now() + Number(tokenData.expires_in || 3600) * 1000;
      selectedAccountId = null;
      selectedAccount = null;
      return html(res, 200, `<!doctype html><html lang="fr"><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>leoGoldx</title><body style="background:#08090b;color:#eee;font:16px Arial;padding:40px"><h2 style="color:#d4af37">leoGoldx</h2><p>Authentification Deriv réussie. Retour à la sélection du compte…</p><script>location.replace('/connect?connected=1')</script><a style="color:#d4af37" href="/connect?connected=1">Continuer</a></body></html>`);
    }

    if (req.method === 'GET' && url.pathname === '/api/accounts') {
      const data = await deriv('/trading/v1/options/accounts');
      return send(res, 200, data);
    }

    if (req.method === 'POST' && url.pathname === '/api/account/select') {
      const body = await readBody(req);
      if (!body.accountId || typeof body.accountId !== 'string') return send(res, 400, { error: 'Identifiant de compte manquant.' });
      const data = await deriv('/trading/v1/options/accounts');
      const list = Array.isArray(data) ? data : Array.isArray(data?.data) ? data.data : Array.isArray(data?.data?.accounts) ? data.data.accounts : Array.isArray(data?.accounts) ? data.accounts : [];
      const account = list.find(a => String(a.account_id || a.id || a.loginid || a.accountId || '') === body.accountId);
      if (!account) return send(res, 404, { error: 'Compte introuvable dans la liste retournée par Deriv.' });
      selectedAccountId = body.accountId;
      selectedAccount = { ...account, balance: null, verified: false };
      return send(res, 200, { ok: true, selectedAccountId, selectedAccount });
    }

    if (req.method === 'POST' && url.pathname === '/api/account/otp') {
      const body = await readBody(req);
      const accountId = body.accountId || selectedAccountId;
      if (!accountId || accountId !== selectedAccountId) return send(res, 400, { error: 'Sélectionne d’abord ce compte dans leoGoldx.' });
      const data = await deriv(`/trading/v1/options/accounts/${encodeURIComponent(accountId)}/otp`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}', signal: AbortSignal.timeout(15000) });
      const wsUrl = data?.data?.url || data?.url;
      if (!wsUrl || !String(wsUrl).startsWith('wss://')) return send(res, 502, { error: 'Deriv n’a pas retourné une URL WebSocket sécurisée valide.' });
      return send(res, 200, { url: wsUrl, expiresInSeconds: 120 });
    }

    if (req.method === 'POST' && url.pathname === '/api/logout') {
      accessToken = null; tokenExpiresAt = 0; selectedAccountId = null; selectedAccount = null; oauthAttempt = null;
      return send(res, 200, { ok: true });
    }

    if (req.method === 'GET' && url.pathname === '/health') return send(res, 200, { ok: true, app: 'leoGoldx', phase: '1.9.30-quantitative-validation-strengthening' });

    const requested = url.pathname === '/' ? 'index.html' : url.pathname === '/connect' ? 'connect.html' : decodeURIComponent(url.pathname).replace(/^\/+/, '');
    const filePath = resolve(PUBLIC_ROOT, requested);
    if (filePath !== PUBLIC_ROOT && !filePath.startsWith(PUBLIC_ROOT + sep)) return send(res, 403, { error: 'Forbidden' });
    const info = await stat(filePath).catch(() => null);
    if (!info?.isFile()) return send(res, 404, { error: 'Not found' });
    const types = { '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.png': 'image/png', '.svg': 'image/svg+xml', '.json': 'application/json' };
    res.writeHead(200, { 'content-type': types[extname(filePath)] || 'application/octet-stream', 'cache-control': 'no-store', 'x-content-type-options': 'nosniff' });
    res.end(await readFile(filePath));
  } catch (error) {
    const message = error.message || 'Erreur serveur';
    const status = message === 'SESSION_EXPIRED' ? 401 : message === 'REQUEST_TOO_LARGE' ? 413 : ['INVALID_JSON','INVALID_CONTENT_TYPE'].includes(message) ? 400 : 502;
    send(res, status, { error: message, reauth: status === 401 });
  }
});

function html(res, status, content) {
  res.writeHead(status, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store', 'x-content-type-options': 'nosniff' });
  res.end(content);
}
function pageMessage(title, message) {
  return `<!doctype html><html lang="fr"><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>leoGoldx</title><body style="background:#0a0c0e;color:#eee;font:16px Arial;padding:40px"><h2 style="color:#d4af37">leoGoldx</h2><h1>${escapeHtml(title)}</h1><p>${escapeHtml(message)}</p><a style="color:#d4af37" href="/">Retour à l’application</a></body></html>`;
}
server.listen(PORT, '127.0.0.1', async () => {
  console.log(`leoGoldX 1.9.30 — connexion: http://127.0.0.1:${PORT} (callback OAuth: http://localhost:${PORT}/callback)`);
  try { await globalResearchWorker.init(); console.log('[GlobalWorker] En attente de la session PWA ; checkpoints conservés, aucune recherche lancée à l’arrêt de l’application.'); }
  catch (error) { console.error('[GlobalWorker] Initialisation impossible:', error.message); }
});
