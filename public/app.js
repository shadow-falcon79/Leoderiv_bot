import { extractActiveSymbols, normalizeSymbols, extractContracts, normalizeTick, marketMatchesEngine, extractCandles, normalizeCandles, isPriorityForexMarket, normalizeMarketTradingStatus, lastContinuousCandleSegment, mergeHistoricalCandlePages, collectHistoricalCandlePages } from './deriv-market.js';
import { evaluateForexStrategy, FOREX_STRATEGIES } from './forex-strategies.js';
import { normalizeAvailableForexContracts, isForexContractExecutionEligible } from './forex-contracts.js';
import { selectBestForexContractConfiguration, runForexContractBacktest, buildForexRelativeBarrier, calculateForexAtr14 } from './forex-contract-backtest.js';
import { DEFAULT_FOREX_RISK_POLICY, evaluateForexRisk } from './forex-risk.js';
import { isForexResearchCandidate } from './forex-backtest.js';
import { buildForexDataQualityReport, runForexWalkForwardValidation, rankForexStrategyResearch, summarizeContractDecisionJournal } from './forex-research.js';
import { buildForexProposalRequest, extractProposal, evaluateForexProposalEconomics } from './forex-proposal.js';
import { matchUncertainBuyTransaction } from './forex-reconcile.js';
import { forexLiveExecutionPermission } from './forex-session.js';
import { evaluateScannerConfiguration } from './scanner-recommendation.js';
import { rankScannerConfigurations, scannerConfigurationKey } from './scanner-ranking.js';
import { rankGlobalHistoricalConfigurations } from './historical-ranking.js';
import { extractBuyConfirmation, normalizeSettlement } from './deriv-execution-protocol.js';
import { summarizeScanStages, classifySyntheticRow, classifyJournalStage, buildForexEvidence } from './scanner-diagnostics.js';
import { APP_BUILD } from './build-info.js';
import { calculateSessionRiskMetrics } from './session-risk-metrics.js';
import { validateSessionTicket, SESSION_WHITELIST_VERSION } from './session-ticket.js';
import { buildUserTicketOptions, resolveUserTicketCandidate } from './user-ticket.js';
import { evaluateTraderSessionGuard, DEFAULT_MAX_TRADES_PER_SESSION, DEFAULT_MAX_SESSION_DURATION_MINUTES } from './trader-session-guard.js';
import { transitionTraderState } from './trader-state-machine.js';
import { SYNTHETIC_STRATEGIES, evaluateSyntheticTickStrategy } from './synthetic-strategies.js';
import { runSyntheticTickResearch } from './synthetic-research.js';
import { runSyntheticContractResearch, runSyntheticWalkForwardValidation } from './synthetic-contract-research.js';
import { buildSyntheticProposalRequest, extractSyntheticProposal, evaluateSyntheticProposalEconomics } from './synthetic-proposal.js';
import { listSyntheticContracts, syntheticContractDurationOptions, buildSyntheticRelativeBarrier, syntheticWhitelistAllows } from './synthetic-contracts.js';
import { combineSyntheticTouchCandidates } from './synthetic-contract-selection.js';
import { analyzeOhlcMarket, analyzeSyntheticTickMarket } from './market-quantitative-report.js';
import { analyzeForexRegime } from './forex-quant-regime.js';
import { attachGlobalResearchEvidence, isGlobalResearchEvidenceAdmissible } from './global-research-evidence.js';
import { detectRegimeChange, evaluateStrategyInvalidation, assessWalkForwardRobustness } from './quantitative-validation.js';
import { aggregateJournal } from './journal-analytics.js';
import { calculateTradePerformance } from './quantitative-validation.js';
import { validateSyntheticSessionTicket, SYNTHETIC_TICKET_WHITELIST_VERSION } from './synthetic-session-ticket.js';
'use strict';
const $ = id => document.getElementById(id);
const PUBLIC_WS = 'wss://api.derivws.com/trading/v1/options/ws/public';
let publicSocket = null, accountSocket = null, requestId = 100, pending = new Map();
let publicPingTimer = null, accountPingTimer = null, publicReconnectAttempts = 0, accountReconnectTimer = null;
let account = null, accountConnected = false, accountReconnectAttempts = 0, derivAppId = '', selectedEngine = 'forex', selectedMode = 'manual', timeframe = 'M15';
let activeSymbols = [], scanResults = [], scanRejections = [], scanSyntheticResults = [], scanSyntheticRejections = [], scannerUnifiedReport = false, scannerUnifiedComplete = false, weekendResearchResults = [], selectedSymbols = new Set(), traderMarkets = [], traderConfig = null, ticks = [], chartCandles = [], chartMarketOpen = false, botRunning = false, scanBusy = false, scanStopRequested = false, chartSymbol = '', botSubscriptionIds = [];
let currentScanId = null, currentScanIssuedAt = 0, traderState = 'IDLE', lastJournalAnalytics = null, unifiedScanActive = false;
let scannerPrimaryRecommendation = null, scannerReserveRecommendation = null, scannerRankingDiagnostics = null;
const scannerExcludedConfigKeys = new Set();
let journalWriteChain = Promise.resolve();
let globalScannerTimer = null, globalScannerBusy = false, globalScannerBackgroundMode = false;
const GLOBAL_SCANNER_INTERVAL_MS = 6 * 60 * 60 * 1000;
let botRunId = 0, traderWatchPromise = null, lastEvaluatedCandle = new Map(), consumedSignals = new Set(), derivClockOffsetMs = 0;
const historyFetchDiagnostics = new Map();
const lastSyntheticTickEpoch = new Map();
const syntheticTickBuffers = new Map();
const syntheticFeedReady = new Set();
let openContracts = new Map(), openContractSubscriptions = new Map(), activeProposalStreams = new Map(), activeTraderMode = 'manual', executionInProgress = false, stopRequestedByUser = false, activeTraderSession = null, botSessionElapsedTimer = null;
const TRADER_POLL_MS = 15000;
function quoteMaxAgeMs() { const n=Number($('riskQuoteAge')?.value); return Number.isFinite(n)&&n>=1&&n<=30?n*1000:5000; }
function stakeTolerancePct() { const n=Number($('riskPriceTolerance')?.value); return Number.isFinite(n)&&n>=0&&n<=5?n/100:0.01; }
function ticketTtlMs() { const n=Number($('riskTicketTtl')?.value); return Number.isInteger(n)&&n>=1&&n<=180?n*60000:30*60000; }

function toast(message) { $('toast').textContent = message; window.clearTimeout(toast.timer); toast.timer = window.setTimeout(() => $('toast').textContent = '', 4200); }
async function api(path, options = {}) {
  const response = await fetch(path, { ...options, headers: { 'content-type': 'application/json', ...(options.headers || {}) }, cache: 'no-store' });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(data.error || `HTTP ${response.status}`);
  return data;
}
let engineLeaseToken = null, engineLeaseHeartbeatTimer = null;
async function acquireEngineLease(owner='manual') {
  if (engineLeaseToken) return true;
  const result = await api('/api/engine-coordination/acquire', { method:'POST', body:JSON.stringify({ owner }) });
  engineLeaseToken = result.token;
  if (engineLeaseHeartbeatTimer) window.clearInterval(engineLeaseHeartbeatTimer);
  engineLeaseHeartbeatTimer = window.setInterval(() => {
    if (engineLeaseToken) api('/api/engine-coordination/heartbeat', { method:'POST', body:JSON.stringify({ token:engineLeaseToken }) }).catch(error => { addBotLog(`Coordination moteur : heartbeat perdu (${error.message}).`); scanStopRequested=true; if(botRunning) stopTraderForSession('ENGINE_LEASE_LOST'); });
  }, 15000);
  return true;
}
async function releaseEngineLease() {
  if (engineLeaseHeartbeatTimer) window.clearInterval(engineLeaseHeartbeatTimer);
  engineLeaseHeartbeatTimer = null;
  const token = engineLeaseToken; engineLeaseToken = null;
  if (token) await api('/api/engine-coordination/release', { method:'POST', body:JSON.stringify({ token }) }).catch(error => console.warn('[EngineCoordination] Libération:',error.message));
}
async function readArchivedMarketHistory(symbol, granularity, limit) {
  if (!accountConnected || !account) return { rows: [], checkpoint: null };
  return api(`/api/global-scanner/market-history?symbol=${encodeURIComponent(symbol)}&granularity=${encodeURIComponent(granularity)}&limit=${encodeURIComponent(limit)}`);
}
async function archiveMarketHistory(symbol, granularity, rows) {
  if (!accountConnected || !account || !Array.isArray(rows) || !rows.length) return null;
  let insertedRows = 0, receivedRows = 0, syncedAt = null;
  for (let offset = 0; offset < rows.length; offset += 8000) {
    const batch = rows.slice(offset, offset + 8000);
    const result = await api('/api/global-scanner/market-history', { method: 'POST', body: JSON.stringify({ symbol, granularity: String(granularity), rows: batch }) });
    insertedRows += Number(result.insertedRows) || 0; receivedRows += Number(result.receivedRows) || 0; syncedAt = result.syncedAt || syncedAt;
  }
  return { insertedRows, receivedRows, syncedAt };
}
async function researchDataFingerprint(payload) {
  if (!globalThis.crypto?.subtle) throw new Error('SHA-256 indisponible : cache de recherche désactivé pour cette session.');
  const bytes = new TextEncoder().encode(JSON.stringify(payload));
  const digest = await crypto.subtle.digest('SHA-256', bytes);
  return [...new Uint8Array(digest)].map(value => value.toString(16).padStart(2, '0')).join('');
}
async function readResearchCache(engine, symbol, fingerprint = null) {
  if (!accountConnected || !account) return new Map();
  const fingerprintQuery = fingerprint ? `&fingerprint=${encodeURIComponent(fingerprint)}` : '';
  const result = await api(`/api/global-scanner/research-cache?engine=${encodeURIComponent(engine)}&symbol=${encodeURIComponent(symbol)}&limit=5000${fingerprintQuery}`);
  return new Map((result.entries || []).map(row => [`${row.configKey}|${row.fingerprint}`, row.result]));
}
async function persistResearchCache(engine, symbol, configKey, fingerprint, result) {
  if (!accountConnected || !account || !result) return false;
  await api('/api/global-scanner/research-cache', { method: 'POST', body: JSON.stringify({ engine, symbol, configKey, fingerprint, result }) });
  return true;
}

function accountKind(a) {
  const value = [a?.account_type, a?.type, a?.landing_company_name, a?.account_category, a?.loginid, a?.account_id].join(' ').toLowerCase();
  if (a?.is_virtual === true || a?.is_demo === true || value.includes('demo') || value.includes('virtual') || value.includes('vrtc')) return 'DÉMO';
  if (a?.is_virtual === false || a?.is_demo === false || value.includes('real') || /\bcr\d+/i.test(value)) return 'RÉEL';
  return 'COMPTE';
}
function setConnection(state, label) {
  $('accountState').textContent = label;
  $('connectionPill').classList.toggle('online', state === 'online');
  $('connectionPill').classList.toggle('connecting', state === 'connecting');
}
function renderBalance(balance) {
  if (!balance || !Number.isFinite(Number(balance.balance))) return;
  $('balance').textContent = `${Number(balance.balance).toFixed(2)} ${balance.currency || account?.currency || ''}`;
}
function wsRequest(socket, payload, expectedType, timeoutMs = 12000, scanRequest = false) {
  if (!socket || socket.readyState !== WebSocket.OPEN) return Promise.reject(new Error('WebSocket non connecté.'));
  const id = ++requestId;
  return new Promise((resolve, reject) => {
    const timer = window.setTimeout(() => { pending.delete(id); reject(new Error(`Délai dépassé pour ${expectedType}.`)); }, timeoutMs);
    pending.set(id, { resolve, reject, expectedType, timer, socket, scanRequest });
    try { socket.send(JSON.stringify({ ...payload, req_id: id })); }
    catch (error) { clearTimeout(timer); pending.delete(id); reject(error); }
  });
}
function rejectSocketRequests(socket, reason) {
  for (const [id, item] of pending) if (item.socket === socket) { clearTimeout(item.timer); pending.delete(id); item.reject(new Error(reason)); }
}
async function publicRequest(payload, expectedType, timeoutMs = 12000, retries = 1) {
  let lastError;
  for (let attempt = 0; attempt <= retries; attempt++) {
    if (!publicSocket || publicSocket.readyState !== WebSocket.OPEN) await waitForPublicSocket();
    const socket = publicSocket;
    try { return await wsRequest(socket, payload, expectedType, timeoutMs, scanBusy || unifiedScanActive); }
    catch (error) {
      if (scanStopRequested && (scanBusy || unifiedScanActive)) throw new Error('SCAN_STOPPED_BY_USER');
      lastError = error;
      const transportLost = socket !== publicSocket || socket.readyState !== WebSocket.OPEN || /flux public fermé|websocket non connecté/i.test(error.message || '');
      if (!transportLost || attempt === retries) throw error;
      await waitForPublicSocket();
    }
  }
  throw lastError || new Error('Requête publique Deriv impossible.');
}
function handleWsMessage(event, socket) {
  let data;
  try { data = JSON.parse(event.data); } catch { return; }
  if (data.req_id && pending.has(data.req_id)) {
    const item = pending.get(data.req_id);
    if (item.socket !== socket) return;
    if (data.error || data.msg_type === 'error' || (Array.isArray(data.errors) && data.errors.length)) { clearTimeout(item.timer); pending.delete(data.req_id); const detail = data.error?.message || data.errors?.map(x => x?.message).filter(Boolean).join(' ; ') || data.message || 'Erreur Deriv'; const apiError = new Error(detail); apiError.apiError = true; apiError.apiCode = data.error?.code || data.errors?.[0]?.code || null; item.reject(apiError); }
    else if (!item.expectedType || data.msg_type === item.expectedType || (item.expectedType === 'ticks_history' && data.msg_type === 'history') || (!data.msg_type && (data.active_symbols || data.contracts_for || data.data?.active_symbols || data.data?.contracts_for))) {
      clearTimeout(item.timer); pending.delete(data.req_id); item.resolve(data);
    }
  }
  if (data.msg_type === 'proposal' && data.subscription?.id) {
    const stream = activeProposalStreams.get(String(data.subscription.id));
    const updated = extractProposal(data);
    if (stream && updated) stream.latest = updated;
  }
  if (socket === accountSocket && data.msg_type === 'balance' && data.balance) renderBalance(data.balance);
  if (socket === accountSocket && data.msg_type === 'proposal_open_contract') handleOpenContractMessage(data);
  if (socket === publicSocket && data.msg_type === 'tick') {
    const tick = normalizeTick(data);
    if (!tick) return;
    if(botRunning&&selectedEngine==='synthetic'&&traderMarkets.some(m=>m.symbol===tick.symbol)){
      const buffer=syntheticTickBuffers.get(tick.symbol)||[];const previous=buffer.at(-1);
      if(!previous||tick.epoch>previous.epoch)buffer.push({symbol:tick.symbol,quote:tick.quote,epoch:tick.epoch});
      else if(tick.epoch===previous.epoch)previous.quote=tick.quote;
      if(buffer.length>5000)buffer.splice(0,buffer.length-5000);
      syntheticTickBuffers.set(tick.symbol,buffer);
    }
    if (tick.symbol === chartSymbol) {
      ticks.push({ p: tick.quote, t: tick.epoch });
      if (ticks.length > 140) ticks.shift();
      const granularity = ({ D1:86400, H4:14400, H1:3600, M30:1800, M15:900, M5:300, M1:60 })[timeframe] || 900;
      const bucket = Math.floor(tick.epoch / granularity) * granularity;
      const lastCandle = chartCandles.at(-1);
      if (lastCandle && lastCandle.epoch === bucket) {
        lastCandle.high = Math.max(lastCandle.high, tick.quote);
        lastCandle.low = Math.min(lastCandle.low, tick.quote);
        lastCandle.close = tick.quote;
      } else if (!lastCandle || bucket > lastCandle.epoch) {
        chartCandles.push({ epoch: bucket, open: tick.quote, high: tick.quote, low: tick.quote, close: tick.quote });
        if (chartCandles.length > 120) chartCandles.shift();
      }
      drawChart();
    }
  }
}
function connectPublicFeed() {
  if (publicSocket && [WebSocket.OPEN, WebSocket.CONNECTING].includes(publicSocket.readyState)) return;
  const socket = new WebSocket(PUBLIC_WS);
  publicSocket = socket;
  socket.onmessage = event => handleWsMessage(event, socket);
  socket.onopen = async () => {
    if (socket !== publicSocket) return;
    if (publicPingTimer) window.clearInterval(publicPingTimer);
    publicPingTimer = window.setInterval(() => { if (socket.readyState === WebSocket.OPEN && socket === publicSocket) socket.send(JSON.stringify({ ping: 1 })); }, 30000);
    const feedLabel = $('feedStatus'); if (feedLabel) feedLabel.textContent = 'Connexion au flux…';
    try {
      const response = await wsRequest(socket, { active_symbols: 'full' }, 'active_symbols', 15000);
      if (socket !== publicSocket) return;
      activeSymbols = normalizeSymbols(extractActiveSymbols(response));
      const currentFeedLabel = $('feedStatus'); if (currentFeedLabel) currentFeedLabel.textContent = 'Cotations en direct';
      if (!activeSymbols.length) throw new Error('Deriv n’a retourné aucun marché actif.');
      const preferred = activeSymbols.find(x => marketMatchesEngine(x, selectedEngine) && (selectedEngine !== 'forex' || isPriorityForexMarket(x))) || activeSymbols.find(x => marketMatchesEngine(x, selectedEngine)) || activeSymbols[0];
      await subscribeChart(preferred);
      if (socket !== publicSocket) return;
      publicReconnectAttempts = 0;
      $('symbolName').textContent = preferred.display_name;
      $('symbolCode').textContent = preferred.symbol;
      if (botRunning) $('botState').textContent = 'Surveillance reconnectée';
    } catch (error) { $('chartPrice').textContent = error.message; if (socket === publicSocket && socket.readyState === WebSocket.OPEN) socket.close(); }
  };
  socket.onclose = () => {
    rejectSocketRequests(socket, 'Flux public fermé pendant la requête.');
    if (socket !== publicSocket) return;
    if (publicPingTimer) { window.clearInterval(publicPingTimer); publicPingTimer = null; }
    publicSocket = null;
    if(selectedEngine==='synthetic'&&botRunning){syntheticFeedReady.clear();syntheticTickBuffers.clear();lastSyntheticTickEpoch.clear();botSubscriptionIds=[];}
    if (botRunning) $('botState').textContent = 'Reconnexion du flux…';
    const delay = Math.min(30000, 1000 * (2 ** Math.min(publicReconnectAttempts++, 5))) * (0.8 + Math.random() * 0.4);
    window.setTimeout(() => { if (!publicSocket) connectPublicFeed(); }, delay);
  };
  socket.onerror = () => { if (socket !== publicSocket) return; const feedLabel = $('feedStatus'); if (feedLabel) feedLabel.textContent = 'Flux public indisponible'; $('symbolName').textContent = 'Flux Deriv indisponible'; $('chartPrice').textContent = 'Vérifie Internet et recharge'; $('chartPrice').style.display = 'block'; };
}
async function subscribeChart(itemOrSymbol) {
  if (!publicSocket || publicSocket.readyState !== WebSocket.OPEN) return;
  const item = typeof itemOrSymbol === 'string' ? activeSymbols.find(x => x.symbol === itemOrSymbol) : itemOrSymbol;
  if (!item?.symbol) { toast('Graphique : symbole Deriv introuvable.'); return; }
  try {
    const old = chartSubscription;
    if (old) publicSocket.send(JSON.stringify({ forget: old }));
    chartSymbol = item.symbol;
    chartMarketOpen = item.exchange_is_open === true;
    ticks = []; chartCandles = [];
    $('symbolName').textContent = item.display_name;
    $('symbolCode').textContent = item.symbol;
    $('feedStatus').textContent = 'Chargement de l’historique…';
    const granularity = ({ D1:86400, H4:14400, H1:3600, M30:1800, M15:900, M5:300, M1:60 })[timeframe] || 900;
    try {
      const history = await wsRequest(publicSocket, { ticks_history: item.symbol, end: 'latest', style: 'candles', granularity, count: 120 }, 'candles', 25000);
      const rawCandles = normalizeCandles(extractCandles(history));
      chartCandles = rawCandles.filter(c => Number.isFinite(c.epoch) && [c.open,c.high,c.low,c.close].every(Number.isFinite)).slice(-120);
      if (chartCandles.length) {
        const last = chartCandles.at(-1);
        $('chartPrice').style.display = 'block'; $('chartPrice').textContent = last.close.toFixed(5);
      }
    } catch (historyError) {
      $('feedStatus').textContent = `Historique indisponible : ${historyError.message}`;
    }
    drawChart();
    if (chartMarketOpen) {
      const result = await wsRequest(publicSocket, { ticks: item.symbol, subscribe: 1 }, 'tick', 15000);
      chartSubscription = result.subscription?.id || null;
      $('feedStatus').textContent = chartCandles.length ? 'Historique + cotations en direct' : 'En attente des cotations';
    } else {
      chartSubscription = null;
      $('feedStatus').textContent = chartCandles.length ? 'Marché fermé · historique affiché' : 'Marché fermé · historique indisponible';
    }
  } catch (error) {
    $('feedStatus').textContent = `Flux indisponible : ${error.message}`;
    drawChart();
  }
}
let chartSubscription = null;
function drawChart() {
  const canvas = $('marketChart'); if (!canvas) return;
  const ctx = canvas.getContext('2d'), rect = canvas.getBoundingClientRect(), dpr = window.devicePixelRatio || 1;
  if (!rect.width || !rect.height) return;
  canvas.width = Math.max(1, Math.floor(rect.width * dpr)); canvas.height = Math.max(1, Math.floor(rect.height * dpr));
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  const w = rect.width, h = rect.height; ctx.clearRect(0, 0, w, h);
  ctx.strokeStyle = '#252a32'; ctx.lineWidth = 1;
  for (let i = 1; i < 5; i++) { const y = h * i / 5; ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(w, y); ctx.stroke(); }
  for (let i = 1; i < 6; i++) { const x = w * i / 6; ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, h); ctx.stroke(); }
  const candles = chartCandles;
  if (candles.length >= 2) {
    const lows = candles.map(c => c.low), highs = candles.map(c => c.high);
    const min = Math.min(...lows), max = Math.max(...highs), pad = (max-min)*.08 || Math.abs(max)*.0001 || .0001, lo=min-pad, hi=max+pad;
    const y = price => h - 12 - (price-lo)/(hi-lo)*(h-24), slot=(w-20)/candles.length, body=Math.max(2,Math.min(10,slot*.62));
    candles.forEach((c,i) => {
      const x=10+i*slot+slot/2, up=c.close>=c.open;
      ctx.strokeStyle=up?'#16c784':'#ea5968'; ctx.fillStyle=ctx.strokeStyle; ctx.lineWidth=1;
      ctx.beginPath(); ctx.moveTo(x,y(c.high)); ctx.lineTo(x,y(c.low)); ctx.stroke();
      const top=Math.min(y(c.open),y(c.close)), height=Math.max(1,Math.abs(y(c.open)-y(c.close)));
      ctx.fillRect(x-body/2,top,body,height);
    });
    const last=candles.at(-1); $('chartPrice').style.display='block'; $('chartPrice').textContent=last.close.toFixed(5);
    return;
  }
  if (ticks.length >= 2) {
    const vals=ticks.map(x=>x.p), min=Math.min(...vals), max=Math.max(...vals), pad=(max-min)*.15||Math.abs(max)*.0001||.0001, lo=min-pad, hi=max+pad;
    ctx.beginPath(); ticks.forEach((v,i)=>{const x=8+i*(w-16)/(ticks.length-1), yy=h-12-(v.p-lo)/(hi-lo)*(h-24); i?ctx.lineTo(x,yy):ctx.moveTo(x,yy);});
    ctx.strokeStyle='#d8ad28'; ctx.lineWidth=2; ctx.shadowColor='#d8ad2855'; ctx.shadowBlur=8; ctx.stroke(); ctx.shadowBlur=0;
    $('chartPrice').style.display='block'; $('chartPrice').textContent=ticks.at(-1).p.toFixed(5); return;
  }
  ctx.fillStyle='#aab1bd'; ctx.font='13px system-ui';
  const message=chartMarketOpen?'Historique en attente — vérifie le flux Deriv':'Marché fermé : aucune nouvelle cotation. Historique en cours de chargement…';
  ctx.fillText(message,14,h/2);
}

async function refreshAccount() {
  try {
    const status = await api('/api/status');
    derivAppId = String(status.appId || '');
    account = status.authenticated ? status.selectedAccount : null;
    if (!status.authenticated || !account) {
      if (botRunning) emergencyStop();
      accountConnected = false; accountReconnectAttempts = 0; if (accountReconnectTimer) { window.clearTimeout(accountReconnectTimer); accountReconnectTimer = null; } if (accountPingTimer) { window.clearInterval(accountPingTimer); accountPingTimer = null; } if (accountSocket) { accountSocket.onclose = null; accountSocket.close(); accountSocket = null; } openContractSubscriptions.clear(); setConnection('offline', 'Déconnecté'); $('balance').textContent = '—'; $('accountIdLabel').textContent = 'Aucun compte sélectionné';
      $('connectionAction').textContent = 'Connexion ↗'; $('connectionAction').href = '/connect'; $('logoutBtn')?.classList.add('hidden'); updateDemoExecutionAvailability(); return;
    }
    $('connectionAction').textContent = 'Compte ↗'; $('connectionAction').href = '/connect'; $('logoutBtn')?.classList.remove('hidden'); updateDemoExecutionAvailability();
    $('accountIdLabel').textContent = `${accountKind(account)} · ${account.account_id || account.id || account.loginid || ''}`;
    if (accountKind(account) === 'RÉEL') $('accountSafety').textContent = 'RÉEL · ordres bloqués';
    else $('accountSafety').textContent = 'DÉMO · ordres bloqués';
    await connectAuthenticatedAccount();
  } catch (error) { setConnection('offline', 'Connexion à vérifier'); toast(error.message); }
}
async function clearConfirmedAccountAuthFailure(reason) {
  if (botRunning) emergencyStop();
  account = null; accountConnected = false; if (accountReconnectTimer) { window.clearTimeout(accountReconnectTimer); accountReconnectTimer = null; } if (accountPingTimer) { window.clearInterval(accountPingTimer); accountPingTimer = null; } openContractSubscriptions.clear();
  try { await api('/api/logout', { method: 'POST' }); } catch {}
  $('balance').textContent = '—'; $('accountIdLabel').textContent = 'Aucun compte sélectionné';
  $('connectionAction').textContent = 'Connexion ↗'; $('connectionAction').href = '/connect'; $('logoutBtn')?.classList.add('hidden');
  updateDemoExecutionAvailability(); setConnection('offline', 'Authentification Deriv refusée');
  toast(`Authentification Deriv refusée : ${reason}. Reconnecte le compte.`);
}

async function connectAuthenticatedAccount() {
  if (!account) return;
  // Évite de demander plusieurs OTP si une connexion est déjà ouverte ou en cours.
  if (accountSocket && [WebSocket.OPEN, WebSocket.CONNECTING].includes(accountSocket.readyState)) return;
  if (accountReconnectTimer) { window.clearTimeout(accountReconnectTimer); accountReconnectTimer = null; }
  if (accountPingTimer) { window.clearInterval(accountPingTimer); accountPingTimer = null; }
  if (accountSocket) { accountSocket.onclose = null; accountSocket.close(); accountSocket = null; }
  openContractSubscriptions.clear();
  accountConnected = false; setConnection('connecting', `${accountKind(account)} · connexion…`);
  try {
    const otp = await api('/api/account/otp', { method: 'POST', body: JSON.stringify({ accountId: String(account.account_id || account.id || account.loginid) }) });
    accountSocket = new WebSocket(otp.url);
    const currentSocket = accountSocket;
    const timer = window.setTimeout(() => { if (!accountConnected) { currentSocket.close(); setConnection('offline', 'Validation expirée'); } }, 15000);
    currentSocket.onmessage = event => {
      handleWsMessage(event, currentSocket);
      let data; try { data = JSON.parse(event.data); } catch { return; }
      if (data.error || data.msg_type === 'error' || data.errors?.length) {
        const reason = data.error?.message || data.errors?.map(x => x?.message).filter(Boolean).join(' ; ') || data.message || 'Erreur Deriv';
        const code = data.error?.code || data.errors?.[0]?.code || '';
        const authFailure = /AUTH|TOKEN|SESSION|UNAUTHORIZED|INVALID.?OTP|FORBIDDEN/i.test(`${code} ${reason}`);
        if (authFailure) { clearTimeout(timer); accountConnected = false; currentSocket.close(); clearConfirmedAccountAuthFailure(reason); return; }
        // Les erreurs d'une proposition, d'un achat ou d'un portefeuille ne signifient pas
        // que la session WebSocket est perdue ; wsRequest a déjà reçu l'erreur correspondante.
        return;
      }
      if (data.msg_type === 'balance' && data.balance) {
        const returned = String(data.balance.loginid || data.balance.account_id || '');
            if (account.loginid && returned && returned !== String(account.loginid)) { clearTimeout(timer); currentSocket.close(); setConnection('offline', 'Compte incohérent'); return; }
        accountConnected = true; accountReconnectAttempts = 0; clearTimeout(timer); renderBalance(data.balance); setConnection('online', `${accountKind(account)} connecté`);
        updateDemoExecutionAvailability(); restorePersistedOpenContracts(); void restoreServerJournal(); startGlobalScannerScheduler({ resume: true });
      }
    };
    currentSocket.onopen = () => { if (accountPingTimer) window.clearInterval(accountPingTimer); accountPingTimer = window.setInterval(() => { if (currentSocket.readyState === WebSocket.OPEN) currentSocket.send(JSON.stringify({ ping: 1 })); }, 30000); currentSocket.send(JSON.stringify({ balance: 1, subscribe: 1, req_id: ++requestId })); };
    currentSocket.onerror = () => { clearTimeout(timer); setConnection('offline', 'Erreur WebSocket'); };
    currentSocket.onclose = () => { clearTimeout(timer); if (currentSocket === accountSocket) { if (accountPingTimer) { window.clearInterval(accountPingTimer); accountPingTimer = null; } openContractSubscriptions.clear(); accountConnected = false; if (account) { accountReconnectAttempts++; const delay = Math.min(1000 * (2 ** Math.min(accountReconnectAttempts - 1, 5)), 30000) * (0.8 + Math.random() * 0.4); setConnection('connecting', `Reconnexion dans ${Math.ceil(delay / 1000)} s…`); if (accountReconnectTimer) window.clearTimeout(accountReconnectTimer); accountReconnectTimer = window.setTimeout(() => { accountReconnectTimer = null; if (account && !accountConnected && currentSocket === accountSocket) connectAuthenticatedAccount(); }, delay); } else setConnection('offline', 'Compte déconnecté · reconnecte Deriv'); } };
  } catch (error) { accountConnected = false; setConnection('offline', 'Compte non validé'); if (String(error.message).includes('SESSION_EXPIRED') || String(error.message).includes('HTTP 401')) { toast('Session Deriv expirée : reconnecte ton compte.'); await refreshAccount(); } else toast(`Connexion compte : ${error.message}`); }
}

function filterContractsForEngine(contracts, engine) {
  // Le catalogue Forex est connu à l'avance ; contracts_for confirme les types réellement proposés.
  // Seules les trois familles retenues sont exécutables : Rise/Fall, Higher/Lower, Touch/No Touch.
  if (engine === 'forex') return normalizeAvailableForexContracts(contracts).filter(contract => ['PUT','CALL'].includes(contract.type));
  return listSyntheticContracts(contracts).map(contract => ({ ...contract, type: contract.apiType, family: contract.family }));
}
function renderScanRejections() {
  const panel = $('scanRejections');
  if (!panel) return;
  panel.replaceChildren();
  const heading = document.createElement('strong');
  heading.textContent = `Opportunités refusées : ${scanRejections.length}`;
  panel.append(heading);
  for (const item of scanRejections.slice(0, 12)) {
    const line = document.createElement('div');
    line.className = 'rejection-line';
    line.textContent = `${item.display_name} (${item.symbol}) · ${item.reason}`;
    panel.append(line);
    if(item.marketDiagnostics){const md=document.createElement('small');md.className='signal-line';const m=item.marketDiagnostics;md.textContent=`ATR14 M5 ${m.m5.atr?.current?.toPrecision(5)||'n/d'} · normale ${m.m5.atr?.normalMedian?.toPrecision(5)||'n/d'} · ratio ${m.m5.atr?.ratio?.toFixed(2)||'n/d'}× · régime M1 ${m.m1.regime.label}/${m.m1.regime.confidence}, M5 ${m.m5.regime.label}/${m.m5.regime.confidence}, M15 ${m.m15.regime.label}/${m.m15.regime.confidence}`;panel.append(md);}if(item.quality?.timeframes){const q=document.createElement('small');q.className='research-quality';q.textContent=`Qualité ${item.quality.qualityStatus} · taux manquant moyen ${item.quality.overallMissingRate==null?'n/d':(item.quality.overallMissingRate*100).toFixed(2)+' %'} · `+Object.entries(item.quality.timeframes).map(([tf,v])=>`${tf.toUpperCase()} ${v.validCandles}/${v.receivedCandles} valides/reçues · manquantes ${v.missingRate==null?'n/d':(v.missingRate*100).toFixed(2)+' %'} · invalides ${v.invalidCandles} · doublons ${v.duplicateCandles} · pages ${v.pagesFetched}`).join(' | ');panel.append(q);}
    if(Array.isArray(item.contractJournals)&&item.contractJournals.length){
      const details=document.createElement('details');details.className='contract-journal';
      const summary=document.createElement('summary');summary.textContent='Journal des stratégies et contrats';details.append(summary);
      for(const group of item.contractJournals){const label=document.createElement('small');label.textContent=`${group.strategyName} · Walk-forward ${group.walkForwardStatus||'non exécuté'}`;details.append(label);for(const entry of group.entries||[]){const row=document.createElement('small');row.textContent=`${entry.contractType} · ${entry.status} · ${entry.reason||'—'}`;details.append(row);}}
      panel.append(details);
    }
  }
  if (scanRejections.length > 12) {
    const more = document.createElement('small');
    more.textContent = `${scanRejections.length - 12} autres raisons disponibles dans le journal du Scanner.`;
    panel.append(more);
  }
}
function assertFreshForexHistory(m1, serverTime, symbol) {
  const last=Array.isArray(m1)?m1.at(-1):null;
  const age=last?serverTime-(Number(last.epoch)+60):Infinity;
  if(!Number.isFinite(age)||age<0||age>120) throw new Error(`Dernière bougie M1 périmée pour ${symbol} (${Number.isFinite(age)?Math.round(age)+' s':'indisponible'}).`);
}
function candleDataIsClosed(candle, granularity, serverTime) {
  return Number.isFinite(candle.epoch) && candle.epoch + granularity <= serverTime;
}
async function fetchClosedCandles(symbol, granularity, serverTime, pageSize = 120, allowStaleHistory = false, maxTotal = pageSize) {
  if (allowStaleHistory) {
    let checkpoint = null;
    try { checkpoint = (await readArchivedMarketHistory(symbol, String(granularity), maxTotal)).checkpoint; } catch (error) { addBotLog(`Archive historique ${symbol}/${granularity} non lisible : ${error.message}`); }
    const result = await collectHistoricalCandlePages({
      requestPage: async ({ end, count }) => {
        const response = await publicRequest({ ticks_history: symbol, end, style: 'candles', granularity, count }, 'candles', 60000);
        return extractCandles(response) || [];
      },
      granularity, serverTime, pageSize, maxCandles: checkpoint ? 250000 : maxTotal, maxPages: 50,
      stopBeforeEpoch: checkpoint?.newestEpoch ? Math.max(0, Number(checkpoint.newestEpoch) - granularity * 2) : null
    });
    if (!result.candles.length) throw new Error(`Aucune bougie historique clôturée valide pour ${symbol} (${granularity}s).`);
    let researchCandles = result.candles;
    let archiveDiagnostics = null;
    try {
      const stored = await archiveMarketHistory(symbol, String(granularity), result.candles);
      const archived = await readArchivedMarketHistory(symbol, String(granularity), maxTotal);
      if (archived.rows?.length) researchCandles = archived.rows;
      archiveDiagnostics = { stored: stored?.insertedRows || 0, archived: archived.rows?.length || 0,
        resumedFromEpoch: checkpoint?.newestEpoch || null, interruptionMs: checkpoint?.interruptionMs || null,
        gapSeconds: checkpoint?.gapSeconds ?? null };
      if (checkpoint?.interruptionMs > 60_000) addBotLog(`Reprise historique ${symbol}/${granularity} : interruption détectée de ${Math.round(checkpoint.interruptionMs / 60000)} min ; récupération depuis le dernier checkpoint.`);
    } catch (error) { addBotLog(`Archivage historique ${symbol}/${granularity} reporté : ${error.message}`); }
    historyFetchDiagnostics.set(`${symbol}:${granularity}`, { pagesFetched: result.pagesFetched, stopReason: result.stopReason, candles: researchCandles.length, fetchedCandles: result.candles.length, rawReceived: result.rawReceived, duplicateCandles: result.duplicateCandles, invalidCandles: result.invalidCandles, unclosedCandles: result.unclosedCandles, oldestEpoch: result.oldestEpoch, newestEpoch: result.newestEpoch, archive: archiveDiagnostics });
    return researchCandles;
  }
  const response = await publicRequest({ ticks_history: symbol, end: 'latest', style: 'candles', granularity, count: pageSize }, 'candles', pageSize >= 5000 ? 60000 : pageSize > 1000 ? 40000 : 22000);
  const candles = normalizeCandles(extractCandles(response)).filter(candle => candleDataIsClosed(candle, granularity, serverTime));
  const closed = lastContinuousCandleSegment(candles, granularity);
  if (!closed.length) throw new Error('Aucune bougie clôturée disponible.');
  const latest = closed.at(-1);
  if (serverTime - (latest.epoch + granularity) > granularity * 2) throw new Error(`Historique ${granularity}s trop ancien : marché fermé ou données périmées.`);
  return closed;
}

function applyScannerCandidate(item, index) {
  const candidate = item?.strategyCandidates?.[index];
  if (!candidate) return false;
  if (!isGlobalResearchEvidenceAdmissible(candidate.globalResearchEvidence)) { toast('Configuration refusée : preuve exacte du Scanner Global absente ou non positive.'); return false; }
  const contract = (item.availableDirectionalContracts || []).find(x => String(x.contract_type || '').toUpperCase() === candidate.contractType);
  if (!contract) { toast('Configuration refusée : contrat absent du catalogue Deriv de ce marché.'); return false; }
  item.selectedCandidateIndex = index;
  item.globalResearchEvidence = candidate.globalResearchEvidence;
  item.strategyId = candidate.id;
  item.strategyName = candidate.name;
  item.recommendedDirection = candidate.direction;
  item.recommendedContractType = candidate.contractType;
  item.recommendedBarrier = candidate.barrier || null;
  item.barrierMultiple = candidate.barrierMultiple ?? null;
  item.recommendedDirectionStats = candidate.research?.test || candidate.test || null;
  item.directionWilsonLowerBound = candidate.research?.test?.wilsonLowerBound ?? null;
  item.quote = candidate.quote || item.quote;
  item.walkForward = candidate.walkForward || item.walkForward;
  item.research = candidate.research || item.research;
  item.durationMinutes = candidate.durationMinutes;
  item.signal = candidate.signal || item.signal;
  item.scanCandleEpoch = candidate.signal?.diagnostics?.candleEpoch ?? item.scanCandleEpoch;
  item.strategyScore = candidate.score;
  item.contracts = [contract];
  item.contractLabels = [String(contract.contract_display || contract.contract_type || candidate.contractType)];
  item.families = [({ PUT:'Rise/Fall', CALL:'Rise/Fall', PUTE:'Rise/Fall', CALLE:'Rise/Fall', HIGHER:'Higher/Lower', LOWER:'Higher/Lower', ONETOUCH:'Touch/No Touch', NOTOUCH:'Touch/No Touch' })[candidate.contractType] || 'Contrat'];
  return true;
}

function applySyntheticScannerCandidate(item, candidate = item?.syntheticCandidates?.[0]) {
  if (!isGlobalResearchEvidenceAdmissible(candidate?.globalResearchEvidence)) { toast('Configuration Synthetic refusée : preuve exacte du Scanner Global absente ou non positive.'); return false; }
  if (!candidate || !item.contractsFor?.some(raw => String(raw.contract_type || '').toUpperCase() === candidate.contractType && resolveSyntheticMetaMatch(raw, candidate))) return false;
  const rawContract = item.contractsFor.find(raw => String(raw.contract_type || '').toUpperCase() === candidate.contractType && resolveSyntheticMetaMatch(raw, candidate));
  item.engine = 'synthetic'; item.globalResearchEvidence = candidate.globalResearchEvidence; item.strategyId = candidate.id; item.strategyName = candidate.name;
  item.recommendedDirection = candidate.direction; item.recommendedContractType = candidate.contractType;
  item.recommendedSemanticType = candidate.semanticType; item.recommendedContractFamily = candidate.contractFamily;
  item.recommendedBarrier = candidate.barrier || null; item.barrierMultiple = candidate.barrierMultiple ?? null;
  item.duration = candidate.duration; item.durationUnit = candidate.durationUnit; item.marketKind = item.marketKind || syntheticMarketKind(item);
  item.contracts = [rawContract]; item.families = [candidate.contractFamily];
  item.quote = { askPrice: candidate.quote?.askPrice, payout: candidate.quote?.payout, currency: candidate.quote?.currency,
    stake: candidate.quote?.askPrice, payoutMultiplier: candidate.quote?.askPrice > 0 ? candidate.quote.payout / candidate.quote.askPrice : null };
  item.syntheticResearch = candidate.research; item.walkForward = candidate.walkForward; item.syntheticCandidate = candidate;
  return true;
}
function resolveSyntheticMetaMatch(raw, candidate) {
  const resolved = listSyntheticContracts([raw])[0];
  return Boolean(resolved && resolved.semanticType === candidate.semanticType && resolved.family === candidate.contractFamily);
}

function renderUserTicketForm() {
  const panel=$('userTicketPanel'); if(!panel)return;
  const marketSelect=$('ticketMarket'),contractSelect=$('ticketContract'),durationSelect=$('ticketDuration'),strategySelect=$('ticketStrategy');
  if(!marketSelect||!contractSelect||!durationSelect||!strategySelect)return;
  const primary = scannerPrimaryRecommendation;
  const isSynthetic=primary?.engine==='synthetic';
  const selectedMarket=isSynthetic?scanSyntheticResults.find(x=>x.symbol===scannerPrimaryRecommendation.symbol):scanResults.find(x=>x.symbol===scannerPrimaryRecommendation?.symbol);
  const options=isSynthetic?[]:buildUserTicketOptions(selectedMarket);
  const candidate=isSynthetic?(selectedMarket?.syntheticCandidate||selectedMarket?.syntheticCandidates?.[0]):selectedMarket?.strategyCandidates?.[primary?.candidateIndex];
  const valid=Boolean(selectedMarket&&candidate&&candidate.contractType===primary.contractType&&isGlobalResearchEvidenceAdmissible(candidate.globalResearchEvidence)&&(isSynthetic||options.some(x=>x.index===primary.candidateIndex)));
  panel.classList.remove('hidden');
  for (const select of [marketSelect,contractSelect,durationSelect,strategySelect]) { select.replaceChildren(); select.disabled = true; }
  const add=(select,value,label)=>{const option=document.createElement('option');option.value=String(value);option.textContent=label;select.append(option);select.value=String(value);};
  if(!valid){$('ticketStatus').textContent='Aucune recommandation admissible. Relance le Scanner.';$('tradeBtn').disabled=true;return;}
  add(marketSelect,selectedMarket.symbol,`${selectedMarket.display_name} · ${selectedMarket.symbol}`);
  add(contractSelect,candidate.contractType,`${candidate.label||candidate.semanticType} (${candidate.contractType})`);
  const duration=isSynthetic?candidate.duration:candidate.durationMinutes;
  const unit=isSynthetic?candidate.durationUnit:'m';
  add(durationSelect,`${duration}${unit}`,unit==='t'?`${duration} ticks`:`${duration} minutes`);
  add(strategySelect,isSynthetic?(candidate.id||candidate.name):primary.candidateIndex,candidate.name||candidate.strategy?.name||candidate.id);
  $('ticketStakeSummary').textContent=`Mise personnelle : ${$('riskStake')?.value||'à renseigner'} ${account?.currency||''} · maximum ${$('riskSessionTrades')?.value||'3'} trades pour ce rapport.`;
  const globalEvidence=candidate.globalResearchEvidence; const globalTest=globalEvidence?.test;
  const globalSummary=globalTest?` · Global TEST ${Number(globalTest.signals||0)} signaux, net ${Number(globalTest.netUnits||0)>0?'+':''}${Number(globalTest.netUnits||0).toFixed(2)} unités`:' · preuve Global manquante';
  $('ticketStatus').textContent=`Configuration du Scanner : ${selectedMarket.display_name} · ${candidate.label||candidate.semanticType} · ${duration} ${unit==='t'?'ticks':'minutes'}${candidate.barrier?(candidate.direction==='BOTH'?' · barrière relative calculée selon le signal':' · barrière '+candidate.barrier):''} · ${candidate.name||candidate.id}${globalSummary}.`;
  $('tradeBtn').disabled=!accountConnected||botRunning;
}

function getUserTicketMarket() {
  const isSynthetic=scannerPrimaryRecommendation?.engine==='synthetic';
  const item=isSynthetic?scanSyntheticResults.find(x=>x.symbol===$('ticketMarket')?.value):scanResults.find(x=>x.symbol===$('ticketMarket')?.value);
  if(!item)return null;
  if(isSynthetic){const candidate=item.syntheticCandidate||item.syntheticCandidates?.[0];if(!candidate||candidate.contractType!==$('ticketContract')?.value||`${candidate.duration}${candidate.durationUnit}`!==$('ticketDuration')?.value)return null;return{item,index:0,engine:'synthetic'};}
  const index=Number($('ticketStrategy')?.value);if(!Number.isInteger(index)||!resolveUserTicketCandidate(item,index))return null;
  const candidate=item.strategyCandidates[index];if(candidate.contractType!==$('ticketContract')?.value||`${candidate.durationMinutes}m`!==$('ticketDuration')?.value)return null;
  return{item,index,engine:'forex'};
}

function renderScanResults() {
  const query = $('marketSearch').value.trim().toLowerCase();
  const primarySymbol = scannerPrimaryRecommendation?.symbol;
  const isSyntheticPrimary = scannerPrimaryRecommendation?.engine === 'synthetic';
  const shown = (isSyntheticPrimary ? [] : scanResults).filter(r => r.symbol === primarySymbol && `${r.display_name} ${r.symbol} ${r.market} ${r.families.join(' ')}`.toLowerCase().includes(query));
  $('marketResults').replaceChildren();
  if (isSyntheticPrimary) {
    const item = scanSyntheticResults.find(row => row.symbol === primarySymbol);
    if (item?.syntheticCandidate) { const candidate=item.syntheticCandidate; const label=document.createElement('article'); label.className='market-card chosen'; const main=document.createElement('span'); main.className='market-main'; const name=document.createElement('strong'); name.textContent=item.display_name; const meta=document.createElement('small'); meta.textContent=`${item.symbol} · Synthetic · ${candidate.label||candidate.semanticType} · ${candidate.duration} ${candidate.durationUnit==='t'?'ticks':'minutes'} · ${candidate.direction==='BOTH'?'direction déterminée par le BOT':'direction '+candidate.direction}`; const state=document.createElement('small'); state.textContent=`${candidate.status==='DEMO_TEST_REQUIRED'?'TEST DÉMO REQUIS · NON VALIDÉ':'RECHERCHE · NON VALIDÉ'} · le BOT attendra un nouveau signal après armement.`; main.append(name,meta,state); const ge=candidate.globalResearchEvidence; if(ge?.test){const gs=document.createElement('small');gs.textContent=`Scanner Global · TEST ${Number(ge.test.signals||0)} · net ${Number(ge.test.netUnits||0)>0?'+':''}${Number(ge.test.netUnits||0).toFixed(2)} unités`;main.append(gs);appendGlobalResearchDetails(main,ge);} label.append(main); $('marketResults').append(label); }
  }
  for (const item of shown) {
    const label = document.createElement('article'); label.className = `market-card ${selectedSymbols.has(item.symbol) ? 'chosen' : ''}`;
    const checkbox = document.createElement('span'); checkbox.className='recommendation-star'; checkbox.textContent='★'; checkbox.setAttribute('aria-label','Recommandation principale du Scanner');
    const main = document.createElement('span'); main.className = 'market-main';
    const name = document.createElement('strong'); name.textContent = item.display_name;
    const meta = document.createElement('small'); meta.textContent = `${item.symbol} · ${item.market}`;
    const families = document.createElement('span'); families.className = 'family-tags';
    for (const family of item.families) { const tag = document.createElement('i'); tag.textContent = family; families.append(tag); }
    const signal = document.createElement('small'); signal.className = 'signal-line'; signal.textContent = `${item.recommendedContractType || 'Contrat à confirmer'}${item.recommendedBarrier ? ` · barrière ${item.recommendedBarrier}` : ''} · ${item.strategyName} · ${item.signal?.status === 'CANDIDATE_SIGNAL' ? `signal ${item.signal.direction} présent au scan (non rejoué)` : 'attente d’un nouveau signal'}`; 
    const metrics = document.createElement('small'); metrics.className = 'signal-line'; const research = item.research?.test; const directionStats = item.recommendedDirectionStats; metrics.textContent = research ? `Durée : ${item.durationMinutes} min · OOS : ${research.wins + research.losses} décisions, ${(research.winRate * 100).toFixed(1)} % · ${item.recommendedContractType} : ${directionStats?.signals || 0} décisions · net directionnel ${(research.netUnits ?? research.netDirectionalUnits) >= 0 ? '+' : ''}${research.netUnits ?? research.netDirectionalUnits} · DD ${research.maxDrawdownDirectionalUnits}` : 'Backtest : échantillon insuffisant';
    if(item.walkForward){ const wf=document.createElement('small'); wf.className='signal-line'; wf.textContent=`Walk-forward : ${item.walkForward.validatedFolds}/${item.walkForward.foldCount} fenêtres · borne Wilson 99 % ${(item.walkForward.aggregate.wilsonLowerBound*100).toFixed(1)} % · ${item.walkForward.consensusConfiguration?.signature||'pas de consensus'}`; main.append(wf); }
    const quote = document.createElement('small'); quote.className = 'signal-line'; quote.textContent = item.quote ? `Proposition Deriv vérifiée : mise référence ${item.quote.stake} ${item.quote.currency} · payout total ${item.quote.payout} (${item.quote.payoutMultiplier.toFixed(2)}×) · gain net si gain ${(item.quote.payout-item.quote.stake).toFixed(2)} · seuil de réussite ${(item.quote.breakEvenProbability*100).toFixed(1)} % · espérance prudente ${item.quote.expectedNetPerStake>=0?'+':''}${item.quote.expectedNetPerStake.toFixed(3)} ${item.quote.currency}/mise` : 'Proposition Deriv non vérifiée';
    const comparison = document.createElement('small'); comparison.className = 'signal-line';
    comparison.textContent = item.strategyCandidates?.length ? `Comparaison des stratégies retenues : ${item.strategyCandidates.map(x => `${x.strategy?.name||x.id} · ${x.test.wins+x.test.losses} trades OOS · ${(x.test.winRate*100).toFixed(1)} % · ${x.contractType} · payout ${x.payoutMultiplier.toFixed(2)}× · net prudent ${Number(x.expectedNetPerStake).toFixed(3)}/mise · WF ${x.walkForward?.validatedFolds||0}/${x.walkForward?.foldCount||0}`).join(' | ')}` : 'Comparaison détaillée des stratégies indisponible pour cet échantillon.';
    if(item.marketDiagnostics){const md=document.createElement('small');md.className='signal-line';const m=item.marketDiagnostics;md.textContent=`ATR14 M5 ${m.m5.atr?.current?.toPrecision(5)||'n/d'} · normale ${m.m5.atr?.normalMedian?.toPrecision(5)||'n/d'} · ratio ${m.m5.atr?.ratio?.toFixed(2)||'n/d'}× · régime M1 ${m.m1.regime.label}/${m.m1.regime.confidence}, M5 ${m.m5.regime.label}/${m.m5.regime.confidence}, M15 ${m.m15.regime.label}/${m.m15.regime.confidence}`;main.append(md);}if(item.strategyRegimeDiagnostics){const rd=document.createElement('small');rd.className='signal-line';const r=item.strategyRegimeDiagnostics;rd.textContent=`Diagnostic stratégies Forex ADX/ER : M1 ${r.m1.regime}, M5 ${r.m5.regime}, M15 ${r.m15.regime} · Pullback ${r.m5.suitability?.trendPullback||'n/d'} · Breakout ${r.m5.suitability?.breakout||'n/d'} · Mean-reversion ${r.m5.suitability?.meanReversion||'n/d'} (contexte descriptif, non prédictif)`;main.append(rd);}if(item.quality?.timeframes){const q=document.createElement('small');q.className='signal-line';q.textContent=`Qualité ${item.quality.qualityStatus} · taux manquant moyen ${item.quality.overallMissingRate==null?'n/d':(item.quality.overallMissingRate*100).toFixed(2)+' %'} · `+Object.entries(item.quality.timeframes).map(([tf,v])=>`${tf.toUpperCase()} ${v.validCandles}/${v.receivedCandles} valides/reçues · manquantes ${v.missingRate==null?'n/d':(v.missingRate*100).toFixed(2)+' %'} · invalides ${v.invalidCandles} · doublons ${v.duplicateCandles} · pages ${v.pagesFetched}`).join(' | ');main.append(q);}
    const types = document.createElement('small'); types.className = 'contract-types'; const otherTypes = (item.unsupportedContractTypes || []).join('/'); types.textContent = `${item.contractLabels.join(' · ')}${otherTypes ? ` · autres détectés (non activés) : ${otherTypes}` : ''}`;
    const configLabel = document.createElement('small'); configLabel.className = 'signal-line'; configLabel.textContent = 'CONFIGURATIONS QUANTITATIVES — le rapport présente les choix ; l’utilisateur sélectionne le marché, le contrat et la durée.';
    main.append(configLabel);
    const globalEvidence = item.strategyCandidates?.[item.selectedCandidateIndex ?? 0]?.globalResearchEvidence || item.globalResearchEvidence;
    if (globalEvidence?.test) { const globalLine=document.createElement('small'); globalLine.className='signal-line'; const gt=globalEvidence.test; globalLine.textContent=`Preuve Scanner Global liée à cette configuration : ${Number(gt.signals||0)} TEST · ${Number(gt.wins||0)} gains / ${Number(gt.losses||0)} pertes · net ${Number(gt.netUnits||0)>0?'+':''}${Number(gt.netUnits||0).toFixed(2)} unités · mise à jour ${globalEvidence.throughEpoch?new Date(Number(globalEvidence.throughEpoch)*1000).toLocaleString('fr-FR'):'n/d'}`; main.append(globalLine); appendGlobalResearchDetails(main,globalEvidence); }
    if(Array.isArray(item.contractJournals)&&item.contractJournals.length){const details=document.createElement('details');details.className='contract-journal';const summary=document.createElement('summary');summary.textContent=`Journal contrats · ${item.contractJournals.length} stratégies`;details.append(summary);for(const group of item.contractJournals){const line=document.createElement('small');line.textContent=group.strategyName;details.append(line);for(const entry of group.entries||[]){const e=document.createElement('small');e.textContent=`${entry.contractType} · ${entry.status} · ${entry.reason||'—'}`;details.append(e);}}main.append(details);}
    const count = document.createElement('span'); count.className = 'contract-count'; count.textContent = `#${item.rank || '—'} · ${item.strategyCandidates?.length || 0} configs`; 
    main.append(name, meta, families, signal, metrics, comparison, quote, types); label.append(checkbox, main, count); $('marketResults').append(label);
  }
  $('scanCount').textContent = `${scannerUnifiedReport ? scanResults.length + scanSyntheticResults.length : scanResults.length} marchés`;
  $('selectionCount').textContent = `${selectedSymbols.size} marché(s) sélectionné(s)`;
  $('tradeBtn').disabled = selectedSymbols.size === 0 || botRunning;
  renderScanRejections();
  renderUserTicketForm();
}
function renderWeekendResearch() {
  const panel = $('weekendResearch');
  if (!panel) return;
  panel.replaceChildren();
  if (!weekendResearchResults.length) { panel.classList.add('hidden'); return; }
  panel.classList.remove('hidden');
  const title = document.createElement('strong');
  title.textContent = 'Recherche historique — mode week-end (sans exécution)';
  panel.append(title);
  const note = document.createElement('p');
  note.textContent = 'Rapport de recherche uniquement. Qualité des données par timeframe, validation walk-forward et journal de décision des contrats. Les unités OHLC ne sont pas des USD. Aucun payout historique n’est supposé : le payout réel n’est mesuré qu’avec une proposition Deriv fraîche lorsque le marché est ouvert. Spread, slippage et latence ne sont pas simulés sans mesures réelles. Aucune entrée du BOT pendant la fermeture.';
  panel.append(note);
  for (const row of weekendResearchResults) {
    const card = document.createElement('article'); card.className = 'research-card';
    const head = document.createElement('strong'); head.textContent = `${row.display_name} · ${row.strategyName}${row.provisionalRank?` · ${row.rankBasis==='VALIDATED_WALK_FORWARD'?'rang validé':'rang provisoire'} #${row.provisionalRank}`:''}`; card.append(head);
    const metrics = document.createElement('div'); metrics.className = 'research-metrics';
    metrics.textContent = row.status === 'RESEARCH_RESULT'
      ? `${row.contractType} · ${row.durationMinutes} min · TEST OOS : ${row.test.signals} décisions, ${row.test.wins} gains / ${row.test.losses} pertes, ${(row.test.winRate*100).toFixed(1)} % réussite · net simulé ${row.test.netUnits>=0?'+':''}${row.test.netUnits} unités · DD ${row.test.maxDrawdownUnits}`
      : `${row.contractType || 'Contrats non identifiés'} · recherche non validée : ${row.reason || 'échantillon insuffisant'}`;
    card.append(metrics);
    const detail = document.createElement('small'); detail.textContent = `TRAIN : ${row.train?.signals ?? 'n/d'} décisions${row.train ? ` (${row.train.wins} gains / ${row.train.losses} pertes, net ${row.train.netUnits >= 0 ? '+' : ''}${row.train.netUnits})` : ''} · TEST : ${row.test?.signals ?? 'n/d'} décisions · Contrat présent dans contracts_for : ${row.contractAvailable ? 'oui' : 'non'} · Statut : recherche seulement`;
    detail.textContent += row.historyCounts ? ` · Historique : M1 ${row.historyCounts.m1}, M5 ${row.historyCounts.m5}, M15 ${row.historyCounts.m15} bougies` : '';
    detail.textContent += row.historyPages ? ` · Pages : M1 ${row.historyPages.m1}, M5 ${row.historyPages.m5}, M15 ${row.historyPages.m15}` : '';
    if (row.quality?.timeframes) {
      const quality = document.createElement('small');
      quality.className = 'research-quality';
      quality.textContent = `Qualité globale ${row.quality.qualityStatus} · taux manquant moyen ${row.quality.overallMissingRate==null?'n/d':(row.quality.overallMissingRate*100).toFixed(2)+' %'} · ` + Object.entries(row.quality.timeframes).map(([tf,q]) => `${tf.toUpperCase()} reçues ${q.receivedCandles} · valides ${q.validCandles} · manquantes ${q.missingCandles} (${q.missingRate==null?'n/d':(q.missingRate*100).toFixed(2)+' %'}) · invalides ${q.invalidCandles} · doublons ${q.duplicateCandles} · clôtures exclues ${q.excludedSessionClosures} · pages ${q.pagesFetched} · couverture ${q.coveredFrom||'n/d'} → ${q.coveredTo||'n/d'}`).join(' | ');
      card.append(quality);
    }
    if (row.walkForward) {
      const wf=document.createElement('small'); wf.className='research-quality';
      const a=row.walkForward.aggregate;
      wf.textContent=`Walk-forward : ${row.walkForward.validatedFolds}/${row.walkForward.foldCount} fenêtres validées · ${a.signals} décisions TEST cumulées · net ${a.netUnits>=0?'+':''}${a.netUnits} unités · DD ${a.maxDrawdownUnits} · borne Wilson 99 % ${a.wilsonLowerBound==null?'n/d':(a.wilsonLowerBound*100).toFixed(1)+' %'} · ${row.walkForward.status}`;
      card.append(wf);
    }
    if (row.contractJournal?.length) {
      const journal=document.createElement('details'); journal.className='contract-journal';
      const summary=document.createElement('summary'); summary.textContent=`Journal contrats : ${row.contractJournal.length} familles examinées`; journal.append(summary);
      for(const entry of row.contractJournal) { const line=document.createElement('small'); line.textContent=`${entry.contractType} · ${entry.status} · ${entry.reason||'—'}${entry.configurationsTested?` · ${entry.configurationsTested} configurations`:''}`; journal.append(line); }
      card.append(journal);
    }
    card.append(detail); panel.append(card);
  }
}
async function runWeekendForexResearch(closedMarkets, quiet = false) {
  weekendResearchResults = [];
  const timeResponse = await publicRequest({ time: 1 }, 'time', 10000);
  const serverTime = Number(timeResponse.time ?? timeResponse.data?.time);
  if (!Number.isFinite(serverTime)) throw new Error('Heure serveur Deriv indisponible pour dater les bougies historiques.');
  syncDerivClock(serverTime);
  const failures = []; let totalAvailableContracts = 0;
  for (const item of closedMarkets) {
    if (scanStopRequested) break;
    try {
      await waitForPublicSocket();
      const contractResponse = await publicRequest({ contracts_for: item.symbol }, 'contracts_for', 15000);
      const available = normalizeAvailableForexContracts(extractContracts(contractResponse)).filter(x => isForexContractExecutionEligible(x.type)).map(x => x.type);
      totalAvailableContracts += available.length;
      const m1 = await fetchClosedCandles(item.symbol, 60, serverTime, 5000, true, 50000);
      const m5 = await fetchClosedCandles(item.symbol, 300, serverTime, 5000, true, 20000);
      const m15 = await fetchClosedCandles(item.symbol, 900, serverTime, 2500, true, 10000);
      const historyCounts={m1:m1.length,m5:m5.length,m15:m15.length};
      const historyPages={
        m1:historyFetchDiagnostics.get(`${item.symbol}:60`)?.pagesFetched || 0,
        m5:historyFetchDiagnostics.get(`${item.symbol}:300`)?.pagesFetched || 0,
        m15:historyFetchDiagnostics.get(`${item.symbol}:900`)?.pagesFetched || 0
      };
      const quality=buildForexDataQualityReport({m1,m5,m15},{
        m1:historyFetchDiagnostics.get(`${item.symbol}:60`),
        m5:historyFetchDiagnostics.get(`${item.symbol}:300`),
        m15:historyFetchDiagnostics.get(`${item.symbol}:900`)
      });
      if (m1.length < 600 || m5.length < 120 || m15.length < 60) {
        const contractJournal=summarizeContractDecisionJournal(null,available,'Historique insuffisant : aucun backtest ni classement ne peut être interprété.');
        weekendResearchResults.push({display_name:item.display_name,strategyName:'Bibliothèque Forex',status:'INSUFFICIENT_DATA',contractType:available.join(', ')||'Aucun',reason:`Historique reçu insuffisant (M1 ${m1.length}/600, M5 ${m5.length}/120, M15 ${m15.length}/60)`,contractAvailable:available.length>0,historyCounts,historyPages,quality,contractJournal});
        continue;
      }
      const series={m1,m5,m15};
      const completedUtcDayStart = Math.floor(serverTime);
      const researchSeries = { m1:m1.filter(row=>Number(row.epoch)+60<=serverTime-2), m5:m5.filter(row=>Number(row.epoch)+300<=serverTime-2), m15:m15.filter(row=>Number(row.epoch)+900<=serverTime-2) };
      const forexFingerprint = await researchDataFingerprint({ engine:'forex', symbol:item.symbol, strategyVersion:'forex-strategies-v3', contracts:available, pipSize:item.pip_size, cutoffEpoch:completedUtcDayStart, ...researchSeries });
      const forexCache = await readResearchCache('forex', item.symbol, forexFingerprint).catch(()=>new Map());
      const strategyResearchArchive=[];
      const pairRows=[];
      for (const strategy of FOREX_STRATEGIES) {
        if (scanStopRequested) break;
        let selection, walkForward;
        const cached=forexCache.get(`${strategy.id}|${forexFingerprint}`);
        if(cached?.selection&&cached?.walkForward){selection=cached.selection;walkForward=cached.walkForward;}
        else {
          selection=selectBestForexContractConfiguration(researchSeries,available,{
            strategyId:strategy.id,pipSize:item.pip_size,durations:[1,3,5,15],barrierMultiples:[0.5,1],minimumTrainSignals:30,minimumTestSignals:30
          });
          walkForward=selection.bestTraining?runForexWalkForwardValidation(researchSeries,available,{
            strategyId:strategy.id,pipSize:item.pip_size,folds:3,initialTrainFraction:0.55,
            durations:[1,3,5,15],barrierMultiples:[0.5,1],minimumTrainSignals:30,minimumFoldSignals:30,minimumValidatedFolds:3
          }):{status:'WALK_FORWARD_NOT_RUN',validated:false,foldCount:3,validatedFolds:0,stableConfiguration:false,consensusConfiguration:null,aggregate:{signals:0,netUnits:0,maxDrawdownUnits:0,wilsonLowerBound:null},folds:[],reason:'Aucun candidat ne passe le filtre TRAIN; walk-forward non exécuté.'};
          await persistResearchCache('forex',item.symbol,strategy.id,forexFingerprint,{selection,walkForward}).catch(error=>addBotLog(`Checkpoint Forex fermé ${strategy.id} non sauvegardé : ${error.message}`));
        }
        for(const tested of selection.results||[]) strategyResearchArchive.push({id:strategy.id,name:strategy.name,contractType:tested.contractType,direction:tested.chosenDirection||tested.direction,durationMinutes:tested.durationMinutes,test:tested.test,research:tested,walkForward:selection.selected&&tested.contractType===selection.selected.contractType&&tested.durationMinutes===selection.selected.durationMinutes&&(tested.chosenDirection||tested.direction)===selection.selected.direction?walkForward:null,researchFingerprint:forexFingerprint,researchEvidenceAt:completedUtcDayStart*1000});
        const singleSplit=selection.selected;
        const best=singleSplit && walkForward.validated ? singleSplit : null;
        const diagnostic=best||selection.bestTraining||selection.bestObserved;
        const diagnosticReason=best?null:!available.length?'Aucun contrat autorisé trouvé dans contracts_for.':!diagnostic
          ? 'Aucune décision exploitable observée pour les contrats et durées testés.'
          : !selection.bestTraining
            ? (diagnostic.train?.signals<30?`Seulement ${diagnostic.train?.signals||0} décisions TRAIN observées ; minimum requis : 30.`:`TRAIN net ${diagnostic.train?.netUnits??'n/d'} unité(s) : aucun candidat positif ne justifie le walk-forward.`)
          : !walkForward.validated
            ? `Walk-forward non validé : ${walkForward.validatedFolds}/${walkForward.foldCount} fenêtres, ${walkForward.aggregate.signals} décisions TEST cumulées, net ${walkForward.aggregate.netUnits} unité(s), borne Wilson ${walkForward.aggregate.wilsonLowerBound==null?'n/d':(walkForward.aggregate.wilsonLowerBound*100).toFixed(1)+' %'}.`
            : selection.bestTraining
              ? 'Le candidat TRAIN ne valide pas le TEST simple.'
              : `TRAIN : ${diagnostic.train?.signals||0} décisions ; seuil minimal 30.`;
        const contractJournal=summarizeContractDecisionJournal(selection,available);
        const row={
          engine:'forex',symbol:item.symbol,display_name:item.display_name,strategyName:strategy.name,strategyId:strategy.id,strategyResearchArchive:strategyResearchArchive.filter(entry=>entry.id===strategy.id),
          status:best?'RESEARCH_RESULT':'INSUFFICIENT_TEST_SIGNALS',
          contractType:diagnostic?.contractType||available.join(', ')||'Aucun',
          durationMinutes:diagnostic?.durationMinutes,train:diagnostic?.train,
          test:diagnostic?.test,reason:diagnosticReason,contractAvailable:available.length>0,
          historyCounts,historyPages,quality,walkForward,contractJournal,
          rankingNetUnits:walkForward.aggregate.netUnits,
          rankingDrawdown:walkForward.aggregate.maxDrawdownUnits
        };
        pairRows.push(row);
      }
      const ranked=rankForexStrategyResearch(pairRows);
      for(const row of ranked) weekendResearchResults.push(row);
    } catch(error) { failures.push(`${item.display_name}: ${error.message}`); }
  }
  if (failures.length) for (const message of failures) weekendResearchResults.push({display_name:'Diagnostic',strategyName:'Données historiques',status:'ERROR',reason:message,contractAvailable:false});
  renderWeekendResearch();
  const successful=weekendResearchResults.filter(x=>x.status==='RESEARCH_RESULT').length;
  const insufficient=weekendResearchResults.filter(x=>x.status==='INSUFFICIENT_TEST_SIGNALS'||x.status==='INSUFFICIENT_DATA').length;
  const errors=weekendResearchResults.filter(x=>x.status==='ERROR').length;
  const msg=`FOREX FERMÉ · ${closedMarkets.length} paire(s). Recherche historique : ${successful} configuration(s) validée(s) OOS, ${insufficient} échantillon(s) insuffisant(s), ${errors} erreur(s). BOT désactivé : aucun ordre Forex pendant la fermeture.`;
  $('botMarkets').textContent=String(closedMarkets.length); $('botContracts').textContent=String(totalAvailableContracts); $('botOpenCount').textContent=String(openContracts.size);
  $('scanStatus').textContent=msg; $('scannerPanel').classList.remove('hidden'); renderScanResults(); $('scanCount').textContent = `${closedMarkets.length} marchés fermés`; $('selectionCount').textContent = '0 marché sélectionné';
  if (!quiet) { toast('Recherche historique du week-end terminée. Aucun trade Forex ne sera lancé.'); }
  else { $('botPanel').classList.remove('hidden'); $('botProgress').textContent=`${msg} Le rapport reste visible ; prochain contrôle automatique dans 60 minutes.`; $('botState').textContent='Recherche week-end'; addBotLog(msg); }
  return {successful,total:weekendResearchResults.length};
}

let radarStartedAt = 0, radarLogLast = '';
const RADAR_UNIVERSE = ['EUR/USD','USD/JPY','GBP/USD','Volatility 50','Volatility 100','Step Index'];
function radarLog(message, tone='info') {
  const log=$('radarLog'); if(!log) return;
  const stamp=new Date().toLocaleTimeString('fr-FR',{hour12:false});
  const line=document.createElement('p'); line.className=`radar-log-line ${tone}`;
  const time=document.createElement('time'); time.textContent=`[${stamp}] `;
  const mark=document.createElement('b'); mark.textContent=tone==='error'?'[!]':tone==='success'?'[✓]':'[>]';
  const body=document.createElement('span'); body.textContent=` ${message}`;
  line.append(time,mark,body); log.append(line); log.scrollTop=log.scrollHeight;
  if (tone === 'error' && typeof globalResearchAddLog === 'function') globalResearchAddLog(`Scanner / système : ${message}`, 'error');
  while(log.children.length>70) log.firstElementChild.remove();
}
function setRadarMarket(name,state) {
  const el=[...document.querySelectorAll('[data-radar-market]')].find(x=>x.dataset.radarMarket===name);
  if(el) el.dataset.state=state;
}
function openScannerRadar() {
  radarStartedAt=Date.now(); radarLogLast=''; $('radarLog').replaceChildren(); $('radarProgressText').textContent='0 / 6'; $('radarProgressBar').style.width='0%';
  $('radarElapsed').textContent='Connexion au flux public · Vérification des marchés';
  $('radarScopeNote').textContent='Univers complet : 3 paires Forex + 3 marchés Synthetic. Le Scanner analyse les six marchés et prépare les recommandations.';
  document.querySelectorAll('[data-radar-market]').forEach(el=>{el.dataset.state=el.classList.contains('synthetic')?'locked':'pending';});
  $('radarStop').disabled=false; $('scannerOverlay').classList.remove('hidden'); document.body.classList.add('modal-open');
  if (!radarHistoryEntry) { history.pushState({ ...(history.state||{}), leoGoldXScannerRadar:true }, ''); radarHistoryEntry = true; }
  radarLog('Démarrage du scan global : Forex et Synthetic. Les six marchés sont analysés automatiquement.');
}
function updateRadarStatus(message) {
  if(!$('scannerOverlay') || $('scannerOverlay').classList.contains('hidden')) return;
  $('radarElapsed').textContent=`${Math.max(0,Math.floor((Date.now()-radarStartedAt)/1000))} s · COMPTE ${accountKind(account)}`;
  if(message && message!==radarLogLast){radarLogLast=message;radarLog(message,/erreur|refus|fermé|indisponible/i.test(message)?'error':'info');}
}
function updateRadarCompletion(done,total) {
  const count=Math.max(0,Math.min(3,Number(done)||0));
  $('radarProgressText').textContent=selectedEngine==='forex'?`${count} / ${total||3} Forex · Synthetic non analysé`:`${count} / 3 Synthetic · Forex non analysé`;
  $('radarProgressBar').style.width=`${Math.round(count/6*100)}%`;
}
function closeScannerRadar() { $('scannerOverlay').classList.add('hidden'); if($('reportOverlay').classList.contains('hidden')) document.body.classList.remove('modal-open'); if (radarHistoryEntry && history.state?.leoGoldXScannerRadar) { radarHistoryEntry=false; history.back(); } }
function syntheticHistoryRows(response, symbol) {
  const history = response?.history || response?.data?.history || response?.result?.history || {};
  const prices = history.prices || history.quote || response?.prices || [];
  const times = history.times || history.epoch || response?.times || [];
  if (!Array.isArray(prices) || !Array.isArray(times) || prices.length !== times.length) return [];
  const raw=prices.map((quote,index)=>({symbol,quote:Number(quote),epoch:Number(times[index])})).filter(row=>Number.isFinite(row.quote)&&row.quote>0&&Number.isFinite(row.epoch));
  const rows=[];
  for(const row of raw){
    const previous=rows.at(-1);
    if(previous&&row.epoch<previous.epoch)return [];
    if(previous&&row.epoch===previous.epoch){previous.quote=row.quote;continue;}
    rows.push(row);
  }
  return rows;
}
async function fetchAndArchiveSyntheticTicks(symbol) {
  let checkpoint = null;
  try { checkpoint = (await readArchivedMarketHistory(symbol, 'ticks', 25000)).checkpoint; } catch (error) { addBotLog(`Checkpoint Synthetic ${symbol} indisponible : ${error.message}`); }
  const pages = [], maxPages = checkpoint ? 10 : 5;
  let end = 'latest', previousOldest = Infinity, stopReason = 'PAGE_LIMIT';
  for (let page = 0; page < maxPages; page++) {
    const response = await publicRequest({ ticks_history: symbol, end, style: 'ticks', count: 5000 }, 'history', 45000);
    const rows = syntheticHistoryRows(response, symbol);
    if (!rows.length) { stopReason = 'EMPTY_PAGE'; break; }
    const oldest = rows[0].epoch;
    if (oldest >= previousOldest) { stopReason = 'CURSOR_NOT_ADVANCING'; break; }
    pages.push(...rows); previousOldest = oldest;
    if (checkpoint?.newestEpoch && oldest <= Number(checkpoint.newestEpoch)) { stopReason = 'CHECKPOINT_REACHED'; break; }
    if (rows.length < 5000) { stopReason = 'SHORT_PAGE'; break; }
    end = String(Math.floor(oldest) - 1);
  }
  const unique = new Map(); for (const row of pages) unique.set(row.epoch, row);
  const fetched = [...unique.values()].sort((a,b)=>a.epoch-b.epoch);
  if (!fetched.length) throw new Error(`Aucun tick historique valide pour ${symbol}.`);
  let researchRows = fetched.slice(-5000), archive = null;
  try {
    const stored = await archiveMarketHistory(symbol, 'ticks', fetched);
    archive = await readArchivedMarketHistory(symbol, 'ticks', 25000);
    if (archive.rows?.length) researchRows = archive.rows;
    historyFetchDiagnostics.set(`${symbol}:ticks`, { pagesFetched: pages.length ? Math.ceil(pages.length / 5000) : 0,
      fetchedTicks: fetched.length, archivedTicks: archive.rows?.length || 0, stopReason,
      resumedFromEpoch: checkpoint?.newestEpoch || null, interruptionMs: archive.checkpoint?.interruptionMs || null,
      insertedTicks: stored?.insertedRows || 0, oldestEpoch: fetched[0]?.epoch || null, newestEpoch: fetched.at(-1)?.epoch || null });
  } catch (error) { addBotLog(`Archivage Synthetic ${symbol} reporté : ${error.message}`); }
  return researchRows;
}

function syntheticMarketKind(item) {
  const label = `${item.display_name} ${item.market} ${item.submarket}`.toLowerCase();
  if (/step/.test(label)) return 'STEP';
  if (/volatility/.test(label)) return 'VOLATILITY';
  return null;
}
async function scanSyntheticUniverse(quiet = false) {
  scanBusy = true; currentScanId = crypto.randomUUID(); currentScanIssuedAt = Date.now(); if (!quiet && !unifiedScanActive) scanStopRequested = false; scanResults = []; scanRejections = []; selectedSymbols.clear();
  if (!quiet) { openScannerRadar(); $('botTitle').textContent = 'Scanner · Analyse Synthetic'; $('botState').textContent = 'Analyse Synthetic'; $('botState').classList.add('active'); $('botProgress').textContent = 'Découverte des symboles, familles de contrats et historique de ticks.'; $('scannerPanel').classList.remove('hidden'); $('scanStatus').textContent = 'Analyse des trois marchés Synthetic sur Deriv…'; }
  try {
    if (!publicSocket || publicSocket.readyState !== WebSocket.OPEN) await waitForPublicSocket();
    const activeResponse = await publicRequest({ active_symbols: 'full' }, 'active_symbols', 25000);
    const all = normalizeSymbols(extractActiveSymbols(activeResponse));
    const targets = [
      { key: 'v50', match: /volatility\s*50/i, label: 'Volatility 50' },
      { key: 'v100', match: /volatility\s*100/i, label: 'Volatility 100' },
      { key: 'step', match: /step\s*index/i, label: 'Step Index' }
    ];
    const found = targets.map(target => ({ target, item: all.find(x => target.match.test(x.display_name)) })).filter(x => x.item);
    for (const target of targets) setRadarMarket(target.label, found.some(x => x.target.key === target.key && x.item.exchange_is_open) ? 'active' : 'rejected');
    if (!found.length) throw new Error('Deriv n’a retourné aucun des trois marchés Synthetic attendus via active_symbols.');
    const results = [], rejected = []; let done = 0;
    for (const { target, item } of found) {
      if (scanStopRequested) break;
      setRadarMarket(target.label, 'active'); radarLog(`${item.display_name} · symbole Deriv confirmé : ${item.symbol}`);
      try {
        if (!item.exchange_is_open) throw new Error('Marché fermé selon active_symbols.');
        const kind = syntheticMarketKind(item);
        if (!kind) throw new Error('Type de marché Synthetic non reconnu à partir des métadonnées Deriv.');
        const contractResponse = await publicRequest({ contracts_for: item.symbol }, 'contracts_for', 15000);
        const contractsFor = extractContracts(contractResponse);
        if (!Array.isArray(contractsFor)) throw new Error('Réponse contracts_for non reconnue.');
        const contracts = listSyntheticContracts(contractsFor);
        const tickRows = await fetchAndArchiveSyntheticTicks(item.symbol);
        const marketDiagnostics = analyzeSyntheticTickMarket(tickRows);
        const researchDayKey = new Date().toISOString().slice(0, 10);
        const researchTicks = tickRows;
        const syntheticFingerprint = await researchDataFingerprint({ engine: 'synthetic', symbol: item.symbol, strategyVersion: 'synthetic-strategies-v3', researchDayKey });
        const syntheticCache = await readResearchCache('synthetic', item.symbol, syntheticFingerprint).catch(error => { addBotLog(`Cache Synthetic ${item.symbol} indisponible : ${error.message}`); return new Map(); });
        let syntheticCacheHits = 0, syntheticCacheMisses = 0;
        if (tickRows.length < 100) throw new Error(`Historique insuffisant : ${tickRows.length} ticks valides (100 minimum).`);
        if (!contracts.length) throw new Error(`Aucune famille Synthetic autorisée n’est identifiée sans ambiguïté dans contracts_for (reçu : ${[...new Set(contractsFor.map(c => `${c.contract_type}${c.contract_display ? ` « ${c.contract_display} »` : ''}`))].slice(0, 14).join(', ') || 'aucun contrat'}).`);
        const applicable = SYNTHETIC_STRATEGIES.filter(strategy => strategy.markets.includes(kind));
        const strategyReports = [], candidates = [];
        for (const strategy of applicable) {
          const latest = evaluateSyntheticTickStrategy(strategy.id, tickRows.slice(-80), kind);
          const contractReports = [];
          for (const contract of contracts) {
            const semantic = contract.semanticType;
            const isBarrier = ['HIGHER', 'LOWER', 'ONETOUCH', 'NOTOUCH'].includes(semantic);
            const directions = semantic === 'CALL' || semantic === 'HIGHER' ? ['RISE']
              : semantic === 'PUT' || semantic === 'LOWER' ? ['FALL'] : ['RISE', 'FALL'];
            const durationOptions = (isBarrier
              ? syntheticContractDurationOptions(contract, [1, 5, 10, 15], 'm')
              : [...syntheticContractDurationOptions(contract, [1, 2, 3, 4, 5, 6, 7, 8, 9, 10], 't'), ...syntheticContractDurationOptions(contract, [5], 'm')])
              .filter(option => syntheticWhitelistAllows(kind, semantic, option.unit, option.value));
            for (const direction of directions) {
              for (const durationOption of durationOptions) {
                const researchOptions = {
                  strategyId: strategy.id, marketKind: kind, contractType: contract.apiType, semanticType: semantic,
                  duration: durationOption.value, durationUnit: durationOption.unit, directionFilter: direction,
                  pipSize: item.pip_size, barrierMultiple: isBarrier ? 2 : undefined,
                  minimumTrainSignals: 30, minimumTestSignals: 30
                };
                const cacheKey = [strategy.id, contract.apiType, semantic, contract.family, direction, durationOption.value, durationOption.unit, isBarrier ? 2 : 0].join('|');
                const cached = syntheticCache.get(`${cacheKey}|${syntheticFingerprint}`);
                let research, walkForward;
                if (cached?.research && cached?.walkForward) {
                  research = cached.research; walkForward = cached.walkForward; syntheticCacheHits++;
                } else {
                  syntheticCacheMisses++;
                  research = runSyntheticContractResearch(researchTicks, researchOptions);
                  walkForward = { status: 'NOT_RUN_SINGLE_SPLIT_FAILED', validated: false, validatedFolds: 0, foldCount: 3,
                    aggregate: { signals: 0, wins: 0, losses: 0, netUnits: 0, wilsonLower99: null }, executionAuthorized: false, validityLabel: 'NON VALIDÉ' };
                  if (research.status === 'RESEARCH_RESULT' && research.train.netUnits > 0 && research.test.netUnits > 0) {
                    walkForward = runSyntheticWalkForwardValidation(researchTicks, { ...researchOptions, folds: 3, initialTrainFraction: .55, minimumTrainSignals: 30, minimumFoldSignals: 30 });
                  }
                  if (research.status === 'RESEARCH_RESULT') await persistResearchCache('synthetic', item.symbol, cacheKey, syntheticFingerprint, { research, walkForward }).catch(error => addBotLog(`Checkpoint Synthetic ${cacheKey} non sauvegardé : ${error.message}`));
                }
                const row = { researchFingerprint: syntheticFingerprint, strategyId: strategy.id, contractType: contract.apiType, semanticType: semantic, contractFamily: contract.family, contractLabel: contract.label,
                  direction, duration: durationOption.value, durationUnit: durationOption.unit, barrierMultiple: isBarrier ? 2 : null,
                  research, walkForward, quote: null, economics: null, proposalReason: null, executionAuthorized: false };
                if (research.status === 'RESEARCH_RESULT' && walkForward.validated === true && account?.currency) {
                  let quoteSubscriptionId = null;
                  try {
                    const barrier = isBarrier ? buildSyntheticRelativeBarrier({ ticks: tickRows, semanticType: semantic, direction, multiple: 2, pipSize: item.pip_size }) : null;
                    if (isBarrier && !barrier) throw new Error('Barrière relative impossible à calculer : mouvement historique ou précision du symbole insuffisants.');
                    const request = buildSyntheticProposalRequest({ symbol: item.symbol, direction, contractType: contract.apiType, semanticType: semantic,
                      family: contract.family, stake: 2, currency: account.currency, duration: durationOption.value, durationUnit: durationOption.unit, barrier });
                    const response = await publicRequest(request, 'proposal', 15000);
                    quoteSubscriptionId = response.subscription?.id || response.data?.subscription?.id || null;
                    let quote = extractSyntheticProposal(response);
                    if (quoteSubscriptionId && quote) { activeProposalStreams.set(String(quoteSubscriptionId), { latest: quote }); await wait(250); quote = activeProposalStreams.get(String(quoteSubscriptionId))?.latest || quote; }
                    if (!quote || Date.now() - quote.receivedAt > quoteMaxAgeMs()) throw new Error('Proposition absente ou périmée.');
                    if (isBarrier && !quote.longcode) throw new Error('Proposition à barrière refusée : longcode Deriv absent, famille non vérifiable.');
                    const economics = evaluateSyntheticProposalEconomics(quote, { test: walkForward.aggregate }, 2);
                    row.barrier = barrier; row.quote = { askPrice: quote.askPrice, payout: quote.payout, currency: account.currency, receivedAt: quote.receivedAt, spotTime: quote.spotTime, longcode: quote.longcode };
                    row.economics = economics;
                    if (!economics.approved) row.proposalReason = economics.reason;
                    else candidates.push({ id: strategy.id, name: strategy.name, researchFingerprint: syntheticFingerprint, researchEvidenceAt: Date.parse(`${researchDayKey}T00:00:00Z`), contractType: contract.apiType, semanticType: semantic, contractFamily: contract.family,
                      label: contract.label, direction, duration: durationOption.value, durationUnit: durationOption.unit, barrier, barrierMultiple: isBarrier ? 2 : null,
                      quote: row.quote, economics, research, walkForward, contractMeta: contract.raw, pipSize: item.pip_size, status: isBarrier ? 'DEMO_TEST_REQUIRED' : 'RESEARCH_ONLY', validityLabel: 'NON VALIDÉ', executionAuthorized: false });
                  } catch (error) { row.proposalReason = error.message; }
                  finally { if (quoteSubscriptionId) { activeProposalStreams.delete(String(quoteSubscriptionId)); if (publicSocket?.readyState === WebSocket.OPEN) publicSocket.send(JSON.stringify({ forget: quoteSubscriptionId })); } }
                } else if (!account?.currency) row.proposalReason = 'Devise du compte indisponible ; proposition live non demandée.';
                else if (!walkForward.validated) row.proposalReason = `Walk-forward non validé (${walkForward.validatedFolds}/${walkForward.foldCount} fenêtres).`;
                else row.proposalReason = 'Échantillon contractuel TRAIN/TEST insuffisant.';
                contractReports.push(row);
              }
            }
          }
          strategyReports.push({ strategyId: strategy.id, strategyName: strategy.name, horizonTicks: null, latestSignal: latest.status === 'RESEARCH_CANDIDATE' ? latest : null, contractReports });
        }
        const combinedCandidates = combineSyntheticTouchCandidates(candidates);
        candidates.length = 0; candidates.push(...combinedCandidates);
        candidates.sort((a, b) => (b.economics?.expectedNetPerStake ?? -Infinity) - (a.economics?.expectedNetPerStake ?? -Infinity));
        const best = candidates[0] || null;
        results.push({ engine: 'synthetic', researchOnly: true, scanId: currentScanId, scanIssuedAt: currentScanIssuedAt, symbol: item.symbol,
          display_name: item.display_name, market: item.market, submarket: item.submarket, pipSize: item.pip_size, exchange_is_open: true, marketKind: kind,
          contractsFor, contractCount: contractsFor.length, contractTypes: [...new Set(contractsFor.map(c => String(c.contract_type || '').toUpperCase()).filter(Boolean))],
          availableContracts: contracts.map(c => ({ apiType: c.apiType, semanticType: c.semanticType, family: c.family, label: c.label,
            durations: (c.family === 'RISE_FALL' ? [...syntheticContractDurationOptions(c, [1, 2, 3, 4, 5, 6, 7, 8, 9, 10], 't'), ...syntheticContractDurationOptions(c, [5], 'm')] : syntheticContractDurationOptions(c, [1, 5, 10, 15], 'm')).filter(d => syntheticWhitelistAllows(kind, c.semanticType, d.unit, d.value)) })),
          tickCount: tickRows.length, scanLatestTickEpoch: tickRows.at(-1)?.epoch || 0, marketDiagnostics, strategyReports,
          stageSummary: summarizeScanStages(strategyReports.flatMap(report => report.contractReports.map(classifySyntheticRow))),
          bestResearch: best, syntheticCandidates: candidates, verdict: best ? `${candidates.length} CONFIGURATION(S) ADMISSIBLE(S) À EXAMINER` : 'AUCUNE CONFIGURATION CONTRACTUELLE ADMISSIBLE',
          executionAuthorized: false, walkForwardStatus: best?.walkForward?.status || 'WALK_FORWARD_NOT_VALIDATED' });
        radarLog(`${item.display_name} · ${tickRows.length} ticks · ${contracts.length} familles/types identifiés · ${candidates.length} configurations contractuelles proposées. ${summarizeScanStages(strategyReports.flatMap(report => report.contractReports.map(classifySyntheticRow))).text}`, 'success');
      } catch (error) { rejected.push({ ...item, reason: error.message }); setRadarMarket(target.label, 'rejected'); radarLog(`${item.display_name} · ${error.message}`, 'error'); }
      done++; $('radarProgressText').textContent = `${done} / 3 Synthetic · Forex non analysé`; $('radarProgressBar').style.width = `${Math.round((done + 3) / 6 * 100)}%`; $('radarElapsed').textContent = `${Math.floor((Date.now() - radarStartedAt) / 1000)} s · Synthetic`;
    }
    scanResults = results; scanRejections = rejected;
    if (!quiet) { $('scanStatus').textContent = `Analyse Synthetic terminée : ${results.length} marché(s) analysé(s), ${rejected.length} refus.`; openReportOverlay(); closeScannerRadar(); }
    void writeServerJournal('scanner.completed', { scanId: currentScanId, engine: 'synthetic', issuedAt: currentScanIssuedAt, completedAt: Date.now(), accepted: results.length,
      rejected: rejected.length, rejections: rejected.map(x => ({ symbol: x.symbol || null, displayName: x.display_name || null, reason: x.reason })),
      results: results.map(x => ({ symbol: x.symbol, tickCount: x.tickCount, contractCount: x.contractCount, marketDiagnostics: x.marketDiagnostics, stageSummary: x.stageSummary,
        availableContracts: x.availableContracts, verdict: x.verdict, candidates: x.syntheticCandidates.map(c => ({ strategyId: c.id, contractType: c.contractType,
          semanticType: c.semanticType, contractFamily: c.contractFamily, direction: c.direction, duration: c.duration, durationUnit: c.durationUnit,
          barrier: c.barrier, quote: c.quote, economics: c.economics, walkForward: c.walkForward })) })) }, currentScanId);
  } catch (error) { scanRejections = [{ display_name: 'Analyse Synthetic', reason: error.message }]; if (!quiet) { radarLog(error.message, 'error'); closeScannerRadar(); openReportOverlay(); } else addBotLog(`Analyse Synthetic refusée : ${error.message}`); }
  finally { scanBusy = false; updateOpenPositionControls(); if (!botRunning && !openContracts.size) $('botPanel').classList.add('hidden'); }
}

function appendGlobalResearchDetails(parent, evidence) {
  if (!evidence?.backtest) return;
  const details=document.createElement('details'); details.className='contract-journal';
  const summary=document.createElement('summary'); summary.textContent='Détails complets du backtest Global'; details.append(summary);
  const backtest=evidence.backtest, train=evidence.train||backtest.train||{}, test=evidence.test||backtest.test||{};
  const line=(label,stats)=>{const row=document.createElement('small');const signals=Number(stats.signals||0),wins=Number(stats.wins||0),losses=Number(stats.losses||0),net=Number(stats.netUnits||0);row.textContent=`${label} · ${signals} signaux · ${wins} gains / ${losses} pertes · taux ${signals?(wins/signals*100).toFixed(1)+' %':'n/d'} · net ${net>0?'+':''}${net.toFixed(2)} unités`;details.append(row);};
  line('TRAIN',train); line('TEST',test);
  if(evidence.directions){line('RISE',evidence.directions.RISE?.test||{});line('FALL',evidence.directions.FALL?.test||{});}
  const path=backtest.testPath||{};const pathRow=document.createElement('small');pathRow.textContent=`Chemin TEST · chunks incrémentaux ${Number(evidence.incrementalChunks||0)} · net ${Number(path.netUnits??test.netUnits??0).toFixed(2)} · drawdown maximal ${Number(path.maxDrawdown??test.maxDrawdownUnits??0).toFixed(2)} unités · checkpoint ${evidence.throughEpoch?new Date(Number(evidence.throughEpoch)*1000).toLocaleString('fr-FR'):'n/d'}`;details.append(pathRow);
  if(backtest.methodology){const method=document.createElement('small');method.textContent=`Méthode : ${backtest.methodology}`;details.append(method);}
  const fingerprint=document.createElement('small');fingerprint.textContent=`Empreinte Global : ${evidence.fingerprint||'indisponible'} · source ${evidence.source||'worker'}`;details.append(fingerprint);
  parent.append(details);
}

function reportCard(item) {
  if (item.researchOnly) {
    const card = document.createElement('article'); card.className = 'report-market-card';
    const top = document.createElement('div'); top.className = 'report-card-top';
    const name = document.createElement('strong'); name.textContent = item.display_name;
    const verdict = document.createElement('span'); verdict.className = 'report-verdict watch'; verdict.textContent = item.verdict;
    top.append(name, verdict); card.append(top);
    const summary = document.createElement('p'); summary.textContent = `Symbole ${item.symbol} · ${item.tickCount} ticks historiques · ${item.contractCount} contrats retournés · ${item.availableContracts.length} types compatibles identifiés`;
    card.append(summary);
    if (item.stageSummary?.text) { const f = document.createElement('small'); f.className = 'research-quality'; f.textContent = item.stageSummary.text; card.append(f); }
    if (item.marketDiagnostics) { const d = document.createElement('small'); d.className = 'research-quality'; const m = item.marketDiagnostics;
      d.textContent = `Qualité ticks ${m.quality.status} · ${m.quality.valid}/${m.quality.received} valides · régime ${m.regime.label} (${m.regime.confidence}) · volatilité ${m.volatilityState} · ${m.quality.strictlyOrdered ? 'ordre strict' : 'ordre invalide'}`; card.append(d); }
    if (item.syntheticCandidates?.length) {
      const heading = document.createElement('h4'); heading.textContent = 'Configurations recommandées — à choisir par l’utilisateur'; card.append(heading);
      for (const candidate of item.syntheticCandidates.slice(0, 12)) {
        const option = document.createElement('section'); option.className = 'synthetic-candidate-option';
        const title = document.createElement('strong'); title.textContent = `${candidate.name} · ${candidate.label} · ${candidate.direction}`; option.append(title);
        const detail = document.createElement('p'); detail.textContent = `${candidate.duration} ${candidate.durationUnit === 't' ? 'ticks' : 'minutes'}${candidate.barrier ? (candidate.direction === 'BOTH' ? ' · barrière relative déterminée par le signal BOT' : ` · barrière relative ${candidate.barrier}`) : ''} · TEST ${candidate.walkForward.aggregate.wins}/${candidate.walkForward.aggregate.signals} gagnants · WF ${candidate.walkForward.validatedFolds}/${candidate.walkForward.foldCount} fenêtres`;
        option.append(detail);
        const q = document.createElement('small'); q.textContent = candidate.direction === 'BOTH' ? `RISE : barrière ${candidate.directionQuotes.RISE.barrier}, payout ${candidate.directionQuotes.RISE.quote.payout} · FALL : barrière ${candidate.directionQuotes.FALL.barrier}, payout ${candidate.directionQuotes.FALL.quote.payout} · worst case : mise ${candidate.quote.askPrice}, payout ${candidate.quote.payout} ${candidate.quote.currency} · espérance prudente ${candidate.economics.expectedNetPerStake.toFixed(3)}` : `Payout ${candidate.quote.payout} ${candidate.quote.currency} · mise de référence ${candidate.quote.askPrice} · gain net ${candidate.economics.netWinAmount.toFixed(2)} · perte ${candidate.economics.netLossAmount.toFixed(2)} · seuil ${ (candidate.economics.breakEvenProbability * 100).toFixed(1) } % · espérance prudente ${candidate.economics.expectedNetPerStake.toFixed(3)}`; option.append(q);
        if (candidate.direction === 'BOTH') { const lc = document.createElement('small'); lc.textContent = `Longcode RISE : ${candidate.directionQuotes.RISE.quote.longcode || 'absent'} · Longcode FALL : ${candidate.directionQuotes.FALL.quote.longcode || 'absent'}`; option.append(lc); }
        else if (candidate.quote.longcode) { const lc = document.createElement('small'); lc.textContent = `Longcode Deriv : ${candidate.quote.longcode}`; option.append(lc); }
        if (candidate.status === 'DEMO_TEST_REQUIRED') { const status = document.createElement('small'); status.textContent = 'STATUT : TEST SUR COMPTE DÉMO REQUIS · NON VALIDÉ'; option.append(status); }
        const choose = document.createElement('button'); choose.type = 'button'; choose.className = 'report-choose'; choose.textContent = 'CHOISIR CETTE CONFIGURATION POUR LE BOT';
        choose.addEventListener('click', () => {
          if (!applySyntheticScannerCandidate(item, candidate)) { toast('Configuration Synthetic invalide ou contrat absent de contracts_for.'); return; }
          selectedEngine = 'synthetic'; scannerPrimaryRecommendation = { engine: 'synthetic', symbol: item.symbol, candidateIndex: 0, contractType: candidate.contractType, semanticType: candidate.semanticType, duration: candidate.duration, durationUnit: candidate.durationUnit };
          selectedSymbols = new Set([item.symbol]); renderScanResults(); renderUserTicketForm();
          $('userTicketPanel')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
          toast(`${item.display_name} · ${candidate.label} sélectionné. Le BOT attendra un nouveau signal.`);
        });
        option.append(choose); card.append(option);
      }
    } else {
      const none = document.createElement('p'); none.textContent = 'Aucune configuration recommandée : les contrats disponibles, la validation historique et la proposition Deriv n’ont pas satisfait tous les contrôles.'; card.append(none);
    }
    const journal = document.createElement('details'); journal.className = 'contract-journal'; const journalTitle = document.createElement('summary'); journalTitle.textContent = 'Diagnostic complet des familles et stratégies'; journal.append(journalTitle);
    for (const strategy of item.strategyReports) {
      const line = document.createElement('small'); line.textContent = `${strategy.strategyName} · ${strategy.contractReports.length} configurations étudiées`; journal.append(line);
      for (const c of strategy.contractReports) { const detail = document.createElement('small');
        detail.textContent = `${c.contractLabel} (${c.contractType}/${c.semanticType}) · ${c.direction} · ${c.duration}${c.durationUnit} · TRAIN ${c.research.train.signals} · TEST ${c.research.test.signals} · WF ${c.walkForward.validatedFolds}/${c.walkForward.foldCount} · ${c.quote ? `payout ${c.quote.payout} ${c.quote.currency}` : c.proposalReason || 'proposition non demandée'}`;
        journal.append(detail); }
    }
    card.append(journal);
    const warning = document.createElement('small'); warning.className = 'report-card-foot';
    warning.textContent = 'Analyse et validation historiques expérimentales. Les achats Synthetic restent soumis à une nouvelle validation du signal, de la proposition, de la barrière, du risque et du compte Démo.'; card.append(warning);
    return card;
  }
  const card=document.createElement('article');card.className='report-market-card';
  const top=document.createElement('div');top.className='report-card-top';
  const name=document.createElement('strong');name.textContent=item.display_name;
  const verdict=document.createElement('span');verdict.className='report-verdict watch';verdict.textContent='À SURVEILLER';top.append(name,verdict);card.append(top);
  const details=document.createElement('p');details.textContent=`${item.recommendedContractType||'Contrat'} · ${item.durationMinutes||'—'} min · ${item.strategyName||'Stratégie'} · ${item.recommendedDirection||'Direction issue du signal'}`;card.append(details);
  const grid=document.createElement('div');grid.className='report-metric-grid';
  const q=item.quote||{};const metrics=[['PAYOUT',q.payout!=null?`${q.payout} ${q.currency||''}`:'Non reçu'],['GAIN NET',q.payout!=null&&q.stake!=null?`${(Number(q.payout)-Number(q.stake)).toFixed(2)} ${q.currency||''}`:'Non calculable'],['PERTE MAX',q.stake!=null?`−${Number(q.stake).toFixed(2)} ${q.currency||''}`:'Non calculable'],['SEUIL DE RÉUSSITE',q.breakEvenProbability!=null?`${(q.breakEvenProbability*100).toFixed(1)} %`:'Non calculable']];
  for(const [label,value] of metrics){const cell=document.createElement('div');const small=document.createElement('small');small.textContent=label;const strong=document.createElement('strong');strong.textContent=value;cell.append(small,strong);grid.append(cell);}card.append(grid);
  const stats=document.createElement('small');stats.className='report-card-foot';const test=item.research?.test;stats.textContent=test?`TEST : ${test.wins+test.losses} décisions · taux observé ${(test.winRate*100).toFixed(1)} % · Walk-forward ${item.walkForward?.validatedFolds||0}/${item.walkForward?.foldCount||0}`:'Statistiques indisponibles';card.append(stats);
  const choices = item.strategyCandidates?.length ? item.strategyCandidates : [{ id: item.strategyId, name: item.strategyName, contractType: item.recommendedContractType, direction: item.recommendedDirection, durationMinutes: item.durationMinutes, quote: item.quote }];
  const choiceTitle=document.createElement('h4');choiceTitle.textContent='Choisis le contrat et la durée à transmettre au BOT';card.append(choiceTitle);
  choices.forEach((candidate,index)=>{
    if(candidate.globalResearchEvidence?.test){const ge=candidate.globalResearchEvidence,gt=ge.test;const globalLine=document.createElement('small');globalLine.className='report-card-foot';globalLine.textContent=`Preuve Global liée · TEST ${Number(gt.signals||0)} · ${Number(gt.wins||0)} gains / ${Number(gt.losses||0)} pertes · net ${Number(gt.netUnits||0)>0?'+':''}${Number(gt.netUnits||0).toFixed(2)} unités`;card.append(globalLine);appendGlobalResearchDetails(card,ge);}
    const choose=document.createElement('button');choose.type='button';choose.className='report-choose';
    choose.textContent=`CHOISIR ${candidate.name||candidate.id||'CONFIGURATION'} · ${candidate.contractType||'CONTRAT'} · ${candidate.durationMinutes||'—'} MIN · ${candidate.direction||'DIRECTION DU SIGNAL'}`;
    choose.addEventListener('click',()=>{applyScannerCandidate(item,index);selectedEngine='forex';scannerPrimaryRecommendation={engine:'forex',symbol:item.symbol,candidateIndex:index,contractType:item.recommendedContractType,duration:item.durationMinutes,durationUnit:'m'};selectedSymbols=new Set([item.symbol]);renderScanResults();renderUserTicketForm();$('userTicketPanel')?.scrollIntoView({behavior:'smooth',block:'start'});toast(`${item.display_name} · ${candidate.contractType} · ${candidate.durationMinutes} min sélectionné. Le BOT attendra un nouveau signal.`);});
    card.append(choose);
  });
  return card;
}
function currentGlobalPeriodKeys() {
  const date = new Date(), year = date.getUTCFullYear(), day = new Date(Date.UTC(year, date.getUTCMonth(), date.getUTCDate()));
  const weekday = day.getUTCDay() || 7; day.setUTCDate(day.getUTCDate() + 4 - weekday);
  const yearStart = new Date(Date.UTC(day.getUTCFullYear(), 0, 1));
  const week = Math.ceil((((day - yearStart) / 86400000) + 1) / 7);
  return { daily: date.toISOString().slice(0, 10), weekly: `${day.getUTCFullYear()}-W${String(week).padStart(2, '0')}`,
    monthly: `${year}-${String(date.getUTCMonth() + 1).padStart(2, '0')}`, yearly: String(year) };
}
async function fetchGlobalHistoryForRanking() {
  const keys = currentGlobalPeriodKeys();
  const periods = ['daily', 'weekly', 'monthly', 'yearly'];
  const entries = await Promise.all(periods.map(async period => [period, await api(`/api/global-scanner/history?period=${period}&key=${encodeURIComponent(keys[period])}`)]));
  return Object.fromEntries(entries);
}
async function refreshGlobalHistoryPanel() {
  const target = $('globalHistorySummary'); if (!target) return;
  if (!accountConnected || !account) { target.textContent = 'Connecte un compte Deriv pour consulter l’historique quantitatif associé.'; return; }
  target.textContent = 'Lecture des archives persistantes…';
  try {
    const keys = currentGlobalPeriodKeys(), periods = ['daily', 'weekly', 'monthly', 'yearly'];
    const results = await Promise.all(periods.map(async period => {
      const response = await api(`/api/global-scanner/history?period=${period}&key=${encodeURIComponent(keys[period])}`);
      return { period, key: keys[period], ...response };
    }));
    target.replaceChildren();
    for (const row of results) {
      const line = document.createElement('p');
      const label = ({ daily: 'Aujourd’hui', weekly: 'Cette semaine', monthly: 'Ce mois', yearly: 'Cette année' })[row.period];
      const configs = row.configurations || [];
      const latest = configs.length ? ` · ${configs.length} configurations suivies · ${configs.reduce((sum, item) => sum + (Number(item.observations) || 0), 0)} observations de recherche` : ' · aucune donnée de recherche archivée pour cette période';
      const settledRows = (row.demoTrades || []).flatMap(group => (group.trades || []).map(trade => ({ ...trade, settled: true, accountingCertain: true })));
      const metrics = calculateTradePerformance(settledRows);
      const settledDemo = metrics.sample;
      line.textContent = `${label} (${row.key}) : ${row.scans} cycle(s) Global${latest} · ${settledDemo} contrat(s) Démo réglé(s)`;
      target.append(line);
      if (settledDemo) {
        const performance = document.createElement('small'); performance.className = 'research-quality';
        performance.textContent = `Résultats Démo après payout : taux gagnant ${(metrics.winRate * 100).toFixed(1)} % · espérance ${metrics.expectancyPerStake.toFixed(3)} unité(s)/mise · profit factor ${Number.isFinite(metrics.profitFactor) ? metrics.profitFactor.toFixed(2) : '∞'} · drawdown max ${metrics.maxDrawdownUnits.toFixed(2)} unité(s) · borne Wilson 95 % ${(metrics.wilsonLower95 * 100).toFixed(1)} %.`;
        target.append(performance);
      }
    }
    const streams = [
      ...['frxEURUSD','frxUSDJPY','frxGBPUSD'].flatMap(symbol => ['60','300','900'].map(granularity => ({ symbol, granularity }))),
      ...(scanSyntheticResults || []).map(market => ({ symbol: market.symbol, granularity: 'ticks' }))
    ];
    const checkpoints = await Promise.all(streams.map(async stream => {
      try { const result = await readArchivedMarketHistory(stream.symbol, stream.granularity, 1); return { ...stream, checkpoint: result.checkpoint }; }
      catch { return { ...stream, checkpoint: null }; }
    }));
    const archiveLine = document.createElement('p');
    const availableCheckpoints = checkpoints.filter(item => item.checkpoint);
    if (availableCheckpoints.length) {
      const oldestPause = Math.max(...availableCheckpoints.map(item => Number(item.checkpoint.interruptionMs) || 0));
      archiveLine.textContent = `Reprise des données brutes : ${availableCheckpoints.length}/${streams.length} flux archivés · interruption la plus longue depuis la dernière synchronisation : ${Math.round(oldestPause / 60000)} min · les nouveaux points sont récupérés depuis le dernier epoch connu.`;
    } else archiveLine.textContent = 'Archives brutes : aucun checkpoint encore enregistré ; le premier cycle Global effectuera le remplissage initial.';
    target.append(archiveLine);
    const cacheRows = await Promise.all([
      ...['frxEURUSD','frxUSDJPY','frxGBPUSD'].map(symbol => api(`/api/global-scanner/research-cache?engine=forex&symbol=${encodeURIComponent(symbol)}&summary=1&limit=5000`).then(result => ({ engine:'Forex', symbol, count:result.count || 0 })).catch(() => ({ engine:'Forex', symbol, count:0 }))),
      ...((scanSyntheticResults || []).map(market => market.symbol).filter(Boolean).map(symbol => api(`/api/global-scanner/research-cache?engine=synthetic&symbol=${encodeURIComponent(symbol)}&summary=1&limit=5000`).then(result => ({ engine:'Synthetic', symbol, count:result.count || 0 })).catch(() => ({ engine:'Synthetic', symbol, count:0 }))))
    ]);
    const cacheTotal = cacheRows.reduce((sum, row) => sum + row.count, 0);
    const cacheLine = document.createElement('p'); cacheLine.textContent = `Mémoire des backtests : ${cacheTotal} résultat(s) de recherche checkpointé(s) sur le serveur local. Une combinaison terminée avec le même historique clôturé est réutilisée ; une combinaison interrompue sans checkpoint est reprise, et une nouvelle journée historique crée une nouvelle version de preuve.`; target.append(cacheLine);
    const disclaimer = document.createElement('small'); disclaimer.textContent = 'Les résultats TRAIN/TEST répétés ne sont pas additionnés comme de nouveaux trades : les empreintes des données et des versions de stratégie identifient les preuves déjà calculées. Les données brutes de marché sont archivées séparément des résultats de trading. La dernière preuve disponible est conservée pour chaque combinaison. Les backtests sont recalculés sur les journées UTC entièrement clôturées ; les signaux et propositions restent contrôlés sur les données fraîches.'; target.append(disclaimer);
  } catch (error) { target.textContent = `Historique Global indisponible : ${error.message}`; }
}

function openReportOverlay() {
  const forex = scannerUnifiedReport ? (scanResults || []) : (selectedEngine === 'forex' ? (scanResults || []) : []);
  const forexRejected = scannerUnifiedReport ? (scanRejections || []) : (selectedEngine === 'forex' ? (scanRejections || []) : []);
  const synthetic = scannerUnifiedReport ? (scanSyntheticResults || []) : (selectedEngine === 'synthetic' ? (scanResults || []) : []);
  const syntheticRejected = scannerUnifiedReport ? (scanSyntheticRejections || []) : (selectedEngine === 'synthetic' ? (scanRejections || []) : []);
  const rejected = [...forexRejected, ...syntheticRejected];
  $('reportMarkets').replaceChildren(); $('reportUnavailable').replaceChildren(); $('reportBars').replaceChildren(); $('reportLegend').replaceChildren();
  const total = forex.length + synthetic.length;
  $('reportWatchCount').textContent = scannerUnifiedReport ? `${total} marché(s) avec résultats` : `${total} résultat(s)`;
  $('reportAnalyzedCount').textContent = scannerUnifiedReport ? `${scannerUnifiedComplete ? '6 marchés ciblés' : 'Scan partiel'} · ${forex.length} Forex avec résultats · ${synthetic.length} Synthetic en recherche` : selectedEngine === 'forex' ? '3 marchés Forex · Synthetic non analysé' : `${synthetic.length} marchés Synthetic · Forex non analysé`;
  $('reportVerdict').textContent = scannerUnifiedReport ? (scannerUnifiedComplete ? 'RAPPORT DES SIX MARCHÉS' : 'RAPPORT PARTIEL') : selectedEngine === 'synthetic' ? 'RECHERCHE NON VALIDÉE' : total ? 'RÉSULTATS' : 'AUCUNE CONFIGURATION';
  $('reportMeta').textContent = `Scan ${currentScanId?.slice(0,8)||'—'} · ${Math.max(0,Math.round((Date.now()-currentScanIssuedAt)/1000))} s · ${accountKind(account)} · v${APP_BUILD}`;
  const categories = scannerUnifiedReport ? [['FOREX',forex.length,'watch'],['SYNTHETIC',synthetic.length,'watch'],['REFUSÉS',rejected.length,'refused']] : [['RÉSULTATS',total,'watch'],['REFUSÉS',rejected.length,'refused'],['NON ANALYSÉS',3,'locked']];
  for (const [label,count,kind] of categories) { const bar=document.createElement('i');bar.className=`report-bar ${kind}`;bar.style.flexGrow=String(Math.max(1,count));$('reportBars').append(bar);const leg=document.createElement('span');leg.textContent=`${count} ${label.toLowerCase()}`;$('reportLegend').append(leg); }
  if(scannerUnifiedReport){
    if(forex.length){const h=document.createElement('h3');h.textContent='FOREX · configurations recommandées';$('reportMarkets').append(h);for(const item of forex){if(item.selectedCandidateIndex==null&&item.strategyCandidates?.length&&isGlobalResearchEvidenceAdmissible(item.strategyCandidates[0]?.globalResearchEvidence))applyScannerCandidate(item,0);$('reportMarkets').append(reportCard(item));}}
    if(synthetic.length){const h=document.createElement('h3');h.textContent='SYNTHETIC · configurations recommandées';$('reportMarkets').append(h);for(const item of synthetic)$('reportMarkets').append(reportCard(item));}
    if(!forex.length&&!synthetic.some(x=>x.bestResearch)){const empty=document.createElement('p');empty.className='report-empty';empty.textContent='AUCUNE OPPORTUNITÉ ADMISSIBLE — aucune configuration ne satisfait tous les contrôles quantitatifs et économiques.';$('reportMarkets').append(empty);}
  }else{
    const primaryItem=scannerPrimaryRecommendation?forex.find(x=>x.symbol===scannerPrimaryRecommendation.symbol):null;
    if(primaryItem){const h=document.createElement('h3');h.textContent='RECOMMANDATION DU SCANNER';$('reportMarkets').append(h,reportCard(primaryItem));}
    else{const empty=document.createElement('p');empty.className='report-empty';empty.textContent='AUCUNE OPPORTUNITÉ ADMISSIBLE — aucune configuration ne satisfait les contrôles quantitatifs et économiques.';$('reportMarkets').append(empty);}
  }
  const note=document.createElement('p');note.textContent=scannerUnifiedReport?'Le Scanner manuel actualise les marchés, contracts_for, signaux et propositions, puis lie chaque candidat au backtest exact du Scanner Global (moteur, symbole, stratégie, contrat, direction, durée et barrière). Une configuration sans preuve Global complète, avec TEST inférieur à 30 signaux ou net non positif est exclue du rapport et du ticket. Les preuves walk-forward et les archives quotidiennes, hebdomadaires, mensuelles et annuelles restent des contrôles distincts. Le Bot attendra toujours un nouveau signal et une proposition Deriv fraîche. Les recherches Synthetic restent expérimentales et nécessitent une validation live avant chaque achat.':selectedEngine==='forex'?'Volatility 50, Volatility 100 et Step Index ne sont pas analysés pendant ce scan Forex.':'Le rapport Synthetic est expérimental et soumis aux contrôles Démo.';$('reportUnavailable').append(note);
  if (scannerUnifiedReport && scannerRankingDiagnostics) { const rankingLine=document.createElement('p'); rankingLine.className='research-quality'; rankingLine.textContent=scannerRankingDiagnostics.primary?`CONFIGURATION PRINCIPALE AUTOMATIQUE : ${scannerRankingDiagnostics.primary.symbol} · ${scannerRankingDiagnostics.primary.strategyId} · ${scannerRankingDiagnostics.primary.engine.toUpperCase()} · historique ${scannerRankingDiagnostics.primary.historyObservations} cycles / ${scannerRankingDiagnostics.primary.historySignals} signaux · ${scannerRankingDiagnostics.primary.historyPeriodCoverage}/4 fenêtres · Global ${scannerRankingDiagnostics.primary.globalResearchSignals||0} TEST / net ${Number(scannerRankingDiagnostics.primary.globalResearchNetUnits||0).toFixed(2)} · ${scannerRankingDiagnostics.primary.demoTrades || 0} trades Démo réglés. Le ticket ci-dessous reprend cette configuration.`:`AUCUNE CONFIGURATION PRINCIPALE : ${scannerRankingDiagnostics.reason || 'les seuils historiques et quantitatifs ne sont pas satisfaits.'} Le Bot reste désarmé.`; $('reportUnavailable').append(rankingLine); }
  for (const item of rejected) { const line=document.createElement('p');line.textContent=`${item.display_name||item.symbol||'Marché'} — ${item.reason||'Refus sans détail'}`;$('reportUnavailable').append(line); for (const text of (Array.isArray(item.evidence)?item.evidence:[])) { const ev=document.createElement('small'); ev.className='research-quality'; ev.style.display='block'; ev.textContent=`· ${text}`; $('reportUnavailable').append(ev); } }
  $('reportOverlay').classList.remove('hidden');document.body.classList.add('modal-open'); void refreshGlobalHistoryPanel();
}
function closeReportOverlay(){ $('reportOverlay').classList.add('hidden');if($('scannerOverlay').classList.contains('hidden'))document.body.classList.remove('modal-open');if(!botRunning&&!openContracts.size&&(!activeTraderSession||activeTraderSession.finalizedAt)){void releaseEngineLease().finally(()=>startGlobalResearchSession());} }

/** Scan séquentiel des six marchés, sans fusionner les moteurs Forex et Synthetic. */
function globalConfigurationEvidence({ engine, symbol, strategyId, contractType, duration, durationUnit, direction, test, walkForward, evidenceFingerprint, evidenceAt, barrierMultiple, barrier, globalResearchEvidence }) {
  const globalTest = globalResearchEvidence?.test;
  if (!globalResearchEvidence?.baseComplete || !globalTest) return null;
  const wins = Number(globalTest.wins || 0), losses = Number(globalTest.losses || 0);
  return { engine, symbol, strategyId: strategyId || null, contractType: contractType || null, duration: duration ?? null,
    durationUnit: durationUnit || null, direction: direction || null, barrierMultiple: barrierMultiple ?? null, barrier: barrier ?? null,
    sampleSignals: Number(globalTest.signals ?? (wins + losses)) || 0, wins, losses, netUnits: Number(globalTest.netUnits || 0),
    evidenceFingerprint: globalResearchEvidence.fingerprint || evidenceFingerprint || null,
    evidenceAt: Number(globalResearchEvidence.throughEpoch)*1000 || Number(evidenceAt) || null,
    evidenceType: 'GLOBAL_WORKER_BACKTEST', globalResearchStatus: globalResearchEvidence.status || null };
}
function buildGlobalScannerSnapshot(scanId, issuedAt, completedAt, forex, synthetic, forexRejected, syntheticRejected) {
  const configurations = [];
  for (const market of forex) {
    const candidates = Array.isArray(market.strategyCandidates) ? market.strategyCandidates : [];
    for (const candidate of candidates) {
      const row = globalConfigurationEvidence({ engine: 'forex', symbol: market.symbol,
        strategyId: candidate.id || candidate.strategyId, contractType: candidate.contractType,
        duration: candidate.durationMinutes, durationUnit: 'm', direction: candidate.direction,
        barrierMultiple: candidate.barrierMultiple ?? candidate.research?.barrierMultiple,
        test: candidate.test || candidate.research?.test, walkForward: candidate.walkForward,
        evidenceFingerprint: candidate.researchFingerprint, evidenceAt: candidate.researchEvidenceAt,
        globalResearchEvidence: candidate.globalResearchEvidence });
      if (row) configurations.push(row);
    }
  }
  for (const market of synthetic) {
    const allTested = (market.strategyReports || []).flatMap(report => (report.contractReports || []).map(candidate => ({ ...candidate, id: report.strategyId })));
    const candidates = allTested.length ? allTested : (market.syntheticCandidates || []);
    for (const candidate of candidates) {
      const row = globalConfigurationEvidence({ engine: 'synthetic', symbol: market.symbol,
        strategyId: candidate.id || candidate.strategyId, contractType: candidate.contractType, duration: candidate.duration,
        durationUnit: candidate.durationUnit, direction: candidate.direction, test: candidate.research?.test,
        walkForward: candidate.walkForward, evidenceFingerprint: candidate.researchFingerprint,
        evidenceAt: candidate.researchEvidenceAt, barrierMultiple: candidate.barrierMultiple,
        barrier: candidate.barrier ?? candidate.recommendedBarrier, globalResearchEvidence: candidate.globalResearchEvidence });
      if (row) configurations.push(row);
    }
  }
  return { scanId, issuedAt, completedAt, status: 'COMPLETED', configurations,
    rejected: [...forexRejected, ...syntheticRejected].map(row => ({ symbol: row.symbol || null, market: row.display_name || null, reason: String(row.reason || 'Refus sans détail').slice(0, 500) })) };
}
async function persistGlobalScannerSnapshot(snapshot) {
  if (!accountConnected || !account) return false;
  await api('/api/global-scanner/snapshot', { method: 'POST', body: JSON.stringify(snapshot) });
  return true;
}
function startGlobalScannerScheduler({ resume = false } = {}) {
  // Le serveur ne démarre plus la recherche au boot : la PWA ouvre sa session ici.
  // Les checkpoints côté serveur permettent la reprise après fermeture/interruption.
  if (globalScannerTimer) { window.clearTimeout(globalScannerTimer); globalScannerTimer = null; }
  return false;
}
async function runGlobalScannerCycle() {
  // Kept for compatibility with older UI paths; the autonomous cycle is server-owned.
  try {
    const result = await api('/api/global-research-worker/status');
    return Boolean(result?.worker?.lastSuccessAt);
  } catch { return false; }
}

async function scanAllSixMarkets() {
  const background = globalScannerBackgroundMode;
  if (scanBusy) { if (!background) toast('Un scan est déjà en cours.'); return false; }
  if (!background && globalResearchWorkerRunning) { toast('Le Global Scanner travaille encore : le scan manuel attend la validation du cycle.'); return false; }
  if (openContracts.size || (background && botRunning)) { if (!background) toast('Un contrat est encore ouvert : attends sa clôture.'); return false; }
  if (!background) { try { await acquireEngineLease('manual'); } catch (error) { toast(`Scanner manuel indisponible : ${error.message}`); return false; } }
  const previousEngine = selectedEngine, unifiedId = crypto.randomUUID(), issuedAt = Date.now();
  unifiedScanActive = true; scanStopRequested = false;
  const previousState = background ? { scanResults, scanRejections, scanSyntheticResults, scanSyntheticRejections, scannerUnifiedReport, scannerUnifiedComplete, scannerPrimaryRecommendation, scannerReserveRecommendation, scannerRankingDiagnostics, selectedSymbols: new Set(selectedSymbols) } : null;
  scannerUnifiedReport = true; scannerUnifiedComplete = false; scannerPrimaryRecommendation = null; scannerReserveRecommendation = null; scanSyntheticResults = []; scanSyntheticRejections = [];
  scanResults = []; scanRejections = []; selectedSymbols.clear();
  if (!background) openScannerRadar();
  if (!background) radarLog('Scan global démarré : trois marchés Forex et trois marchés Synthetic ; règles quantitatives séparées.');
  document.querySelectorAll('[data-radar-market]').forEach(el => { el.dataset.state = 'pending'; });
  if (!background) { $('radarScopeNote').textContent = 'Scan des six marchés : trois Forex et trois Synthetic. Les moteurs, stratégies et statistiques restent séparés.';
    $('radarProgressText').textContent = '0 / 6 marchés'; $('radarProgressBar').style.width = '0%'; $('scanBtn').disabled = true; }
  let forexResults = [], forexRejected = [], forexSnapshotResults = [], synthResults = [], synthRejected = [];
  try {
    selectedEngine = 'forex';
    await scanMarketUniverse(true);
    forexResults = [...scanResults]; forexRejected = [...scanRejections]; forexSnapshotResults = [...forexResults];
    if (!forexSnapshotResults.length && weekendResearchResults.length) {
      const grouped = new Map();
      for (const row of weekendResearchResults) if (row.symbol && row.strategyResearchArchive?.length) {
        const market = grouped.get(row.symbol) || { engine:'forex', symbol:row.symbol, display_name:row.display_name, exchange_is_open:false, strategyResearchArchive:[] };
        market.strategyResearchArchive.push(...row.strategyResearchArchive); grouped.set(row.symbol, market);
      }
      forexSnapshotResults = [...grouped.values()];
    }
    for (const [label, rx] of [['EUR/USD', /EUR.*USD|USD.*EUR/i], ['USD/JPY', /USD.*JPY|JPY.*USD/i], ['GBP/USD', /GBP.*USD|USD.*GBP/i]]) {
      setRadarMarket(label, forexResults.some(x => rx.test(`${x.display_name} ${x.symbol}`)) ? 'watch' : 'rejected');
    }
    $('radarProgressText').textContent = '3 / 6 · moteur Forex terminé'; $('radarProgressBar').style.width = '50%';
    if (scanStopRequested) throw new Error('Arrêt demandé après le scan Forex.');
    selectedEngine = 'synthetic';
    await scanSyntheticUniverse(true);
    scanBusy = true;
    if (scanStopRequested) throw new Error("Arrêt demandé pendant le scan Synthetic.");
    synthResults = [...scanResults]; synthRejected = [...scanRejections];
    // Read the exact completed server-worker report and bind every manual candidate to its matching Global backtest.
    const workerResponse = await api('/api/global-research-worker/status');
    const globalWorker = workerResponse?.worker || {};
    const globalReport = globalWorker.lastReport || null;
    const globalMarkets = Array.isArray(globalReport?.markets) ? globalReport.markets : [];
    const globalReady = globalWorker.status === 'ready' && globalMarkets.length === 6 && globalMarkets.filter(market=>market?.engine==='forex').length===3 && globalMarkets.filter(market=>market?.engine==='synthetic').length===3 && new Set(globalMarkets.map(market=>market?.symbol).filter(Boolean)).size === 6 && globalMarkets.every(market => market?.baseComplete === true && /^[a-f0-9]{64}$/.test(String(market.researchFingerprint||'')) && Array.isArray(market.results) && Number.isInteger(market.expectedResults) && market.expectedResults>0 && market.results.length===market.expectedResults && Array.from({length:market.results.length},(_,index)=>market.results[index]).every(row=>{const validStats=x=>x&&Number.isInteger(x.signals)&&x.signals>=0&&Number.isInteger(x.wins)&&Number.isInteger(x.losses)&&x.wins+x.losses===x.signals&&Number.isFinite(Number(x.netUnits))&&Math.abs(Number(x.netUnits)-(x.wins-x.losses))<1e-8;const configured=row&&row.strategyId&&row.contractType&&row.direction&&(market.engine==='forex'?Number.isInteger(row.durationMinutes):Number.isInteger(row.duration)&&['t','m'].includes(row.durationUnit));return configured&&row.engine===market.engine&&row.symbol===market.symbol&&validStats(row.train)&&validStats(row.test);}));
    if (!globalReady) throw new Error('Le rapport Global n’est pas complet : les six marchés doivent avoir leurs backtests initiaux terminés. Relance la préparation Global et attends DONNÉES PRÊTES.');
    const linkedResearch = attachGlobalResearchEvidence({ report: globalReport, forexMarkets: forexResults, syntheticMarkets: synthResults, minimumSignals: 30 });
    forexResults.forEach(market => { if (!market.strategyCandidates?.length) forexRejected.push({ symbol: market.symbol, display_name: market.display_name, reason: 'Aucune configuration exacte appariée au backtest Global (stratégie/contrat/direction/durée/barrière) ou TEST Global non positif / échantillon < 30.' }); });
    synthResults.forEach(market => { if (!market.syntheticCandidates?.length) synthRejected.push({ symbol: market.symbol, display_name: market.display_name, reason: 'Aucune configuration Synthetic exacte appariée au backtest Global ou TEST Global non positif / échantillon < 30.' }); });
    forexSnapshotResults = [...forexResults];
    for (const [label, rx] of [['Volatility 50', /volatility\s*50/i], ['Volatility 100', /volatility\s*100/i], ['Step Index', /step\s*index/i]]) {
      setRadarMarket(label, synthResults.some(x => rx.test(x.display_name)) ? 'watch' : 'rejected');
    }
    scannerPrimaryRecommendation = null; scannerReserveRecommendation = null; scannerRankingDiagnostics = null; selectedSymbols.clear();
    selectedEngine = previousEngine;
    scanResults = forexResults; scanRejections = forexRejected;
    scanSyntheticResults = synthResults; scanSyntheticRejections = synthRejected;
    currentScanId = unifiedId; currentScanIssuedAt = issuedAt; scannerUnifiedComplete = true;
    const completedAt = Date.now();
    const snapshot = buildGlobalScannerSnapshot(unifiedId, issuedAt, completedAt, forexSnapshotResults, synthResults, forexRejected, synthRejected);
    if (background) {
      await persistGlobalScannerSnapshot(snapshot);
      void writeServerJournal('scanner.completed', { scanId: unifiedId, engine: 'global-background', issuedAt, completedAt,
        accepted: snapshot.configurations.length, rejected: snapshot.rejected.length, persisted: true }, unifiedId);
    } else {
      $('radarProgressText').textContent = '2 / 2 moteurs exécutés'; $('radarProgressBar').style.width = '100%';
      $('scanStatus').textContent = `Scan complet : Forex ${forexResults.length}/3 · Synthetic ${synthResults.length}/3 · preuves Global liées ${linkedResearch.stats.matchedForex} Forex + ${linkedResearch.stats.matchedSynthetic} Synthetic · ${forexRejected.length + synthRejected.length} refus.`;
      try {
        const historyByPeriod = await fetchGlobalHistoryForRanking();
        const ranking = rankGlobalHistoricalConfigurations({ forexMarkets: forexResults, syntheticMarkets: synthResults, historyByPeriod });
        scannerRankingDiagnostics = ranking;
        scannerPrimaryRecommendation = ranking.primary; scannerReserveRecommendation = ranking.reserve;
        if (ranking.primary) {
          selectedSymbols = new Set([ranking.primary.symbol]);
          if (ranking.primary.engine === 'synthetic') {
            selectedEngine = 'synthetic';
            const market = synthResults.find(row => row.symbol === ranking.primary.symbol);
            if (market) applySyntheticScannerCandidate(market, market.syntheticCandidates?.[ranking.primary.candidateIndex]);
          } else {
            selectedEngine = 'forex';
            const market = forexResults.find(row => row.symbol === ranking.primary.symbol);
            if (market) applyScannerCandidate(market, ranking.primary.candidateIndex);
          }
          $('scanStatus').textContent += ` Configuration principale : ${ranking.primary.symbol} · ${ranking.primary.strategyId} · ${ranking.primary.engine.toUpperCase()} (historique ${ranking.primary.historyObservations} cycles / ${ranking.primary.historySignals} signaux · ${ranking.primary.historyPeriodCoverage}/4 fenêtres).`;
        } else {
          selectedSymbols.clear();
          $('scanStatus').textContent += ' Aucune configuration principale : historique ou preuves insuffisants.';
        }
      } catch (historyError) {
        scannerRankingDiagnostics = { status: 'HISTORY_UNAVAILABLE', primary: null, reserve: null, rejected: [], reason: historyError.message, executionAuthorized: false };
      }
      // Archive after ranking: the current scan cannot validate itself.
      await persistGlobalScannerSnapshot(snapshot).catch(error => { addBotLog(`Archivage du scan manuel impossible : ${error.message}`); });
      void writeServerJournal('scanner.unified.completed', {scanId: unifiedId, issuedAt, completedAt, forex: {accepted: forexResults.length, rejected: forexRejected.length}, synthetic: {accepted: synthResults.length, rejected: synthRejected.length, executionAuthorized: false}, recommendation: scannerPrimaryRecommendation, rankingStatus: scannerRankingDiagnostics?.status || 'UNKNOWN'}, unifiedId);
      renderScanResults(); renderUserTicketForm(); closeScannerRadar(); openReportOverlay(); toast(scannerPrimaryRecommendation ? `Configuration principale sélectionnée : ${scannerPrimaryRecommendation.symbol}. Vérifie le ticket avant de lancer le Bot.` : 'Scan terminé : aucune configuration admissible selon l’historique.');
    }
    return true;
  } catch (error) {
    scannerPrimaryRecommendation = null; scannerReserveRecommendation = null; selectedSymbols.clear();
    selectedEngine = previousEngine;
    scanResults = forexResults; scanRejections = forexRejected;
    scanSyntheticResults = synthResults; scanSyntheticRejections = synthRejected;
    currentScanId = unifiedId; currentScanIssuedAt = issuedAt; selectedEngine = previousEngine; scannerUnifiedComplete = true;
    if (background) { addBotLog(`Scanner Global : cycle incomplet — ${error.message}`); }
    else { const stoppedByUser = scanStopRequested || error.message === 'SCAN_STOPPED_BY_USER'; const message = stoppedByUser ? 'Arrêt demandé par l’utilisateur. Résultats partiels sauvegardés ; aucune nouvelle requête ne sera lancée.' : `Scan partiel : ${error.message}`; $('scanStatus').textContent = message; radarLog(message, stoppedByUser ? 'info' : 'error'); closeScannerRadar(); openReportOverlay(); }
    return false;
  } finally {
    selectedEngine = previousEngine;
    if (background && previousState) { scanResults = previousState.scanResults; scanRejections = previousState.scanRejections; scanSyntheticResults = previousState.scanSyntheticResults; scanSyntheticRejections = previousState.scanSyntheticRejections; scannerUnifiedReport = previousState.scannerUnifiedReport; scannerUnifiedComplete = previousState.scannerUnifiedComplete; scannerPrimaryRecommendation = previousState.scannerPrimaryRecommendation; scannerReserveRecommendation = previousState.scannerReserveRecommendation; scannerRankingDiagnostics = previousState.scannerRankingDiagnostics; selectedSymbols = previousState.selectedSymbols; }
    else scannerUnifiedReport = true;
    unifiedScanActive = false; scanBusy = false; if (!background) $('scanBtn').disabled = !globalResearchDataReady; updateOpenPositionControls();
  }
}

async function scanMarketUniverse(quiet = false) {
  scannerPrimaryRecommendation = null; scannerReserveRecommendation = null;
  if (scanBusy) return;
  if (openContracts.size) return toast('Un contrat du Bot est encore ouvert : attends sa clôture avant un nouveau scan.');
  if (selectedEngine !== 'forex') return scanSyntheticUniverse(quiet);
  scanBusy = true; currentScanId = crypto.randomUUID(); currentScanIssuedAt = Date.now(); if (!quiet && !unifiedScanActive) scanStopRequested = false; scanResults = []; scanRejections = []; weekendResearchResults = []; $('weekendResearch')?.classList.add('hidden'); selectedSymbols.clear(); if (!quiet) { openScannerRadar(); $('reportLegend').replaceChildren(); $('botPanel').classList.remove('hidden'); $('botTitle').textContent = 'Scanner Forex'; $('botState').textContent = 'Scan en cours'; $('botState').classList.add('active'); $('botProgress').textContent = 'Découverte des marchés, vérification des contrats et analyse historique.'; $('scannerPanel').classList.remove('hidden'); $('scanStatus').textContent = 'Connexion au flux public et découverte des marchés actifs…'; updateRadarStatus('Connexion au flux public Deriv'); $('marketResults').replaceChildren(); } else { $('botPanel').classList.remove('hidden'); $('botTitle').textContent = 'Bot automatique'; $('botState').textContent = 'Scan en cours'; $('botState').classList.add('active'); $('botProgress').textContent = 'Découverte des marchés actifs et analyse des contrats disponibles…'; }
  $('scanBtn').disabled = true;
  try {
    if (!publicSocket || publicSocket.readyState !== WebSocket.OPEN) await waitForPublicSocket();
    if (scanStopRequested) return;
    const response = await publicRequest({ active_symbols: 'full' }, 'active_symbols', 25000); updateRadarStatus('Réponse active_symbols reçue');
    if (scanStopRequested) return;
    const allSymbols = normalizeSymbols(extractActiveSymbols(response));
    const engineSymbols = allSymbols.filter(item => marketMatchesEngine(item, selectedEngine) && (selectedEngine !== 'forex' || isPriorityForexMarket(item)));
    const symbols = engineSymbols.filter(item => item.exchange_is_open); for(const item of engineSymbols) setRadarMarket(item.display_name, item.exchange_is_open?'active':'closed');
    const closedMarkets = engineSymbols.filter(item => !item.exchange_is_open);
    if (!symbols.length && !closedMarkets.length) { const fields = Object.keys(response || {}).join(', ') || 'aucun champ'; const detail = response?.error?.message || response?.message || response?.errors?.[0]?.message || 'aucun détail renvoyé'; const rawList = extractActiveSymbols(response); const sample = Array.isArray(rawList) && rawList[0] ? ` Champs du premier élément : ${Object.keys(rawList[0]).join(', ')}.` : ''; throw new Error(`Réponse Deriv sans symbole Forex exploitable. Champs réponse : ${fields}. Détail : ${detail}.${sample} Vérifie le flux public et réessaie.`); }
    if (!symbols.length) { if (closedMarkets.length) { scanResults=[]; scanRejections=closedMarkets.map(item=>({...item,reason:'Marché fermé : aucune entrée ni proposition live. Analyse historique uniquement.'})); selectedSymbols.clear(); await runWeekendForexResearch(closedMarkets,quiet); if(!quiet){radarLog('Marchés Forex fermés : recherche historique uniquement, sans proposition live.','error');closeScannerRadar();openReportOverlay();} return; } const msg='Aucun symbole Forex prioritaire retourné par Deriv. Vérifie le flux public, le filtre Forex et la configuration du moteur.'; if (!quiet) { $('scanStatus').textContent=msg; $('scannerPanel').classList.remove('hidden'); } else $('botProgress').textContent=msg; toast(msg); return; }
    if (!accountConnected || !account?.currency) throw new Error('Le Forex est ouvert, mais le compte Deriv n’est pas authentifié. Le scan historique seul ne suffit pas : reconnecte le compte pour vérifier les propositions et payouts live.');
    if (!quiet) { $('scanStatus').textContent = `${symbols.length} marchés Forex détectés. Recherche des contrats et des bougies M15/M5/M1…`; updateRadarStatus(`${symbols.length} marchés Forex détectés ; interrogation contracts_for`); } else $('botProgress').textContent = `${symbols.length} marchés Forex détectés. Analyse des contrats et des performances hors échantillon…`;
    const results = [], failures = [], rejected = closedMarkets.map(item => ({ ...item, reason: 'Marché fermé selon les informations Deriv.' })); let cursor = 0, done = 0; $('botMarkets').textContent=String(symbols.length); $('botContracts').textContent='0'; $('botOpenCount').textContent=String(openContracts.size);
    async function worker() {
      while (cursor < symbols.length && !scanStopRequested) {
        const item = symbols[cursor++];
        try {
          const data = await publicRequest({ contracts_for: item.symbol }, 'contracts_for', 15000);
          if (scanStopRequested) break;
          const allContracts = extractContracts(data);
          if (!Array.isArray(allContracts)) throw new Error(`Format contracts_for non reconnu (champs : ${Object.keys(data || {}).join(', ') || 'aucun'}).`);
          const discoveredForexContracts = selectedEngine === 'forex' ? normalizeAvailableForexContracts(allContracts) : [];
          const contracts = filterContractsForEngine(allContracts, selectedEngine); $('botContracts').textContent=String(Number($('botContracts').textContent||0)+contracts.length);
          const executableContracts = contracts.filter(contract => isForexContractExecutionEligible(contract.type));
          if (!contracts.length) { rejected.push({ ...item, reason: 'Deriv ne retourne aucun contrat pour ce symbole.' }); }
          else if (!executableContracts.length) { rejected.push({ ...item, reason: `Contrats Deriv détectés (${contracts.map(c => c.type).join('/')}) mais aucune famille Forex actuellement intégrée au BOT.` }); }
          else {
            const timeResponse = await publicRequest({ time: 1 }, 'time', 10000);
          const serverTime = Number(timeResponse.time ?? timeResponse.data?.time);
          syncDerivClock(serverTime);
          if (!Number.isFinite(serverTime)) throw new Error('Heure serveur Deriv indisponible ; impossible de confirmer les bougies clôturées.');
          if (scanStopRequested) break;
          const m1 = await fetchClosedCandles(item.symbol, 60, serverTime, 5000, true, 50000);
          const m5 = await fetchClosedCandles(item.symbol, 300, serverTime, 5000, true, 20000);
          const m15 = await fetchClosedCandles(item.symbol, 900, serverTime, 2500, true, 10000);
          assertFreshForexHistory(m1,serverTime,item.symbol);
          if (scanStopRequested) break;
          const series = { m15, m5, m1 };
          const completedUtcDayStart = Math.floor(serverTime);
          const researchSeries = {
            m1: m1.filter(row => Number(row.epoch) + 60 <= serverTime - 2),
            m5: m5.filter(row => Number(row.epoch) + 300 <= serverTime - 2),
            m15: m15.filter(row => Number(row.epoch) + 900 <= serverTime - 2)
          };
          const liveQuality=buildForexDataQualityReport(series,{m1:historyFetchDiagnostics.get(`${item.symbol}:60`),m5:historyFetchDiagnostics.get(`${item.symbol}:300`),m15:historyFetchDiagnostics.get(`${item.symbol}:900`)});
          const matchingContracts = executableContracts.map(contract => contract.source);
          const availableTypes = matchingContracts.map(contract => String(contract.contract_type || '').toUpperCase());
          if (!matchingContracts.length) {
            rejected.push({ ...item, reason: 'Deriv ne retourne aucun contrat parmi les trois familles Forex retenues.' });
          } else {
            const strategyCandidates = [];
            const strategyResearchArchive = [];
            const strategyDecisionJournals=[];
            const stageOutcomes=[];
            const forexFingerprint = await researchDataFingerprint({ engine: 'forex', symbol: item.symbol, strategyVersion: 'forex-strategies-v3', contracts: availableTypes, pipSize:item.pip_size, cutoffEpoch: completedUtcDayStart, ...researchSeries });
            const forexCache = await readResearchCache('forex', item.symbol, forexFingerprint).catch(error => { addBotLog(`Cache Forex ${item.symbol} indisponible : ${error.message}`); return new Map(); });
            let forexCacheHits = 0, forexCacheMisses = 0;
            for (const strategy of FOREX_STRATEGIES) {
              if (scanStopRequested) break;
              const cacheKey = strategy.id;
              const cached = forexCache.get(`${cacheKey}|${forexFingerprint}`);
              let selection, walkForward;
              if (cached?.selection && cached?.walkForward) { selection = cached.selection; walkForward = cached.walkForward; forexCacheHits++; }
              else {
                forexCacheMisses++;
                selection = selectBestForexContractConfiguration(researchSeries, availableTypes, {
                  strategyId: strategy.id, pipSize: item.pip_size,
                  durations: [1, 3, 5, 15], barrierMultiples: [0.5, 1],
                  minimumTrainSignals: 30, minimumTestSignals: 30
                });
                walkForward = selection.selected
                  ? runForexWalkForwardValidation(researchSeries,availableTypes,{strategyId:strategy.id,pipSize:item.pip_size,folds:3,initialTrainFraction:0.55,durations:[1,3,5,15],barrierMultiples:[0.5,1],minimumTrainSignals:30,minimumFoldSignals:30,minimumValidatedFolds:3})
                  : { status:'WALK_FORWARD_NOT_RUN', validated:false, foldCount:3, validatedFolds:0, stableConfiguration:false, consensusConfiguration:null, aggregate:{signals:0,netUnits:0,maxDrawdownUnits:0,wilsonLowerBound:null}, folds:[], reason:'Aucun candidat TRAIN/TEST admissible.' };
                await persistResearchCache('forex', item.symbol, cacheKey, forexFingerprint, { selection, walkForward }).catch(error => addBotLog(`Checkpoint Forex ${cacheKey} non sauvegardé : ${error.message}`));
              }
              for (const tested of selection.results || []) strategyResearchArchive.push({
                id: strategy.id, name: strategy.name, contractType: tested.contractType, direction: tested.chosenDirection || tested.direction,
                durationMinutes: tested.durationMinutes, test: tested.test, research: tested,
                walkForward: selection.selected && tested.contractType === selection.selected.contractType && tested.durationMinutes === selection.selected.durationMinutes && (tested.chosenDirection || tested.direction) === selection.selected.direction ? walkForward : null,
                researchFingerprint: forexFingerprint, researchEvidenceAt: completedUtcDayStart * 1000
              });
              const contractJournal=summarizeContractDecisionJournal(selection,availableTypes);
              strategyDecisionJournals.push({strategyName:strategy.name,entries:contractJournal,walkForwardStatus:'non exécuté : aucun candidat TRAIN/TEST'});
              const research = selection.selected;
              if (!research) { stageOutcomes.push({strategy:strategy.name,stage:classifyJournalStage(contractJournal)}); continue; }
              strategyDecisionJournals.at(-1).walkForwardStatus=`${walkForward.validatedFolds}/${walkForward.foldCount} fenêtres · ${walkForward.status}`;
              const expectedConsensus=`${research.contractType}|${research.durationMinutes}|${research.direction}`;
              if(!walkForward.validated || walkForward.consensusConfiguration?.signature!==expectedConsensus){ addBotLog(`${item.display_name} · ${strategy.name} refusée : walk-forward ${walkForward.validatedFolds}/${walkForward.foldCount}, consensus ${walkForward.consensusConfiguration?.signature||'absent'}; attendu ${expectedConsensus}.`); stageOutcomes.push({strategy:strategy.name,stage:'WALK_FORWARD'}); continue; }
              const signal = evaluateForexStrategy(strategy.id, series, { lastCandlesClosed: true });
              const chosenDirection = research.direction;
              const chosenType = research.contractType;
              const chosenStats = research.test;
              const directionWilson = chosenStats.wilsonLowerBound || 0;
              const atrValue = calculateForexAtr14(m5);
              const recommendedBarrier = ['HIGHER','LOWER','ONETOUCH','NOTOUCH'].includes(chosenType)
                ? buildForexRelativeBarrier({ contractType: chosenType, direction: chosenDirection, atrValue, multiple: research.barrierMultiple, pipSize: item.pip_size })
                : null;
              if (['HIGHER','LOWER','ONETOUCH','NOTOUCH'].includes(chosenType) && !recommendedBarrier) { stageOutcomes.push({strategy:strategy.name,stage:'BARRIER'}); continue; }
              const quoteStake = 2; // Mise de référence fixe : le scan ne dépend jamais de la mise personnelle.
              let liveQuote = null, liveEconomics = null, quoteSubscriptionId = null;
              try {
                const quoteRequest = buildForexProposalRequest({ symbol: item.symbol, direction: chosenDirection, contractType: chosenType, barrier: recommendedBarrier, stake: quoteStake, currency: account.currency, duration: research.durationMinutes, durationUnit: 'm' });
                const quoteResponse = await publicRequest(quoteRequest, 'proposal', 15000);
                quoteSubscriptionId = quoteResponse.subscription?.id || quoteResponse.data?.subscription?.id || null;
                liveQuote = extractProposal(quoteResponse);
                if (quoteSubscriptionId && liveQuote) {
                  activeProposalStreams.set(String(quoteSubscriptionId), { latest: liveQuote });
                  await wait(250);
                  liveQuote = activeProposalStreams.get(String(quoteSubscriptionId))?.latest || liveQuote;
                }
                if (!liveQuote) throw new Error('Deriv n’a pas retourné de proposition streamée valide.');
                liveEconomics = evaluateForexProposalEconomics(liveQuote, {test:{wins:walkForward.aggregate.wins,losses:walkForward.aggregate.losses}}, quoteStake);
              } catch (quoteError) {
                addBotLog(`${item.display_name} · ${strategy.name}/${chosenType} écarté : proposition live impossible ou payout insuffisant (${quoteError.message}).`);
                stageOutcomes.push({strategy:strategy.name,stage:'PROPOSAL'});
                continue;
              } finally {
                if (quoteSubscriptionId) {
                  activeProposalStreams.delete(String(quoteSubscriptionId));
                  if (publicSocket?.readyState === WebSocket.OPEN) publicSocket.send(JSON.stringify({ forget: quoteSubscriptionId }));
                }
              }
              if (!liveEconomics?.approved) { stageOutcomes.push({strategy:strategy.name,stage:'ECONOMICS'}); continue; }
              const family = ({ PUT:'RISE_FALL', CALL:'RISE_FALL', PUTE:'RISE_FALL', CALLE:'RISE_FALL', HIGHER:'HIGHER_LOWER', LOWER:'HIGHER_LOWER', ONETOUCH:'TOUCH_NO_TOUCH', NOTOUCH:'TOUCH_NO_TOUCH' })[chosenType];
              const recommendation = evaluateScannerConfiguration({
                symbol: item.symbol, engine: 'forex', contractType: chosenType, contractFamily: family,
                duration: research.durationMinutes, durationUnit: 'm', strategyId: strategy.id,
                marketOpen: item.exchange_is_open === true, dataQuality: liveQuality.qualityStatus,
                walkForwardValidated: walkForward.validated === true,
                testSignals: Number(walkForward.aggregate.signals || 0),
                lowerWinProbability: liveEconomics.lowerProbability,
                regimeConfidence: signal?.diagnostics?.regimeConfidence || 'LOW',
                liveProposal: { askPrice: liveQuote.askPrice, payout: liveQuote.payout, timestampMs: Date.now() }
              });
              if (!recommendation.eligible) {
                strategyDecisionJournals.at(-1).walkForwardStatus += ` · recommandation refusée : ${recommendation.reason}`;
                stageOutcomes.push({strategy:strategy.name,stage:'RECOMMENDATION'});
                continue;
              }
              const score = recommendation.score;
              stageOutcomes.push({strategy:strategy.name,stage:'ACCEPTED'});
              strategyCandidates.push({ strategy, researchFingerprint: forexFingerprint, researchEvidenceAt: completedUtcDayStart * 1000, signal, research, walkForward, contractJournal, durationResults: selection.candidates, score, recommendation, chosenDirection, directionStats: chosenStats, directionWilson, chosenContractType: chosenType, recommendedBarrier, barrierMultiple: research.barrierMultiple, liveQuote, liveEconomics, quoteStake });
            }
            strategyCandidates.sort((a, b) => b.score - a.score);
            const best = strategyCandidates[0];
            if (!best) {
              const stageSummary=summarizeScanStages(stageOutcomes);
              rejected.push({ ...item, quality:liveQuality, contractJournals:strategyDecisionJournals, stageOutcomes, stageSummary, evidence:buildForexEvidence({m1:m1.length,m5:m5.length,m15:m15.length},strategyDecisionJournals), reason: `Aucune combinaison stratégie + contrat ne passe la validation chronologique walk-forward, la proposition Deriv et le contrôle économique prudent. Aucune entrée ne sera forcée. ${stageSummary.text}` });
            } else {
              const recommendedContract = matchingContracts.find(contract => String(contract.contract_type).toUpperCase() === best.chosenContractType);
              if (!recommendedContract) { rejected.push({ ...item, reason: `Le contrat ${best.chosenContractType} n'est plus présent dans contracts_for.` }); continue; }
              const familyLabel = ({ PUT:'Rise/Fall', CALL:'Rise/Fall', PUTE:'Rise/Fall', CALLE:'Rise/Fall', HIGHER:'Higher/Lower', LOWER:'Higher/Lower', ONETOUCH:'Touch/No Touch', NOTOUCH:'Touch/No Touch' })[best.chosenContractType];
              const marketDiagnostics={m1:analyzeOhlcMarket(m1),m5:analyzeOhlcMarket(m5),m15:analyzeOhlcMarket(m15)};
              const strategyRegimeDiagnostics={m1:analyzeForexRegime(m1),m5:analyzeForexRegime(m5),m15:analyzeForexRegime(m15)};
              const resultItem = { ...item, marketDiagnostics, strategyRegimeDiagnostics, scanId: currentScanId, scanIssuedAt: currentScanIssuedAt, contracts: [recommendedContract], discoveredContracts: discoveredForexContracts.map(c => ({ type: c.type, family: c.family, label: c.label, status: ['PUT','CALL'].includes(c.type) ? 'ACTIF' : 'VERROUILLÉ' })), unsupportedContractTypes: discoveredForexContracts.filter(c => !['PUT','CALL'].includes(c.type)).map(c => c.type), availableDirectionalContracts: matchingContracts, recommendedContractType: best.chosenContractType, recommendedDirection: best.chosenDirection, recommendedBarrier: best.recommendedBarrier, barrierMultiple: best.barrierMultiple, recommendedDirectionStats: best.directionStats, directionWilsonLowerBound: best.directionWilson, quote: { askPrice: best.liveQuote.askPrice, payout: best.liveQuote.payout, payoutMultiplier: best.liveEconomics.payoutMultiplier, expectedNetPerStake: best.liveEconomics.expectedNetPerStake, lowerProbability: best.liveEconomics.lowerProbability, breakEvenProbability: best.liveEconomics.breakEvenProbability, stake: best.quoteStake, currency: account.currency }, walkForward: best.walkForward, contractJournals:strategyDecisionJournals, families: [familyLabel], signal: best.signal, strategyId: best.strategy.id, strategyStatus: best.strategy.status, quality:liveQuality, scanCandleEpoch: best.signal.diagnostics?.candleEpoch ?? m1.at(-1).epoch, research: best.research, durationMinutes: best.research.durationMinutes, durationResults: best.durationResults, strategyName: best.strategy.name, strategyScore: best.score, strategyResearchArchive, strategyCandidates: strategyCandidates.map(x => ({ id: x.strategy.id, name: x.strategy.name, score: x.score, test: x.research.test, research: x.research, direction: x.chosenDirection, contractType: x.chosenContractType, barrier: x.recommendedBarrier, barrierMultiple: x.barrierMultiple, payoutMultiplier: x.liveEconomics.payoutMultiplier, expectedNetPerStake:x.liveEconomics.expectedNetPerStake, quote: { askPrice: x.liveQuote.askPrice, payout: x.liveQuote.payout, payoutMultiplier: x.liveEconomics.payoutMultiplier, expectedNetPerStake: x.liveEconomics.expectedNetPerStake, lowerProbability: x.liveEconomics.lowerProbability, breakEvenProbability: x.liveEconomics.breakEvenProbability, stake: x.quoteStake, currency: account.currency }, walkForward:x.walkForward, durationMinutes: x.research.durationMinutes, signal: x.signal, currentSignal: x.signal.status === 'CANDIDATE_SIGNAL' ? x.signal.direction : null })) };
              results.push(resultItem);
            }
          }
          }
        } catch (error) { failures.push({ symbol: item.symbol, error: error.message }); rejected.push({ ...item, reason: `Erreur de données : ${error.message}` }); }
        done++; const progress = `Analyse bibliothèque Forex : ${done}/${symbols.length} · ${results.length} marché(s) retenu(s) · ${rejected.length} refus`; if (!quiet) { $('scanStatus').textContent = progress; updateRadarCompletion(done,symbols.length); updateRadarStatus(`${item.display_name} : analyse terminée (${results.length} retenu(s), ${rejected.length} refus)`); setRadarMarket(item.display_name, results.some(x=>x.symbol===item.symbol)?'watch':'rejected'); } else $('botProgress').textContent = progress;
      }
    }
    await worker(); // Un seul marché à la fois : évite de saturer le flux public partagé.
    results.sort((a, b) => {
      const score = item => Number(item.strategyScore) || 0;
      return score(b) - score(a);
    });
    results.forEach((item, index) => { item.rank = index + 1; item.contractLabels = item.contracts.map(contract => String(contract.contract_display || contract.contract_type || 'Rise/Fall')); });
    const ranking = rankScannerConfigurations(results, { excludedConfigKeys: [...scannerExcludedConfigKeys] });
    scannerPrimaryRecommendation = ranking.primary; scannerReserveRecommendation = ranking.reserve;
    selectedSymbols = new Set(scannerPrimaryRecommendation ? [scannerPrimaryRecommendation.symbol] : []);
    if (scannerPrimaryRecommendation) { const primaryMarket=results.find(x=>x.symbol===scannerPrimaryRecommendation.symbol); applyScannerCandidate(primaryMarket, scannerPrimaryRecommendation.candidateIndex); }
    scanResults = results; scanRejections = rejected;
    if (scanStopRequested) { if (!quiet) $('scanStatus').textContent = `Scan interrompu : ${results.length} candidat(s) partiel(s), ${rejected.length} refus. Relance pour reprendre.`; else $('botProgress').textContent = 'Scan automatique interrompu par STOP BOT.'; return; }
    void writeServerJournal('scanner.completed',{scanId:currentScanId,engine:'forex',issuedAt:currentScanIssuedAt,completedAt:Date.now(),accepted:results.length,rejected:rejected.length,rejections:rejected.map(x=>({symbol:x.symbol||null,displayName:x.display_name||null,reason:x.reason})),results:results.map(x=>({symbol:x.symbol,strategyId:x.strategyId,contractType:x.recommendedContractType,durationMinutes:x.durationMinutes,score:x.strategyScore,test:x.research?.test,walkForward:x.walkForward,marketDiagnostics:x.marketDiagnostics,strategyRegimeDiagnostics:x.strategyRegimeDiagnostics,quality:x.quality,quote:x.quote}))},currentScanId);
    if (!quiet) { $('scanStatus').textContent = `Scan terminé : ${results.length} marché(s) retenu(s) sur ${symbols.length} marchés Forex ; ${rejected.length} refus. Le Scanner ne force aucun trade.`; updateRadarCompletion(symbols.length,symbols.length); radarLog(`Scan Forex terminé : ${results.length} configuration(s) retenue(s), ${rejected.length} refus.`,'success'); renderScanResults(); closeScannerRadar(); openReportOverlay(); }
    else { $('botProgress').textContent = results.length ? `Scan terminé : ${results.length} marché(s) retenu(s). Le BOT attend une nouvelle confirmation M15/M5/M1.` : `Aucun marché ne passe les filtres parmi ${symbols.length} paires. Le Bot attend la prochaine clôture M15 avant un nouveau scan.`; }
    if (failures.length) addBotLog(`${failures.length} erreur(s) de données pendant le scan Forex.`);
    if (results.length) addBotLog(`Classement terminé : meilleure configuration ${results[0].display_name} · ${results[0].strategyName} · OOS ${(results[0].research.test.winRate * 100).toFixed(1)} % sur ${results[0].research.test.wins + results[0].research.test.losses} décisions. Résultat directionnel de recherche, pas une garantie de gain.`);
    for (const item of rejected.slice(0, 5)) addBotLog(`${item.display_name} : refusé — ${item.reason}`);
    if (!quiet) toast(results.length ? `Scanner terminé : ${results.length} marché(s) retenu(s) pour surveillance.` : 'Aucun marché Forex ne passe les filtres de recherche ; aucun trade ne sera forcé.');
  } catch (error) { const message = `Scan interrompu : ${error.message}`; if (quiet) { $('botState').textContent = 'Erreur de scan'; $('botProgress').textContent = message; addBotLog(message); } else { $('scanStatus').textContent = message; updateRadarStatus(message); radarLog(message,'error'); closeScannerRadar(); openReportOverlay(); toast(message); } }
  finally { if (scanStopRequested) { closeScannerRadar(); scanResults = []; scanRejections = []; weekendResearchResults = []; $('weekendResearch')?.classList.add('hidden'); selectedSymbols.clear(); if (!quiet) renderScanResults(); } scanBusy = false; updateOpenPositionControls(); if (!botRunning && !openContracts.size) $('botPanel').classList.add('hidden'); }
}
function waitForPublicSocket() {
  return new Promise((resolve, reject) => {
    const started = Date.now();
    const check = () => {
      if (publicSocket?.readyState === WebSocket.OPEN) return resolve();
      if (Date.now() - started > 20000) return reject(new Error('Flux public Deriv indisponible après 20 secondes. Vérifie Internet, puis recharge la page.'));
      window.setTimeout(check, 250);
    }; check();
  });
}
function addBotLog(message) {
  const line = document.createElement('div'); line.className = 'log-line'; line.textContent = `${new Date().toLocaleTimeString()} · ${message}`; $('botLog').prepend(line);
  while ($('botLog').children.length > 25) $('botLog').lastElementChild.remove();
}
function readNumber(id) {
  const raw = $(id)?.value;
  if (raw === '' || raw == null) return null;
  const value = Number(raw);
  return Number.isFinite(value) && value > 0 ? value : null;
}
function readPositiveInteger(id) { const value = readNumber(id); return Number.isInteger(value) ? value : null; }
function currentRiskPolicy() {
  const demo = account && accountKind(account) === 'DÉMO';
  return {
    ...DEFAULT_FOREX_RISK_POLICY,
    executionEnabled: Boolean(demo && $('enableDemoTrading')?.checked),
    demoOnly: true,
    maxStake: readNumber('riskStake'),
    maxLossPerDay: readNumber('riskDailyLoss'),
    maxSessionDrawdown: readNumber('riskDrawdown'),
    maxTradesPerDay: readPositiveInteger('riskDailyTrades'),
    maxConcurrentPositions: 1,
    cooldownAfterLossMinutes: 30,
    martingaleEnabled: false
  };
}
function updateDemoExecutionAvailability() {
  const control = $('enableDemoTrading');
  if (!control) return;
  const demo = account && accountKind(account) === 'DÉMO';
  control.disabled = !demo;
  if (!demo) control.checked = false;
  const tag = $('accountSafety');
  if (tag) tag.textContent = !account ? 'Trading désactivé' : demo ? (control.checked ? 'DÉMO · exécution activée sous limites' : 'DÉMO · ordres verrouillés par défaut') : 'RÉEL · ordres interdits';
  if ($('riskCurrency')) $('riskCurrency').textContent = account?.currency || 'devise du compte';
}
function localDateKey() {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth()+1).padStart(2,'0')}-${String(now.getDate()).padStart(2,'0')}`;
}
function readSessionStats() {
  const key = 'leoGoldX.forex.session.v1';
  let globalUncertain = false;
  try { globalUncertain = localStorage.getItem('leoGoldX.forex.uncertain.v1') === '1'; } catch {}
  try {
    const saved = JSON.parse(localStorage.getItem(key) || 'null');
    if (saved?.date === localDateKey()) return { date: saved.date, trades: Number(saved.trades) || 0, loss: Number(saved.loss) || 0, net: Number(saved.net) || 0, peak: Number(saved.peak) || 0, drawdown: Number(saved.drawdown) || 0, lastLossAt: Number(saved.lastLossAt) || 0, uncertain: globalUncertain || saved.uncertain === true };
  } catch {}
  return { date: localDateKey(), trades: 0, loss: 0, net: 0, peak: 0, drawdown: 0, lastLossAt: 0, uncertain: globalUncertain };
}
function saveSessionStats(stats) {
  try { localStorage.setItem('leoGoldX.forex.session.v1', JSON.stringify(stats)); localStorage.setItem('leoGoldX.forex.uncertain.v1', stats.uncertain === true ? '1' : '0'); } catch {}
  updateRiskSessionStatus();
}
function updateRiskSessionStatus() {
  const button = $('acknowledgePortfolioBtn');
  if (button) button.classList.toggle('hidden', readSessionStats().uncertain !== true);
}
function traderSessionGuard(marketOpen = true) {
  if (!activeTraderSession) return { stopped: true, code: 'SESSION_NOT_ARMED', reason: 'Aucune session du BOT active.' };
  const daily = readSessionStats();
  return evaluateTraderSessionGuard({
    startedAt: activeTraderSession.startedAt, now: Date.now(), trades: activeTraderSession.trades,
    maxTrades: activeTraderSession.maxTrades, maxDurationMs: activeTraderSession.maxDurationMs,
    loss: daily.loss, maxLoss: activeTraderSession.maxLoss, drawdown: Number(activeTraderSession.sessionDrawdown) || 0,
    maxDrawdown: activeTraderSession.maxDrawdown, uncertain: daily.uncertain, marketOpen
  });
}
function stopTraderForSession(result) {
  if (!result?.stopped || activeTraderSession?.status === 'STOPPED') return;
  if (activeTraderSession) { activeTraderSession.status = 'STOPPED'; activeTraderSession.stopCode = result.code; activeTraderSession.stoppedAt = Date.now(); }
  if (traderState !== 'STOPPED' && traderState !== 'BLOCKED') setTraderState('STOPPED', { reasonCode: result.code });
  if (botRunning) emergencyStop({ guardStop: true });
  $('botState').textContent = result.code === 'MARKET_NOT_OPEN' ? 'Marché fermé · session arrêtée' : 'Session terminée';
  $('botProgress').textContent = `${result.code} : ${result.reason} Les contrats déjà ouverts restent suivis. Un nouveau scan et une nouvelle autorisation seront nécessaires.`;
  addBotLog(`SESSION STOPPED [${result.code}] · ${result.reason}`);
  if (!openContracts.size && !executionInProgress && traderState !== 'BLOCKED') finalizeTraderSession(result.code);
  void writeServerJournal('trader.event', { event: 'session.stopped', sessionId: activeTraderSession?.id || null, code: result.code, reason: result.reason, stoppedAt: Date.now() });
}
async function getLiveMarketStatus(symbol) {
  const response = await publicRequest({ active_symbols: 'full' }, 'active_symbols', 12000);
  const rows = extractActiveSymbols(response);
  const item = rows.find(x => String(x?.underlying_symbol || x?.symbol || '') === String(symbol));
  if (!item) return { open: false, reason: 'Symbole absent de active_symbols.' };
  return normalizeMarketTradingStatus(item);
}
function updateOpenPositionControls() {
  const locked = openContracts.size > 0;
  const scanning = scanBusy || (scannerUnifiedReport && !scannerUnifiedComplete);
  if ($('scanBtn')) $('scanBtn').disabled = locked || scanning || botRunning;
  if ($('tradeBtn')) $('tradeBtn').disabled = locked || scanning || selectedSymbols.size === 0 || botRunning;
}
function saveOpenContracts() {
  try { localStorage.setItem('leoGoldX.openContracts.v1', JSON.stringify([...openContracts.values()])); } catch {}
}
function readTradeHistory() { try { const list = JSON.parse(localStorage.getItem('leoGoldX.forex.history.v1') || '[]'); return Array.isArray(list) ? list : []; } catch { return []; } }
function saveTradeHistory(list) { try { localStorage.setItem('leoGoldX.forex.history.v1', JSON.stringify(list.slice(-300))); } catch {} }
function journalEventId(type, key) { return `${type}:${String(key)}:${Date.now()}:${Math.random().toString(36).slice(2,9)}`; }
function readJournalOutbox() { try { const rows=JSON.parse(localStorage.getItem('leoGoldX.journal.outbox.v1')||'[]'); return Array.isArray(rows)?rows:[]; } catch { return []; } }
function saveJournalOutbox(rows) { try { localStorage.setItem('leoGoldX.journal.outbox.v1',JSON.stringify(rows.slice(-1000))); } catch {} }
async function flushJournalOutbox() {
  if(!accountConnected||!account)return false;
  const accountKey=String(account.account_id||account.id||account.loginid||'');
  let rows=readJournalOutbox();
  for(const row of rows){
    if(row.accountKey!==accountKey)continue;
    try { await api('/api/journal',{method:'POST',body:JSON.stringify(row.entry)}); rows=rows.filter(x=>x.entry.eventId!==row.entry.eventId); saveJournalOutbox(rows); }
    catch(error){ addBotLog(`Journal serveur indisponible : ${error.message}. ${rows.length} événement(s) conservé(s) localement.`); return false; }
  }
  return true;
}
async function writeServerJournal(type, payload, key = payload?.contractId || 'event') {
  const accountKey=String(account?.account_id||account?.id||account?.loginid||'');
  const entry={eventId:journalEventId(type,key),type,at:Date.now(),payload};
  if(!accountKey){ const rows=readJournalOutbox();rows.push({accountKey:'',entry});saveJournalOutbox(rows);return false; }
  const rows=readJournalOutbox();rows.push({accountKey,entry});saveJournalOutbox(rows);
  journalWriteChain=journalWriteChain.then(async()=>{
    if(!accountConnected)return false;
    try { await api('/api/journal',{method:'POST',body:JSON.stringify(entry)}); const pending=readJournalOutbox().filter(x=>x.entry.eventId!==entry.eventId);saveJournalOutbox(pending);return true; }
    catch(error){ addBotLog(`Journal serveur indisponible : ${error.message}. Événement conservé dans la file locale.`);return false; }
  });
  return journalWriteChain;
}
function setTraderState(next, details = {}) {
  const previous = traderState;
  const result = transitionTraderState(previous, next);
  if (!result.valid) {
    traderState = 'BLOCKED';
    addBotLog(`STATE_MACHINE_BLOCKED · ${result.reason}`);
    void writeServerJournal('trader.event', { event: 'state.transition.rejected', sessionId: activeTraderSession?.id || null, from: previous, requested: next, reason: result.reason, at: Date.now() });
    botRunning = false; stopRequestedByUser = true; botRunId++;
    return false;
  }
  traderState = result.state;
  journalTraderEvent('state.transition', { from: previous, to: next, ...details });
  return true;
}
function journalTraderEvent(event, details = {}) {
  const sessionId = activeTraderSession?.id || details.sessionId || null;
  void writeServerJournal('trader.event', { event, sessionId, at: Date.now(), ...details });
}
function finalizeTraderSession(reason = 'SESSION_COMPLETED') {
  if (!activeTraderSession || activeTraderSession.finalizedAt || openContracts.size || executionInProgress || traderState === 'BLOCKED') return;
  activeTraderSession.finalizedAt = Date.now();
  if (activeTraderSession.status !== 'STOPPED') activeTraderSession.status = 'SETTLED';
  if (traderState === 'SETTLED') setTraderState('STOPPED', { reason: 'SESSION_COMPLETED' });
  activeTraderSession.endReason = reason;
  const sessionNet = readSessionStats().net - Number(activeTraderSession.sessionStartNet || 0);
  const summary = { engine: activeTraderSession.engine, symbol: activeTraderSession.symbol, sessionId: activeTraderSession.id, startedAt: activeTraderSession.startedAt, endedAt: activeTraderSession.finalizedAt, durationMs: activeTraderSession.finalizedAt - activeTraderSession.startedAt, trades: activeTraderSession.trades, maxTrades: activeTraderSession.maxTrades, sessionNet, endReason: reason, status: activeTraderSession.status };
  // No automatic manual scan after a session: the user must explicitly request it.
  journalTraderEvent('session.completed', summary);
  $('botPanel')?.classList.remove('hidden'); $('botState').textContent = 'SESSION TERMINÉE'; $('botState').classList.remove('active');
  if(botSessionElapsedTimer){window.clearInterval(botSessionElapsedTimer);botSessionElapsedTimer=null;}
  const elapsedSeconds=Math.floor(summary.durationMs/1000);if($('botElapsed'))$('botElapsed').textContent=`${String(Math.floor(elapsedSeconds/3600)).padStart(2,'0')}:${String(Math.floor(elapsedSeconds%3600/60)).padStart(2,'0')}:${String(elapsedSeconds%60).padStart(2,'0')}`;
  $('botProgress').textContent = `SESSION TERMINÉE · ${summary.trades} contrat(s) réglé(s) · résultat ${sessionNet.toFixed(2)} ${account?.currency || ''} · ${reason}.`;
  $('botMonitorOverlay')?.classList.remove('hidden');
  addBotLog(`RÉSUMÉ SESSION ${summary.sessionId} · ${summary.trades}/${summary.maxTrades} trade(s) · résultat ${sessionNet.toFixed(2)} ${account?.currency || ''} · ${Math.round(summary.durationMs / 60000)} min · ${reason}.`);
  addBotLog('Fin de session confirmée. Le Global Scanner reprend automatiquement ses recherches en arrière-plan ; le Scanner manuel attendra un nouveau clic utilisateur.');
  if (!openContracts.size) void releaseEngineLease().finally(()=>startGlobalResearchSession());
}
async function restoreServerJournal() {
  if (!accountConnected || !account) return;
  try {
    await flushJournalOutbox();
    const response = await api('/api/journal');
    lastJournalAnalytics=aggregateJournal(response.entries||[]);
    const history = readTradeHistory();
    const serverOpen = new Map();
    for (const event of response.entries || []) {
      const payload = event.payload || {};
      if (event.type === 'trade.opened' && payload.contractId) {
        if (!history.some(x => String(x.contractId) === String(payload.contractId))) history.push({ ...payload, status: 'OPEN', closedAt: null, profit: null, serverJournal: true });
        serverOpen.set(String(payload.contractId), payload);
      }
      if (event.type === 'trade.closed' && payload.contractId) {
        const row = history.find(x => String(x.contractId) === String(payload.contractId));
        if (row) { row.status = payload.status || 'CLOSED'; row.closedAt = payload.closedAt || event.at; row.profit = Number.isFinite(Number(payload.profit)) ? Number(payload.profit) : null; row.serverJournal = true; }
        serverOpen.delete(String(payload.contractId));
      }
    }
    // GET /api/journal est déjà partitionné côté serveur par le compte sélectionné.
    for (const [contractId, payload] of serverOpen) {
      if (!openContracts.has(contractId)) openContracts.set(contractId, { ...payload, closed:false, restoredFromServerJournal:true });
      if (!openContractSubscriptions.has(contractId)) subscribeOpenContract(contractId);
    }
    saveOpenContracts(); saveTradeHistory(history); updateOpenPositionControls();
    addBotLog(`Journal serveur synchronisé : ${response.entries?.length || 0} événement(s) · ${lastJournalAnalytics.sessions.length} session(s) · ${lastJournalAnalytics.configurations.length} configuration(s) analysée(s).`);
  } catch (error) { addBotLog(`Lecture du journal serveur impossible : ${error.message}. Historique local conservé.`); }
}
function recordTradeOpened(entry) {
  const list = readTradeHistory();
  if (!list.some(row => String(row.contractId) === String(entry.contractId))) list.push({ ...entry, status: 'OPEN', closedAt: null, profit: null });
  saveTradeHistory(list);
  void writeServerJournal('trade.opened', { ...entry, status: 'OPEN', closedAt: null, profit: null }, entry.contractId);
}
function recordTradeClosed(contractId, profit, status) {
  const list=readTradeHistory();const item=list.find(row=>String(row.contractId)===String(contractId));
  if(item){item.status=status||'CLOSED';item.closedAt=Date.now();item.profit=Number.isFinite(profit)?profit:null;}
  saveTradeHistory(list);
  void writeServerJournal('trade.closed',{engine:item?.engine||'forex',contractId:String(contractId),status:status||'CLOSED',closedAt:Date.now(),profit:Number.isFinite(profit)?profit:null,currency:account?.currency||null},contractId);
}
function restorePersistedOpenContracts() {
  if (!accountConnected || !account) return;
  try {
    const saved = JSON.parse(localStorage.getItem('leoGoldX.openContracts.v1') || '[]');
    for (const item of saved) {
      if (item?.accountId === String(account.account_id || account.id || account.loginid) && item.contractId) {
        openContracts.set(String(item.contractId), item);
        if (!openContractSubscriptions.has(String(item.contractId))) subscribeOpenContract(String(item.contractId));
      }
    }
  } catch {}
  if ($('botOpenCount')) $('botOpenCount').textContent = String(openContracts.size); if($('botTradesDone'))$('botTradesDone').textContent=String(activeTraderSession?.trades||0);
}
function stopMarketWatchAfterTrade() {
  botRunning = false;
  botRunId++;
  syntheticFeedReady.clear();syntheticTickBuffers.clear();
  const ids = [...new Set(botSubscriptionIds)]; botSubscriptionIds = [];
  if (publicSocket?.readyState === WebSocket.OPEN) for (const id of ids) publicSocket.send(JSON.stringify({ forget: id }));
  syntheticFeedReady.clear();syntheticTickBuffers.clear();
  // Keep the exact ticket/configuration in memory until settlement; a session must not silently rescan or switch markets.
  $('botState').textContent = openContracts.size ? 'Contrat ouvert · suivi actif' : 'Cycle en règlement';
  $('botState').classList.toggle('active', openContracts.size > 0);
  $('botProgress').textContent = openContracts.size ? 'Aucune nouvelle entrée avant règlement. Le ticket reste verrouillé et le contrat ouvert continue d’être suivi.' : 'En attente du règlement du contrat.';
  updateOpenPositionControls();
}
function handleOpenContractMessage(message) {
  const contract = message?.proposal_open_contract || message?.data?.proposal_open_contract;
  if (!contract) return;
  const settlement = normalizeSettlement(contract);
  if (!settlement.valid) { addBotLog(`Mise à jour de contrat ignorée : ${settlement.reason}.`); return; }
  const id = settlement.contractId;
  if (!openContracts.has(id)) return;
  if (message.subscription?.id) openContractSubscriptions.set(id, message.subscription.id);
  const stored = openContracts.get(id);
  if (!settlement.closed || stored.closed) return;
  stored.closed = true;
  if (traderState === 'OPEN') setTraderState('SETTLED', { contractId: id });
  const profit = settlement.profit;
  const stats = readSessionStats();
  if (settlement.accountingCertain && Number.isFinite(profit)) {
    stats.net += profit;
    if (profit < 0) { stats.loss += Math.abs(profit); stats.lastLossAt = Date.now(); }
    stats.peak = Math.max(stats.peak, stats.net);
    stats.drawdown = Math.max(stats.drawdown, stats.peak - stats.net);
    if (activeTraderSession) {
      const sessionMetrics = calculateSessionRiskMetrics(stats.net - activeTraderSession.sessionStartNet, activeTraderSession.sessionPeakNet);
      if (!sessionMetrics.valid) { stats.uncertain = true; addBotLog('Drawdown de session non calculable : nouvelles entrées bloquées.'); }
      else { activeTraderSession.sessionPeakNet = sessionMetrics.peakNet; activeTraderSession.sessionDrawdown = sessionMetrics.drawdown; }
    }
    saveSessionStats(stats);
  } else { stats.uncertain = true; saveSessionStats(stats); addBotLog(`Contrat ${id} : résultat financier non confirmé ; nouvelles entrées bloquées.`); }
  recordTradeClosed(id, profit, settlement.status.toUpperCase());
  journalTraderEvent('contract.settled', { contractId: id, status: settlement.status.toUpperCase(), profit: Number.isFinite(profit) ? profit : null, currency: account?.currency || null, accountingCertain: settlement.accountingCertain });
  addBotLog(`Contrat ${id} clôturé par Deriv · résultat ${Number.isFinite(profit) ? profit.toFixed(2) : 'indisponible'} ${account?.currency || ''}.`);
  openContracts.delete(id); saveOpenContracts();
  const subId = openContractSubscriptions.get(id); openContractSubscriptions.delete(id);
  if (subId && accountSocket?.readyState === WebSocket.OPEN) accountSocket.send(JSON.stringify({ forget: subId }));
  if ($('botOpenCount')) $('botOpenCount').textContent = String(openContracts.size); if($('botTradesDone'))$('botTradesDone').textContent=String(activeTraderSession?.trades||0);
  $('botState').textContent = openContracts.size ? `${openContracts.size} contrat(s) encore ouvert(s)` : 'Contrat clôturé';
  if (!openContracts.size) {
    const finalReason = activeTraderSession?.stopCode || 'CONTRACT_SETTLED';
    if (executionInProgress) window.setTimeout(() => finalizeTraderSession(finalReason), 800);
    else finalizeTraderSession(finalReason);
    if(!activeTraderSession&&!botRunning&&!executionInProgress)void startGlobalResearchSession();
  }
}
async function subscribeOpenContract(contractId) {
  if (!accountSocket || accountSocket.readyState !== WebSocket.OPEN) return;
  try {
    const response = await wsRequest(accountSocket, { proposal_open_contract: 1, contract_id: Number(contractId), subscribe: 1 }, 'proposal_open_contract', 15000);
    if (response.subscription?.id) {
      if (openContracts.has(String(contractId))) openContractSubscriptions.set(String(contractId), response.subscription.id);
      else if (accountSocket?.readyState === WebSocket.OPEN) accountSocket.send(JSON.stringify({ forget: response.subscription.id }));
    }
  } catch (error) { addBotLog(`Suivi du contrat ${contractId} : ${error.message}. La position reste ouverte chez Deriv ; nouvelle tentative dans 10 secondes.`); window.setTimeout(() => { if (openContracts.has(String(contractId)) && accountConnected) subscribeOpenContract(String(contractId)); }, 10000); }
}
async function getOpenPortfolioCount() {
  const response = await wsRequest(accountSocket, { portfolio: 1 }, 'portfolio', 12000);
  const portfolio = response?.portfolio || response?.data?.portfolio || response?.result?.portfolio;
  const contracts = portfolio?.contracts;
  if (!Array.isArray(contracts)) throw new Error('Impossible de vérifier le portefeuille Deriv ; ordre bloqué par sécurité.');
  return contracts.length;
}

function forgetProposalSubscription(subscriptionId) {
  if (!subscriptionId) return;
  activeProposalStreams.delete(String(subscriptionId));
  if (accountSocket?.readyState === WebSocket.OPEN) accountSocket.send(JSON.stringify({ forget: subscriptionId }));
}
async function waitForAuthenticatedAccount(timeoutMs = 20000) {
  const started = Date.now();
  while (Date.now() - started < timeoutMs) {
    if (accountConnected && accountSocket?.readyState === WebSocket.OPEN) return true;
    await wait(500);
  }
  return false;
}
async function reconcileUncertainBuy(context) {
  if (!await waitForAuthenticatedAccount()) return { status: 'UNRESOLVED', reason: 'Connexion authentifiée indisponible pour vérifier le relevé.' };
  for (let attempt = 0; attempt < 2; attempt++) {
    if (attempt) await wait(1200);
    const nowSec = Math.floor(Date.now() / 1000);
    try {
      const response = await wsRequest(accountSocket, {
        statement: 1, action_type: 'buy', date_from: Math.max(0, context.buySentAtSec - 10),
        date_to: nowSec + 10, description: 1, limit: 100
      }, 'statement', 15000);
      const statement = response?.statement || response?.data?.statement;
      const result = matchUncertainBuyTransaction(statement?.transactions, {
        stake: context.stake, buySentAtSec: context.buySentAtSec, nowSec,
        appId: derivAppId, symbol: context.symbol, displayName: context.displayName, direction: context.direction, contractType: context.contractType
      });
      if (result.status === 'FOUND') return result;
      if (result.status !== 'NOT_FOUND') return { ...result, status: 'UNRESOLVED' };
    } catch (error) { return { status: 'UNRESOLVED', reason: error.message }; }
  }
  return { status: 'NOT_FOUND' };
}
function registerRecoveredBuy(transaction, context) {
  if (traderState === 'BUYING') setTraderState('UNCERTAIN', { recoveredBuyLookup: true });
  if (traderState === 'UNCERTAIN') setTraderState('OPEN', { recovered: true });
  const contractId = String(transaction.contract_id);
  const entry = {
    engine: 'forex', accountType: accountKind(account), demoOnly: true, contractId, accountId: String(account.account_id || account.id || account.loginid),
    symbol: context.symbol, direction: context.direction, contractType: context.contractType, barrier: context.barrier || null, barrierMultiple: context.barrierMultiple ?? null, stake: context.stake,
    payout: context.payout, payoutMultiplier: context.payoutMultiplier, durationMinutes: context.durationMinutes,
    strategyId: context.strategyId, strategyName: context.strategyName,
    openedAt: Number(transaction.transaction_time) * 1000, closed: false, mode: activeTraderMode, recoveredFromStatement: true
  };
  openContracts.set(contractId, entry); saveOpenContracts(); updateOpenPositionControls(); recordTradeOpened(entry);
  const stats = readSessionStats(); stats.trades += 1; saveSessionStats(stats);
  if (activeTraderSession) activeTraderSession.trades += 1;
  if ($('botOpenCount')) $('botOpenCount').textContent = String(openContracts.size); if($('botTradesDone'))$('botTradesDone').textContent=String(activeTraderSession?.trades||0);
  stopMarketWatchAfterTrade();
  addBotLog(`Achat retrouvé dans le relevé Deriv · contrat ${contractId} · ${context.displayName} ${context.direction}.`);
  subscribeOpenContract(contractId);
}
function haltForUnresolvedBuy(reason) {
  if (traderState === 'BUYING') setTraderState('UNCERTAIN', { reason });
  if (traderState === 'UNCERTAIN') setTraderState('BLOCKED', { reason });
  const stats = readSessionStats(); stats.uncertain = true; saveSessionStats(stats);
  stopRequestedByUser = true; botRunning = false; botRunId++;
  const ids = [...new Set(botSubscriptionIds)]; botSubscriptionIds = [];
  if (publicSocket?.readyState === WebSocket.OPEN) for (const id of ids) publicSocket.send(JSON.stringify({ forget: id }));
  traderMarkets = []; $('botState').textContent = 'Vérification du relevé requise'; $('botState').classList.remove('active');
  $('botProgress').textContent = `Achat incertain : ${reason}. Bot arrêté pour éviter un doublon. Vérifie le relevé Deriv avant d’autoriser de nouvelles entrées.`;
  $('scanBtn').disabled = false; $('tradeBtn').disabled = selectedSymbols.size === 0;
}

async function executeForexCandidate(market, signal, research, serverTime, runId) {
  if (executionInProgress) return false;
  const sessionGuard = traderSessionGuard(market.exchange_is_open === true);
  if (sessionGuard.stopped) { stopTraderForSession(sessionGuard); return false; }
  if (!botRunning || runId !== botRunId || stopRequestedByUser) return false;
  const selectedStrategy = FOREX_STRATEGIES.find(strategy => strategy.id === (market.strategyId || signal.strategyId));
  if (!selectedStrategy) {
    addBotLog(`${market.display_name} · signal ${signal.direction} refusé : stratégie absente de la bibliothèque Forex.`);
    return false;
  }
  const policy = traderConfig?.risk?.policy || currentRiskPolicy();
  if (!policy.executionEnabled) {
    addBotLog(`${market.display_name} · candidat ${signal.direction} non exécuté : exécution Démo désactivée.`);
    return false;
  }
  if (accountKind(account) !== 'DÉMO') { addBotLog('Ordre refusé : le compte Réel est toujours interdit.'); return false; }
  if (!Number.isFinite(policy.maxStake) || policy.maxStake <= 0) { addBotLog('Ordre refusé : mise Démo invalide. Les plafonds quotidiens et le drawdown restent facultatifs lorsqu’ils ne sont pas renseignés.'); return false; }
  if (!accountConnected || !accountSocket || accountSocket.readyState !== WebSocket.OPEN) { addBotLog('Ordre refusé : connexion authentifiée au compte indisponible.'); return false; }
  const ageSeconds = serverTime - (signal.diagnostics.candleEpoch + 60);
  if (ageSeconds < 0 || ageSeconds > 30) { addBotLog('Ordre refusé : signal M1 trop ancien.'); return false; }
  const session = readSessionStats();
  const cooldownActive = session.lastLossAt > 0 && Date.now() - session.lastLossAt < policy.cooldownAfterLossMinutes * 60000;
  if (cooldownActive) { addBotLog('Ordre refusé : pause de 30 minutes après une perte encore active.'); return false; }
  executionInProgress = true;
  let buyRequestSent = false, buyRequestSentAt = 0, proposalRequestSentAt = 0, proposalRequestLatencyMs = null, buyResponseLatencyMs = null, proposalSubscriptionId = null, proposal = null, selectedDuration = null, economics = null, selectedContractType = null, currentBarrier = null;
  try {
    const [m1, m5, m15] = await Promise.all([
      fetchClosedCandles(market.symbol, 60, serverTime, 5000, true, 20000),
      fetchClosedCandles(market.symbol, 300, serverTime, 5000, true, 5000),
      fetchClosedCandles(market.symbol, 900, serverTime, 2500, true, 2500)
    ]);
    if (!botRunning || runId !== botRunId || stopRequestedByUser) return false;
    const series = { m15, m5, m1 };
    assertFreshForexHistory(m1,serverTime,market.symbol);
    const freshSignal = evaluateForexStrategy(market.strategyId || market.strategy?.id || signal.strategyId, series, { lastCandlesClosed: true });
    if (freshSignal.status !== 'CANDIDATE_SIGNAL' || freshSignal.direction !== signal.direction || freshSignal.diagnostics.candleEpoch !== signal.diagnostics.candleEpoch) { addBotLog(`${market.display_name} · ordre refusé : le signal a changé ou la bougie M1 a avancé depuis sa détection.`); return false; }
    const executionRegime = analyzeForexRegime(m15);
    const regimeShift = detectRegimeChange(m15);
    const invalidation = evaluateStrategyInvalidation({ engine: 'forex', strategyId: freshSignal.strategyId, signal: freshSignal,
      regime: executionRegime.regime, regimeChanged: regimeShift.changed === true,
      signalAgeMs: Math.max(0, Date.now() - (Number(freshSignal.diagnostics.candleEpoch) + 60) * 1000),
      maxSignalAgeMs: 30000, features: executionRegime.features || {} });
    if (!invalidation.valid) { addBotLog(`${market.display_name} · ordre invalidé avant proposition : ${invalidation.code} — ${invalidation.reason}`); journalTraderEvent('strategy.invalidated', { symbol: market.symbol, strategyId: freshSignal.strategyId, code: invalidation.code, reason: invalidation.reason, regime: executionRegime.regime, regimeShift: regimeShift.features || null }); return false; }
    selectedContractType = String(market.recommendedContractType || market.contracts?.[0]?.contract_type || '').toUpperCase();
    if (freshSignal.direction !== market.recommendedDirection || !market.contracts?.some(contract => String(contract.contract_type || '').toUpperCase() === selectedContractType)) { addBotLog(`${market.display_name} · ordre refusé : le sens du nouveau signal ou le contrat exact diffère de la configuration retenue par le Scanner.`); return false; }
    selectedDuration = Number(market.durationMinutes);
    if (!Number.isInteger(selectedDuration) || ![1, 3, 5, 15].includes(selectedDuration)) { addBotLog(`${market.display_name} · ordre refusé : durée du Scanner absente ou invalide.`); return false; }
    const selectedResearch = runForexContractBacktest(series, { strategyId: market.strategyId || market.strategy?.id || signal.strategyId, contractType: selectedContractType, direction: freshSignal.direction, durationMinutes: selectedDuration, barrierMultiple: market.barrierMultiple, pipSize: market.pip_size, minimumTrainSignals: 30, minimumTestSignals: 30 });
    if (selectedResearch.status !== 'RESEARCH_RESULT' || selectedResearch.test.signals < 30 || selectedResearch.train.netUnits <= 0 || selectedResearch.test.netUnits <= 0) { addBotLog(`${market.display_name} · ordre refusé : le règlement OOS exact de ${selectedContractType} n'est plus positif/suffisant.`); return false; }
    const liveWalkForward=runForexWalkForwardValidation(series,[selectedContractType],{strategyId:market.strategyId||market.strategy?.id||signal.strategyId,pipSize:market.pip_size,folds:3,initialTrainFraction:0.55,durations:[selectedDuration],barrierMultiples:['HIGHER','LOWER','ONETOUCH','NOTOUCH'].includes(selectedContractType)?[market.barrierMultiple||0.5]:[0.5],minimumTrainSignals:30,minimumFoldSignals:30,minimumValidatedFolds:3});
    const robustness = assessWalkForwardRobustness((liveWalkForward.folds || []).map(fold => ({ outOfSample: fold.selectedOnPastOnly === true,
      signals: Number(fold.test?.signals) || 0, netUnits: Number(fold.test?.netUnits) || 0,
      expectancyPerStake: Number(fold.test?.signals) > 0 ? Number(fold.test?.netUnits || 0) / Number(fold.test.signals) : 0 })), { minimumFolds: 3, minimumTradesPerFold: 30 });
    const requiredConsensus=`${selectedContractType}|${selectedDuration}|${freshSignal.direction}`;
    if(!liveWalkForward.validated || !robustness.passed || liveWalkForward.consensusConfiguration?.signature!==requiredConsensus){ addBotLog(`${market.display_name} · ordre refusé : walk-forward/robustesse exacte absente (${liveWalkForward.validatedFolds}/${liveWalkForward.foldCount}, folds positifs ${robustness.positiveFolds}, consensus ${liveWalkForward.consensusConfiguration?.signature||'absent'}).`); return false; }
    selectedResearch.test = { ...selectedResearch.test, netDirectionalUnits: selectedResearch.test.netUnits };
    currentBarrier = ['HIGHER','LOWER','ONETOUCH','NOTOUCH'].includes(selectedContractType)
      ? buildForexRelativeBarrier({ contractType: selectedContractType, direction: freshSignal.direction, atrValue: calculateForexAtr14(m5), multiple: market.barrierMultiple, pipSize: market.pip_size })
      : null;
    if (['HIGHER','LOWER','ONETOUCH','NOTOUCH'].includes(selectedContractType) && !currentBarrier) { addBotLog(`${market.display_name} · ordre refusé : barrière relative non calculable sur les données fraîches.`); return false; }
    const liveStatus = await getLiveMarketStatus(market.symbol);
    if (!liveStatus.open) { stopTraderForSession({ stopped: true, code: 'MARKET_NOT_OPEN', reason: liveStatus.reason }); return false; }
    const liveContractsResponse = await publicRequest({ contracts_for: market.symbol }, 'contracts_for', 12000);
    const liveContractTypes = (extractContracts(liveContractsResponse) || []).map(x => String(x?.contract_type || '').toUpperCase());
    if (!liveContractTypes.includes(selectedContractType)) { addBotLog(`${market.display_name} · OPTION_NOT_ALLOWED : ${selectedContractType} absent de contracts_for au moment de l’achat.`); return false; }
    const beforeProposalGuard = traderSessionGuard(true);
    if (beforeProposalGuard.stopped) { stopTraderForSession(beforeProposalGuard); return false; }
    const portfolioOpenCount = await getOpenPortfolioCount();
    if (!botRunning || runId !== botRunId || stopRequestedByUser) return false;
    setTraderState('QUOTING', { symbol: market.symbol, contractType: selectedContractType, durationMinutes: selectedDuration });
    try {
      const request = buildForexProposalRequest({ symbol: market.symbol, direction: signal.direction, contractType: selectedContractType, barrier: currentBarrier, stake: policy.maxStake, currency: account.currency, duration: selectedDuration, durationUnit: 'm' });
      proposalRequestSentAt = Date.now();
      const proposalResponse = await wsRequest(accountSocket, request, 'proposal', 15000);
      proposalSubscriptionId = proposalResponse.subscription?.id || proposalResponse.data?.subscription?.id || null;
      proposal = extractProposal(proposalResponse);
      if (proposal) proposalRequestLatencyMs = proposal.receivedAt - proposalRequestSentAt;
      if (proposalSubscriptionId && proposal) activeProposalStreams.set(String(proposalSubscriptionId), { latest: proposal });
      if (!proposal) { addBotLog(`${market.display_name} · proposition non exploitable : Deriv n’a pas fourni un ID de proposition streamé valide.`); return false; }
    } catch (error) { addBotLog(`${market.display_name} · proposition ${selectedDuration}m refusée par Deriv : ${error.message}`); return false; }
    if (!botRunning || runId !== botRunId || stopRequestedByUser) return false;
    await wait(250);
    proposal = activeProposalStreams.get(String(proposalSubscriptionId))?.latest || proposal;
    if (!proposal?.receivedAt || Date.now() - proposal.receivedAt > quoteMaxAgeMs()) { addBotLog(`${market.display_name} · STALE_QUOTE : proposition au-delà de l’âge maximal configuré.`); return false; }
    economics = evaluateForexProposalEconomics(proposal, {test:{wins:liveWalkForward.aggregate.wins,losses:liveWalkForward.aggregate.losses}}, policy.maxStake, null, stakeTolerancePct());
    if (!economics.approved) { addBotLog(`${market.display_name} · payout ${selectedDuration}m refusé : ${economics.reason}`); journalTraderEvent('proposal.rejected', { symbol: market.symbol, contractType: selectedContractType, reasonCode: 'PROPOSAL_ECONOMICS_REJECTED', reason: economics.reason }); return false; }
    setTraderState('RISK_CHECK', { symbol: market.symbol, contractType: selectedContractType, durationMinutes: selectedDuration });
    journalTraderEvent('proposal.accepted', { symbol: market.symbol, contractType: selectedContractType, durationMinutes: selectedDuration, askPrice: proposal.askPrice, payout: proposal.payout, spotTime: proposal.spotTime, receivedAt: proposal.receivedAt });
    const latestTimeResponse = await publicRequest({ time: 1 }, 'time', 10000);
    const latestServerTime = Number(latestTimeResponse.time ?? latestTimeResponse.data?.time);
    syncDerivClock(latestServerTime);
    const latestAge = latestServerTime - (signal.diagnostics.candleEpoch + 60);
    if (!Number.isFinite(latestAge) || latestAge < 0 || latestAge > 30) { addBotLog(`${market.display_name} · ordre refusé : signal devenu trop ancien avant achat.`); return false; }
    if (!botRunning || runId !== botRunId || stopRequestedByUser) return false;
    proposal = activeProposalStreams.get(String(proposalSubscriptionId))?.latest || proposal;
    if (!proposal?.receivedAt || Date.now() - proposal.receivedAt > quoteMaxAgeMs()) { addBotLog(`${market.display_name} · STALE_QUOTE : dernière proposition périmée selon le seuil configuré, achat annulé.`); return false; }
    economics = evaluateForexProposalEconomics(proposal, {test:{wins:liveWalkForward.aggregate.wins,losses:liveWalkForward.aggregate.losses}}, policy.maxStake, null, stakeTolerancePct());
    if (!economics.approved) { addBotLog(`${market.display_name} · dernière cotation refusée : ${economics.reason}`); return false; }
    const finalMarketStatus = await getLiveMarketStatus(market.symbol);
    if (!finalMarketStatus.open) { stopTraderForSession({ stopped: true, code: 'MARKET_NOT_OPEN', reason: finalMarketStatus.reason }); return false; }
    const finalSessionGuard = traderSessionGuard(true);
    if (finalSessionGuard.stopped) { stopTraderForSession(finalSessionGuard); return false; }
    const risk = evaluateForexRisk({
      accountType: accountKind(account), stake: policy.maxStake, openPositions: Math.max(openContracts.size, portfolioOpenCount),
      tradesToday: session.trades, lossToday: session.loss, sessionDrawdown: Number(activeTraderSession?.sessionDrawdown) || 0,
      cooldownActive, marketOpen: market.exchange_is_open === true, signalFresh: true, proposalValid: true, accountingCertain: session.uncertain !== true
    }, policy);
    if (!risk.approved) { addBotLog(`${market.display_name} · RiskEngine : ${risk.reason}`); return false; }
    if (!botRunning || runId !== botRunId || stopRequestedByUser) return false;
    setTraderState('BUYING', { symbol: market.symbol, contractType: selectedContractType, stake: policy.maxStake });
    journalTraderEvent('buy.requested', { symbol: market.symbol, contractType: selectedContractType, durationMinutes: selectedDuration, stake: proposal.askPrice, proposalId: proposal.id, signalDirection: signal.direction });
    buyRequestSent = true;
    buyRequestSentAt = Date.now();
    const buyResponse = await wsRequest(accountSocket, { buy: proposal.id, price: policy.maxStake }, 'buy', 15000);
    buyResponseLatencyMs = Date.now() - buyRequestSentAt;
    const bought = extractBuyConfirmation(buyResponse);
    const contractId = bought.contractId;
    if (!contractId) throw new Error('Réponse d’achat reçue sans identifiant de contrat : résultat à réconcilier dans le portefeuille Deriv.');
    buyRequestSent = false;
    forgetProposalSubscription(proposalSubscriptionId); proposalSubscriptionId = null;
    const entry = {
      engine: 'forex', accountType: accountKind(account), demoOnly: true, contractId: String(contractId), accountId: String(account.account_id || account.id || account.loginid),
      symbol: market.symbol, direction: signal.direction, contractType: selectedContractType, barrier: currentBarrier, barrierMultiple: market.barrierMultiple ?? null, stake: proposal.askPrice,
      payout: proposal.payout, payoutMultiplier: economics.payoutMultiplier, durationMinutes: selectedDuration, strategyId: signal.strategyId, strategyName: FOREX_STRATEGIES.find(item => item.id === signal.strategyId)?.name || signal.strategyId, openedAt: Date.now(), closed: false, mode: activeTraderMode,
      sessionId: activeTraderSession?.id || null, validityLabel: selectedStrategy.status === 'VALIDATED' ? 'VALIDÉ' : 'NON VALIDÉ',
      signalAt: Number(signal.diagnostics?.candleEpoch || 0) * 1000 + 60000, proposalAt: proposal.receivedAt + derivClockOffsetMs, buySentAt: buyRequestSentAt + derivClockOffsetMs, buyConfirmedAt: Date.now() + derivClockOffsetMs,
      latencySignalToProposalMs: proposal.receivedAt + derivClockOffsetMs - (Number(signal.diagnostics?.candleEpoch || 0) * 1000 + 60000), latencyProposalToBuyMs: buyRequestSentAt - proposal.receivedAt, latencyProposalRequestMs: proposalRequestLatencyMs, latencyBuyAckMs: buyResponseLatencyMs
    };
    openContracts.set(String(contractId), entry); saveOpenContracts(); updateOpenPositionControls(); recordTradeOpened(entry);
    session.trades += 1; saveSessionStats(session);
    if (activeTraderSession) activeTraderSession.trades += 1;
    setTraderState('OPEN', { contractId: String(contractId), symbol: market.symbol });
    journalTraderEvent('buy.confirmed', { contractId: String(contractId), symbol: market.symbol, contractType: selectedContractType, stake: proposal.askPrice, payout: proposal.payout, latencySignalToProposalMs: entry.latencySignalToProposalMs, latencyProposalToBuyMs: entry.latencyProposalToBuyMs, latencyProposalRequestMs: entry.latencyProposalRequestMs, latencyBuyAckMs: entry.latencyBuyAckMs, validityLabel: entry.validityLabel });
    if ($('botOpenCount')) $('botOpenCount').textContent = String(openContracts.size); if($('botTradesDone'))$('botTradesDone').textContent=String(activeTraderSession?.trades||0);
    stopMarketWatchAfterTrade();
    addBotLog(`ACHAT DÉMO CONFIRMÉ par Deriv · ${market.display_name} ${signal.direction} · durée ${selectedDuration} min · contrat ${contractId} · mise ${proposal.askPrice} ${account.currency} · payout ${proposal.payout} (${economics.payoutMultiplier.toFixed(2)}x) · borne de réussite ${(economics.lowerProbability * 100).toFixed(1)} %.`);
    $('botProgress').textContent = `Contrat ${contractId} ouvert. Le Bot n'ouvrira aucune autre position avant sa clôture.`;
    await subscribeOpenContract(String(contractId));
    return true;
  } catch (error) {
    addBotLog(`${market.display_name} · exécution refusée/échouée : ${error.message}`);
    journalTraderEvent('execution.error', { symbol: market.symbol, contractType: selectedContractType, reasonCode: buyRequestSent ? 'BUY_RESPONSE_UNCERTAIN' : 'EXECUTION_REJECTED', reason: error.message, buyRequestSent, at: Date.now() });
    if (buyRequestSent && error.apiError === true) {
      buyRequestSent = false;
      if (traderState === 'BUYING') setTraderState('WATCHING', { reason: 'Deriv a explicitement refusé l’achat.' });
      addBotLog(`Deriv a explicitement refusé l’achat (${error.apiCode || 'erreur API'}) : aucun contrat n’a été créé.`);
      return false;
    }
    if (buyRequestSent) {
      const context = { buySentAtSec: Math.floor(buyRequestSentAt / 1000), stake: policy.maxStake, symbol: market.symbol, displayName: market.display_name, direction: signal.direction, contractType: selectedContractType || market.recommendedContractType || market.contracts?.[0]?.contract_type, barrier: currentBarrier || market.recommendedBarrier || null, barrierMultiple: market.barrierMultiple ?? null };
      const reconciliation = await reconcileUncertainBuy(context);
      if (reconciliation.status === 'FOUND') {
        buyRequestSent = false;
        const recoveredContext = { ...context, barrier: currentBarrier, payout: proposal?.payout, payoutMultiplier: proposal ? proposal.payout / proposal.askPrice : null, durationMinutes: selectedDuration, strategyId: signal.strategyId, strategyName: FOREX_STRATEGIES.find(item => item.id === signal.strategyId)?.name || signal.strategyId };
        registerRecoveredBuy(reconciliation.transaction, recoveredContext);
        return true;
      }
      if (reconciliation.status === 'NOT_FOUND') {
        buyRequestSent = false;
        if (traderState === 'BUYING') { setTraderState('UNCERTAIN', { reason: 'Aucun achat trouvé dans le relevé.' }); setTraderState('WATCHING', { reconciledNotFound: true }); }
        addBotLog('Réconciliation du relevé Deriv : aucun achat correspondant trouvé ; aucun doublon ne sera envoyé.');
        return false;
      }
      haltForUnresolvedBuy(reconciliation.reason || reconciliation.status || 'relevé ambigu');
    }
    return false;
  } finally { forgetProposalSubscription(proposalSubscriptionId); executionInProgress = false; if (botRunning && ['SIGNAL','QUOTING','RISK_CHECK'].includes(traderState)) setTraderState('WATCHING', { reason: 'Candidat refusé ou non exécuté.' }); if(!openContracts.size&&activeTraderSession&&!activeTraderSession.finalizedAt&&traderState!=='BLOCKED'&&(!botRunning&&(stopRequestedByUser||traderState==='SETTLED'||activeTraderSession.status==='STOPPED')))finalizeTraderSession(stopRequestedByUser?'USER_STOP':(activeTraderSession.stopCode||'CONTRACT_SETTLED')); }
}

function buildTraderConfig(markets, mode) {
  const strategyLibrary = selectedEngine === 'synthetic' ? SYNTHETIC_STRATEGIES : FOREX_STRATEGIES;
  const marketSelection = markets.map(item => {
    const strategyDefinition = strategyLibrary.find(strategy => strategy.id === item.strategyId);
    return ({
    symbol: item.symbol,
    displayName: item.display_name,
    market: item.market,
    submarket: item.submarket,
    marketKind: item.marketKind || null,
    scannerRank: item.rank || null,
    quote: item.quote || null,
    globalResearchEvidence: item.globalResearchEvidence ? { source: item.globalResearchEvidence.source, status: item.globalResearchEvidence.status, fingerprint: item.globalResearchEvidence.fingerprint, throughEpoch: item.globalResearchEvidence.throughEpoch, baseComplete: item.globalResearchEvidence.baseComplete, test: item.globalResearchEvidence.test, train: item.globalResearchEvidence.train, backtest: item.globalResearchEvidence.backtest, composite: item.globalResearchEvidence.composite === true } : null,
    strategy: { id: item.strategyId || (selectedEngine==='synthetic'?'':FOREX_STRATEGIES[0].id), name: item.strategyName, implementation: selectedEngine === 'synthetic' ? 'evaluateSyntheticTickStrategy' : 'evaluateForexStrategy', definition: strategyDefinition ? JSON.parse(JSON.stringify(strategyDefinition)) : null, direction: item.recommendedDirection || null, contractType: item.recommendedContractType || null, semanticType: item.recommendedSemanticType || item.recommendedContractType || null, contractFamily: item.recommendedContractFamily || null, barrier: item.recommendedBarrier || null, barrierMultiple: item.barrierMultiple ?? null, quote: item.quote || null, directionEvidence: item.recommendedDirectionStats || null, analysisTimeframes: selectedEngine==='synthetic'?['TICKS']:['M15','M5','M1'], duration: item.duration ?? item.durationMinutes, durationUnit: item.durationUnit || 'm', durationMinutes: item.durationMinutes, candleEpoch: item.scanCandleEpoch, diagnostics: item.signal?.diagnostics || {} },
    availableFamilies: [...item.families],
    availableContracts: (item.contracts || []).map(contract => ({
      contractType: String(contract.contract_type || ''),
      display: String(contract.contract_display || contract.contract_type || contract.contract_category || 'Contrat Deriv'),
      category: String(contract.contract_category || ''),
      semanticType: String(item.recommendedSemanticType || ''), contractFamily: String(item.recommendedContractFamily || ''),
      minDuration: contract.min_contract_duration ?? null,
      maxDuration: contract.max_contract_duration ?? null,
      expiryType: String(contract.expiry_type || '')
    }))
  });
  });
  return {
    schemaVersion: 2,
    configCreatedAt: new Date().toISOString(),
    scanId: markets[0]?.scanId || null,
    scanIssuedAt: markets[0]?.scanIssuedAt || null,
    whitelistVersion: selectedEngine === 'synthetic' ? SYNTHETIC_TICKET_WHITELIST_VERSION : SESSION_WHITELIST_VERSION,
    userStake: readNumber('riskStake'),
    mode,
    engine: selectedEngine,
    account: { accountId: String(account.account_id || account.id || account.loginid || ''), accountType: accountKind(account), realExecutionAllowed: false },
    scanner: { source: 'Deriv public WebSocket', discovery: 'active_symbols', contractLookup: 'contracts_for', ranking: 'TRAIN/TEST + walk-forward + daily/weekly/monthly/yearly archives + settled Demo outcomes + live proposal economics', strategyStatus: 'RESEARCH_ONLY_DEMO_TESTABLE' },
    marketSelection,
    limits: { maxMarkets: 1, maxTradesPerSession: Number($('riskSessionTrades')?.value) || DEFAULT_MAX_TRADES_PER_SESSION, maxSessionDurationMinutes: Number($('riskSessionDuration')?.value) || DEFAULT_MAX_SESSION_DURATION_MINUTES, ticketTtlMs: ticketTtlMs(), quoteMaxAgeMs: quoteMaxAgeMs(), stakeTolerancePct: stakeTolerancePct() },
    risk: { configured: true, policy: currentRiskPolicy(), executionAuthorized: currentRiskPolicy().executionEnabled, reason: 'RiskEngine strict ; ordres Démo uniquement après configuration et validation.' },
    execution: { enabled: currentRiskPolicy().executionEnabled, demoOnly: true, reason: 'Compte Réel toujours interdit ; proposition Deriv et contrôles obligatoires.' }
  };
}
function validateTraderConfig(config) {
  if(!config||config.schemaVersion!==2||!['manual','auto'].includes(config.mode))return 'Configuration du BOT invalide ou ancien schéma de ticket.';
  if(!['forex','synthetic'].includes(config.engine))return 'Univers de marché non reconnu.';
  if(!config.marketSelection.length||config.marketSelection.length!==1||config.marketSelection.length>config.limits.maxMarkets)return 'Une seule configuration marché + contrat + durée peut être armée à la fois.';
  const m=config.marketSelection[0],s=m.strategy;
  const strategyLibrary=config.engine==='synthetic'?SYNTHETIC_STRATEGIES:FOREX_STRATEGIES;
  const registeredStrategy=strategyLibrary.find(row=>row.id===s?.id);
  const expectedImplementation=config.engine==='synthetic'?'evaluateSyntheticTickStrategy':'evaluateForexStrategy';
  if(!m.symbol||!m.availableContracts.length||!s?.id||!registeredStrategy||s.definition?.id!==registeredStrategy.id||s.definition?.name!==registeredStrategy.name||s.implementation!==expectedImplementation||!['RISE','FALL','BOTH'].includes(s.direction)||!s.contractType||!s.quote||!Number.isFinite(s.quote.payoutMultiplier)||s.quote.payoutMultiplier<=1)return 'Configuration incomplète : définition réelle de stratégie, direction, contrat ou proposition manquante.';
  if(config.engine==='synthetic'){
    const semantic=String(s.semanticType||s.contractType).toUpperCase();
    if(!['CALL','PUT','HIGHER','LOWER','ONETOUCH','NOTOUCH'].includes(semantic)||!['t','m'].includes(s.durationUnit)||!Number.isInteger(Number(s.duration))||Number(s.duration)<1)return 'Configuration Synthetic : famille ou durée invalide.';
    if(!m.availableContracts.some(c=>String(c.contractType).toUpperCase()===String(s.contractType).toUpperCase()&&String(c.semanticType).toUpperCase()===semantic&&String(c.contractFamily)===String(s.contractFamily)))return 'Le type API exact et la famille Synthetic ne sont plus présents dans le ticket Deriv.';
    if(!syntheticWhitelistAllows(m.marketKind,semantic,s.durationUnit,s.duration))return 'Combinaison Synthetic absente de la liste blanche statique.';
    if((['CALL','HIGHER'].includes(semantic)&&s.direction!=='RISE')||(['PUT','LOWER'].includes(semantic)&&s.direction!=='FALL')||(['ONETOUCH','NOTOUCH'].includes(semantic)&&!['RISE','FALL','BOTH'].includes(s.direction)))return 'Direction et contrat Synthetic incompatibles.';
    if(['HIGHER','LOWER','ONETOUCH','NOTOUCH'].includes(semantic)){
      if(s.durationUnit!=='m'||!Number.isFinite(Number(s.barrierMultiple))||Number(s.barrierMultiple)<=0||!s.barrier)return 'Contrat Synthetic à barrière : durée en minutes, multiple et barrière indicative obligatoires.';
      const barrierSignValid=(value,direction)=>{const text=String(value||'');if(!/^[+-]\d+(?:\.\d+)?$/.test(text)||Number(text)===0)return false;const positive=Number(text)>0,expectedPositive=semantic==='HIGHER'||semantic==='ONETOUCH'&&direction==='RISE'||semantic==='NOTOUCH'&&direction==='FALL';return positive===expectedPositive;};
      if(s.direction==='BOTH') { if(!['ONETOUCH','NOTOUCH'].includes(semantic)||!s.barrier||typeof s.barrier!=='object'||!barrierSignValid(s.barrier.RISE,'RISE')||!barrierSignValid(s.barrier.FALL,'FALL'))return 'Le ticket BOTH exige les deux barrières relatives cohérentes.'; }
      else if(!barrierSignValid(s.barrier,s.direction))return 'Le signe de la barrière Synthetic ne correspond pas à la famille et à la direction.';
    }
    if(['CALL','PUT'].includes(semantic)&&!['t','m'].includes(s.durationUnit))return 'Rise/Fall Synthetic : unité de durée invalide.';
  }else{
    if(!['RISE','FALL'].includes(s.direction))return 'Direction Forex invalide.';
    const allowedTypes=new Set(['PUT','CALL']);
    if(m.availableContracts.some(c=>!allowedTypes.has(String(c.contractType).toUpperCase())))return 'Contrat Forex hors liste blanche.';
    if(['HIGHER','LOWER','ONETOUCH','NOTOUCH'].includes(String(s.contractType).toUpperCase())&&!/^[+-]\d+(?:\.\d+)?$/.test(String(s.barrier||'')))return 'Barrière relative absente ou invalide.';
  }
  if(!['DÉMO','RÉEL'].includes(config.account.accountType)||(config.execution.enabled&&(config.account.accountType!=='DÉMO'||config.execution.demoOnly!==true))||config.account.realExecutionAllowed!==false)return 'Compte ou autorisation d’exécution non sûre.';
  return null;
}

function startTrader(markets, mode) {
  if (traderState === 'BLOCKED') { toast('BOT bloqué : vérifie le portefeuille Deriv et confirme la réconciliation avant un nouveau scan.'); return false; }
  if (botRunning || executionInProgress) { toast('Une session du BOT est déjà active.'); return false; }
  if(selectedEngine==='forex'){
    const sessionPermission=forexLiveExecutionPermission(markets);
    if(!sessionPermission.allowed){addBotLog(sessionPermission.reason);toast(sessionPermission.reason);return false;}
  }
  if (openContracts.size) { toast('Un contrat est encore ouvert : le BOT attend sa clôture avant une nouvelle entrée.'); return false; }
  if (!accountConnected || !accountSocket || accountSocket.readyState !== WebSocket.OPEN) { toast('Connecte et valide ton compte Deriv avant de commander le BOT.'); return false; }
  if (!markets.length) { toast('Aucun marché valide à surveiller.'); return false; }
  if (!publicSocket || publicSocket.readyState !== WebSocket.OPEN) { toast('Le flux public Deriv n’est pas connecté. Attends la reconnexion avant de commander le BOT.'); return false; }
  if (markets.length !== 1) { toast('Sélectionne exactement une configuration recommandée par le Scanner.'); return false; }
  const chosen = markets[0];
  const ticketCheck = selectedEngine==='synthetic' ? validateSyntheticSessionTicket({
    engine:'synthetic',accountType:accountKind(account),marketKind:chosen.marketKind,symbol:chosen.symbol,
    scanId:chosen.scanId,scanIssuedAt:chosen.scanIssuedAt,ticketTtlMs:ticketTtlMs(),
    whitelistVersion:SYNTHETIC_TICKET_WHITELIST_VERSION,marketOpen:chosen.exchange_is_open===true,
    strategyId:chosen.strategyId,contractType:chosen.recommendedContractType,semanticType:chosen.recommendedSemanticType,contractFamily:chosen.recommendedContractFamily,direction:chosen.recommendedDirection,
    duration:Number(chosen.duration),durationUnit:chosen.durationUnit,barrier:chosen.recommendedBarrier,barrierMultiple:chosen.barrierMultiple,contractsForAvailable:chosen.contractsFor,
    globalResearchBaseComplete:chosen.globalResearchEvidence?.baseComplete===true,globalResearchStatus:chosen.globalResearchEvidence?.status,globalResearchFingerprint:chosen.globalResearchEvidence?.fingerprint,globalResearchSignals:Number(chosen.globalResearchEvidence?.test?.signals||0),globalResearchNetUnits:Number(chosen.globalResearchEvidence?.test?.netUnits||0),globalResearchWinRate:Number(chosen.globalResearchEvidence?.test?.winRate||0),globalResearchTier:chosen.globalResearchEvidence?.quantitativeAssessment?.tier||null,globalResearchWilsonLower95:chosen.globalResearchEvidence?.quantitativeAssessment?.wilsonLower95??null,
    stake:readNumber('riskStake'),maxStake:currentRiskPolicy().maxStake,currency:account?.currency
  }) : validateSessionTicket({
    engine:selectedEngine,accountType:accountKind(account),scanId:chosen.scanId,
    scanIssuedAt:chosen.scanIssuedAt,ticketTtlMs:ticketTtlMs(),whitelistVersion:SESSION_WHITELIST_VERSION,
    marketOpen:chosen.exchange_is_open===true,symbol:chosen.symbol,strategyId:chosen.strategyId,
    contractType:chosen.recommendedContractType,direction:chosen.recommendedDirection,
    duration:Number(chosen.durationMinutes),durationUnit:'m',
    contractsForTypes:chosen.availableDirectionalContracts?.map(x=>String(x.contract_type||'').toUpperCase())||[],
    minDuration:chosen.contracts?.[0]?.min_contract_duration,maxDuration:chosen.contracts?.[0]?.max_contract_duration,
    globalResearchBaseComplete:chosen.globalResearchEvidence?.baseComplete===true,globalResearchStatus:chosen.globalResearchEvidence?.status,globalResearchFingerprint:chosen.globalResearchEvidence?.fingerprint,globalResearchSignals:Number(chosen.globalResearchEvidence?.test?.signals||0),globalResearchNetUnits:Number(chosen.globalResearchEvidence?.test?.netUnits||0),globalResearchWinRate:Number(chosen.globalResearchEvidence?.test?.winRate||0),globalResearchTier:chosen.globalResearchEvidence?.quantitativeAssessment?.tier||null,globalResearchWilsonLower95:chosen.globalResearchEvidence?.quantitativeAssessment?.wilsonLower95??null,
    stake:readNumber('riskStake'),maxStake:currentRiskPolicy().maxStake,currency:account?.currency
  });
  if (!ticketCheck.valid) { addBotLog(`Ticket refusé [${ticketCheck.code}] : ${ticketCheck.reason}`); toast(ticketCheck.reason); return false; }
  traderConfig = buildTraderConfig(markets, mode);
  const configError = validateTraderConfig(traderConfig);
  if (configError) { toast(configError); return false; }
  const ttlRaw = Number($('riskTicketTtl')?.value);
  const quoteAgeRaw = Number($('riskQuoteAge')?.value);
  const toleranceRaw = Number($('riskPriceTolerance')?.value);
  if (!Number.isInteger(ttlRaw) || ttlRaw < 1 || ttlRaw > 180 || !Number.isInteger(quoteAgeRaw) || quoteAgeRaw < 1 || quoteAgeRaw > 30 || !Number.isFinite(toleranceRaw) || toleranceRaw < 0 || toleranceRaw > 5) { toast('Expiration, âge de proposition ou tolérance de prix invalide.'); return false; }
  const sessionTradesRaw = $('riskSessionTrades')?.value;
  const sessionDurationRaw = $('riskSessionDuration')?.value;
  const maxTradesPerSession = sessionTradesRaw === '' ? DEFAULT_MAX_TRADES_PER_SESSION : Number(sessionTradesRaw);
  const maxSessionMinutes = sessionDurationRaw === '' ? null : Number(sessionDurationRaw);
  if (!Number.isInteger(maxTradesPerSession) || maxTradesPerSession < 1 || maxTradesPerSession > 1 || (maxSessionMinutes != null && (!Number.isInteger(maxSessionMinutes) || maxSessionMinutes < 1 || maxSessionMinutes > 1440))) { toast('Paramètres de session invalides : un contrat réglé par session et durée facultative (1–1440 min).'); return false; }
  const dailyPolicy = currentRiskPolicy();
  if (!Number.isFinite(dailyPolicy.maxStake) || dailyPolicy.maxStake <= 0) { toast('Définis une mise valide avant de lancer le Bot. Les plafonds quotidiens et le drawdown sont facultatifs pendant la phase de test.'); return false; }
  activeTraderSession = { id: crypto.randomUUID(), startedAt: Date.now(), sessionStartNet: readSessionStats().net, ticketSnapshot: traderConfig.marketSelection[0], strategyDefinition: traderConfig.marketSelection[0].strategy.definition, recommendationKey: scannerConfigurationKey({ symbol: chosen.symbol, strategyId: chosen.strategyId, contractType: chosen.recommendedContractType, duration: selectedEngine==='synthetic'?chosen.duration:chosen.durationMinutes, durationUnit: selectedEngine==='synthetic'?chosen.durationUnit:'m' }), maxTrades: maxTradesPerSession, maxDurationMs: maxSessionMinutes == null ? null : maxSessionMinutes * 60000, maxLoss: dailyPolicy.maxLossPerDay, maxDrawdown: dailyPolicy.maxSessionDrawdown, sessionPeakNet: 0, sessionDrawdown: 0, trades: 0, status: 'ARMED', engine: selectedEngine, symbol: chosen.symbol, scanId: chosen.scanId };
  setTraderState('ARMED', { startedAt: activeTraderSession.startedAt, maxTrades: activeTraderSession.maxTrades });
  journalTraderEvent('session.armed', { startedAt: activeTraderSession.startedAt, maxTrades: activeTraderSession.maxTrades, maxDurationMs: activeTraderSession.maxDurationMs, engine: selectedEngine, symbol: chosen.symbol, scanId: chosen.scanId, approvedTicket: activeTraderSession.ticketSnapshot });
  botRunId++;
  const runId = botRunId;
  stopRequestedByUser = false;
  const approvedTicket = traderConfig.marketSelection[0];
  traderMarkets = markets.map(item => ({ ...item, strategyId: approvedTicket.strategy.id, strategyDefinition: approvedTicket.strategy.definition, recommendedContractType: approvedTicket.strategy.contractType, recommendedDirection: approvedTicket.strategy.direction, duration: approvedTicket.strategy.duration, durationUnit: approvedTicket.strategy.durationUnit, durationMinutes: approvedTicket.strategy.durationMinutes, recommendedBarrier: approvedTicket.strategy.barrier, barrierMultiple: approvedTicket.strategy.barrierMultiple }));
  activeTraderMode = mode;
  botRunning = true;
  for (const id of ['riskStake','riskDailyLoss','riskDrawdown','riskDailyTrades','riskSessionTrades','riskSessionDuration','riskTicketTtl','riskQuoteAge','riskPriceTolerance','enableDemoTrading']) if ($(id)) $(id).disabled = true;
  lastEvaluatedCandle = new Map(markets.map(item => [item.symbol, Number(item.scanCandleEpoch ?? item.signal?.diagnostics?.candleEpoch ?? 0)]));
  lastSyntheticTickEpoch.clear();syntheticTickBuffers.clear();syntheticFeedReady.clear();for(const item of markets)if(selectedEngine==='synthetic')lastSyntheticTickEpoch.set(item.symbol,Number(item.scanLatestTickEpoch)||0);
  $('botPanel').classList.remove('hidden'); $('botMonitorOverlay')?.classList.remove('hidden'); document.body.classList.add('modal-open'); $('botTitle').textContent = 'BOT · ' + (selectedEngine==='synthetic'?'SYNTHETIC':'FOREX');
  $('botState').textContent = 'RECHERCHE D’OPPORTUNITÉS EN COURS'; $('botState').classList.add('active');
  const renderBotElapsed=()=>{const elapsed=Math.max(0,Date.now()-Number(activeTraderSession?.startedAt||Date.now()));const seconds=Math.floor(elapsed/1000);const hh=String(Math.floor(seconds/3600)).padStart(2,'0'),mm=String(Math.floor(seconds%3600/60)).padStart(2,'0'),ss=String(seconds%60).padStart(2,'0');if($('botElapsed'))$('botElapsed').textContent=`${hh}:${mm}:${ss}`;};
  if(botSessionElapsedTimer)window.clearInterval(botSessionElapsedTimer);renderBotElapsed();botSessionElapsedTimer=window.setInterval(renderBotElapsed,1000);
  if (activeTraderSession) activeTraderSession.status = 'WATCHING';
  setTraderState('WATCHING', { symbol: chosen.symbol, mode });
  journalTraderEvent('session.watching', { symbol: chosen.symbol, mode });
  $('botMarkets').textContent = String(traderConfig.marketSelection.length); $('botContracts').textContent = String(traderConfig.marketSelection.reduce((n, x) => n + x.availableContracts.length, 0)); if ($('botOpenCount')) $('botOpenCount').textContent = String(openContracts.size); if($('botTradesDone'))$('botTradesDone').textContent=String(activeTraderSession?.trades||0);
  $('botProgress').textContent = selectedEngine==='synthetic'?'RECHERCHE D’OPPORTUNITÉS EN COURS · surveillance des nouveaux ticks Synthetic et attente d’un signal frais conforme au ticket.':'RECHERCHE D’OPPORTUNITÉS EN COURS · surveillance des nouvelles confirmations M15 + M5 + M1 conformes au ticket.';
  addBotLog(`Configuration du Scanner transmise au BOT : ${traderConfig.marketSelection.length} marché, univers ${traderConfig.engine}.`);
  botSubscriptionIds = [];
  for (const market of markets) {
    addBotLog(`${market.display_name} (${market.symbol}) · ${market.families.join(', ') || 'contrats non classés'} · contrats : ${market.contracts.map(c => c.contract_type).join('/')}.`);

  }
  $('tradeBtn').disabled = true; $('scanBtn').disabled = true;
  $('botProgress').textContent = selectedEngine==='synthetic'?'Surveillance des nouveaux ticks. Le signal présent au scan est ignoré ; seul un signal ultérieur sera évalué.':'Surveillance des nouvelles confirmations M15 + M5 + M1. Le signal initial du Scanner est ignoré ; seule une nouvelle confirmation peut être retenue.';
  addBotLog(traderConfig.execution.enabled ? 'Exécution Démo explicitement activée : aucun ordre ne partira sans nouveau signal MTF, payout conforme, proposition favorable et RiskEngine approuvé.' : 'Surveillance seule : exécution désactivée ; aucun ordre ne sera envoyé.');
  traderWatchPromise = monitorTraderMarkets(runId);
  toast('BOT démarré : recherche de nouvelles opportunités.');
  return true;
}

const wait = ms => new Promise(resolve => window.setTimeout(resolve, ms));
function syncDerivClock(serverTime) { const value = Number(serverTime); if (Number.isFinite(value) && value > 0) derivClockOffsetMs = value * 1000 - Date.now(); }
function msUntilNextM15Close() { const interval = 15 * 60 * 1000; const now = Date.now() + derivClockOffsetMs; return interval - (now % interval) + 1200; }
async function monitorSyntheticMarket(market,runId) {
  if(!syntheticFeedReady.has(market.symbol)){
    const historyResponse=await publicRequest({ticks_history:market.symbol,end:'latest',style:'ticks',count:240},'history',20000,1);
    const historyRows=syntheticHistoryRows(historyResponse,market.symbol);
    if(historyRows.length<80)throw new Error(`Historique Synthetic live insuffisant (${historyRows.length}/80 ticks).`);
    syntheticTickBuffers.set(market.symbol,historyRows.slice(-240));
    // Tout tick antérieur à l'armement est exclu : le BOT ne réutilise pas le signal du rapport.
    lastSyntheticTickEpoch.set(market.symbol,historyRows.at(-1).epoch);
    const subscription=await publicRequest({ticks:market.symbol,subscribe:1},'tick',15000,1);
    const subId=subscription.subscription?.id||subscription.data?.subscription?.id;
    if(!subId)throw new Error('Deriv n’a pas confirmé la souscription live aux ticks Synthetic.');
    botSubscriptionIds.push(subId);syntheticFeedReady.add(market.symbol);
    const firstTick=normalizeTick(subscription);
    if(firstTick){const buffer=syntheticTickBuffers.get(market.symbol)||[];const last=buffer.at(-1);if(!last||firstTick.epoch>last.epoch)buffer.push({symbol:firstTick.symbol,quote:firstTick.quote,epoch:firstTick.epoch});else if(firstTick.epoch===last.epoch)last.quote=firstTick.quote;syntheticTickBuffers.set(market.symbol,buffer);}
    addBotLog(`${market.display_name} · flux ticks live abonné. Le BOT ignore l’historique antérieur à son armement et attend un nouveau signal.`);
    return false;
  }
  const rows=syntheticTickBuffers.get(market.symbol)||[];
  if(rows.length<80)throw new Error(`Buffer Synthetic live insuffisant (${rows.length}/80 ticks).`);
  const latest=rows.at(-1),previous=lastSyntheticTickEpoch.get(market.symbol)||0;
  if(latest.epoch<=previous)return false;
  lastSyntheticTickEpoch.set(market.symbol,latest.epoch);
  const signal=evaluateSyntheticTickStrategy(market.strategyId,rows.slice(-80),market.marketKind);
  if(signal.status!=='RESEARCH_CANDIDATE')return false;
  const signalKey=`${market.symbol}:${signal.strategyId}:${signal.direction}:${latest.epoch}`;
  if(consumedSignals.has(signalKey))return false;consumedSignals.add(signalKey);
  if(market.recommendedDirection!=='BOTH'&&signal.direction!==market.recommendedDirection){addBotLog(`${market.display_name} · signal ${signal.direction} ignoré : le ticket exige ${market.recommendedDirection}.`);journalTraderEvent('signal.rejected',{engine:'synthetic',symbol:market.symbol,direction:signal.direction,reasonCode:'DIRECTION_MISMATCH',tickEpoch:latest.epoch});return false;}
  setTraderState('SIGNAL',{symbol:market.symbol,strategyId:signal.strategyId,direction:signal.direction,tickEpoch:latest.epoch});
  journalTraderEvent('signal.detected',{engine:'synthetic',symbol:market.symbol,strategyId:signal.strategyId,direction:signal.direction,tickEpoch:latest.epoch,scanId:market.scanId});
  addBotLog(`${market.display_name} · nouveau signal Synthetic ${signal.direction} · ${market.recommendedContractType} · ${signal.reason}`);
  $('botProgress').textContent=`${market.display_name} : signal Synthetic frais détecté. Validation statistique et proposition Deriv en cours.`;
  return await executeSyntheticCandidate(market,signal,rows,runId);
}

async function executeSyntheticCandidate(market, signal, observedRows, runId) {
  if (executionInProgress || !botRunning || runId !== botRunId || stopRequestedByUser) return false;
  const policy = traderConfig?.risk?.policy || currentRiskPolicy();
  if (!policy.executionEnabled) { addBotLog('Signal Synthetic détecté, mais les achats Démo ne sont pas autorisés dans les paramètres.'); return false; }
  if (accountKind(account) !== 'DÉMO') { addBotLog('Achat Synthetic refusé : seul un compte Démo est autorisé.'); return false; }
  if (!accountConnected || !accountSocket || accountSocket.readyState !== WebSocket.OPEN) throw new Error('Connexion authentifiée Démo indisponible.');
  if (openContracts.size) return false;
  const session = readSessionStats();
  const cooldownActive = session.lastLossAt > 0 && Date.now() - session.lastLossAt < policy.cooldownAfterLossMinutes * 60000;
  if (cooldownActive) { addBotLog('Signal Synthetic ignoré : période de refroidissement après perte encore active.'); return false; }
  const duration = Number(market.duration), durationUnit = market.durationUnit || 't';
  const contractType = String(market.recommendedContractType || '').toUpperCase();
  const semanticType = String(market.recommendedSemanticType || contractType).toUpperCase();
  const contractFamily = market.recommendedContractFamily || (['HIGHER','LOWER'].includes(semanticType) ? 'HIGHER_LOWER' : ['ONETOUCH','NOTOUCH'].includes(semanticType) ? 'TOUCH_NO_TOUCH' : 'RISE_FALL');
  const isBarrier = ['HIGHER','LOWER','ONETOUCH','NOTOUCH'].includes(semanticType);
  if (!['CALL','PUT','HIGHER','LOWER','ONETOUCH','NOTOUCH'].includes(semanticType) || !Number.isInteger(duration) || !['t','m'].includes(durationUnit) || !syntheticWhitelistAllows(market.marketKind, semanticType, durationUnit, duration)) throw new Error('Ticket Synthetic invalide ou absent de la liste blanche statique au moment de l’exécution.')
  if (isBarrier && (durationUnit !== 'm' || !Number.isFinite(Number(market.barrierMultiple)) || Number(market.barrierMultiple) <= 0)) throw new Error('Ticket à barrière Synthetic incomplet : durée en minutes et multiple obligatoires.');
  if (!isBarrier && !['t','m'].includes(durationUnit)) throw new Error('Rise/Fall Synthetic : unité de durée invalide.');
  if ((semanticType === 'CALL' || semanticType === 'HIGHER') && signal.direction !== 'RISE') return false;
  if ((semanticType === 'PUT' || semanticType === 'LOWER') && signal.direction !== 'FALL') return false;
  executionInProgress = true; let buyRequestSent = false, buySentAt = 0, proposalSubscriptionId = null;
  try {
    if (!setTraderState('QUOTING', { symbol: market.symbol, contractType, semanticType, duration, durationUnit })) return false;
    const liveStatus = await getLiveMarketStatus(market.symbol);
    if (!liveStatus.open) { stopTraderForSession({ stopped: true, code: 'MARKET_NOT_OPEN', reason: liveStatus.reason }); return false; }
    const liveCatalogResponse = await publicRequest({ contracts_for: market.symbol }, 'contracts_for', 15000);
    const liveCatalog = listSyntheticContracts(extractContracts(liveCatalogResponse) || []);
    const liveContract = liveCatalog.find(c => c.apiType === contractType && c.semanticType === semanticType && c.family === contractFamily);
    if (!liveContract) throw new Error('Contrat ou famille Synthetic absents du catalogue Deriv live au moment du signal.');
    const liveDurations = syntheticContractDurationOptions(liveContract.raw, isBarrier ? [1, 5, 10, 15] : (durationUnit === 't' ? [5, 10] : [5]), durationUnit);
    if (!liveDurations.some(option => option.value === duration && option.unit === durationUnit)) throw new Error('Durée du ticket Synthetic retirée ou hors des nouvelles bornes contracts_for.');
    const freshResponse = await publicRequest({ ticks_history: market.symbol, end: 'latest', style: 'ticks', count: 5000 }, 'history', 45000, 1);
    const freshRows = syntheticHistoryRows(freshResponse, market.symbol);
    if (freshRows.length < 100) throw new Error('Historique frais insuffisant pour revalider le contrat Synthetic.');
    const freshSignal = evaluateSyntheticTickStrategy(market.strategyId, freshRows.slice(-80), market.marketKind);
    const newest = freshRows.at(-1);
    if (freshSignal.status !== 'RESEARCH_CANDIDATE' || freshSignal.direction !== signal.direction || newest.epoch <= Number(market.scanLatestTickEpoch || 0)) throw new Error('Le signal Synthetic a changé ou ne correspond plus au ticket ; aucun achat envoyé.');
    const syntheticInvalidation = evaluateStrategyInvalidation({ engine: 'synthetic', strategyId: market.strategyId, signal: freshSignal,
      signalAgeMs: Math.max(0, Date.now() - Number(newest.epoch) * 1000), maxSignalAgeMs: 30000,
      features: freshSignal.features || {} });
    if (!syntheticInvalidation.valid) throw new Error(`Signal Synthetic invalidé : ${syntheticInvalidation.code} — ${syntheticInvalidation.reason}`);
    const researchOptions = { strategyId: market.strategyId, marketKind: market.marketKind, contractType, semanticType,
      duration, durationUnit, directionFilter: signal.direction, pipSize: market.pipSize ?? 5,
      barrierMultiple: isBarrier ? Number(market.barrierMultiple) : undefined,
      minimumTrainSignals: 30, minimumTestSignals: 30 };
    const contractResearch = runSyntheticContractResearch(freshRows, researchOptions);
    if (contractResearch.status !== 'RESEARCH_RESULT' || contractResearch.test.netUnits <= 0) throw new Error(`Validation contractuelle Synthetic refusée : ${contractResearch.reason}`);
    const walkForward = runSyntheticWalkForwardValidation(freshRows, { ...researchOptions, folds: 3, initialTrainFraction: .55, minimumTrainSignals: 30, minimumFoldSignals: 30 });
    const syntheticRobustness = assessWalkForwardRobustness((walkForward.folds || []).map(fold => ({ outOfSample: fold.selectedOnPastOnly === true,
      signals: Number(fold.test?.signals) || 0, netUnits: Number(fold.test?.netUnits) || 0,
      expectancyPerStake: Number(fold.test?.signals) > 0 ? Number(fold.test?.netUnits || 0) / Number(fold.test.signals) : 0 })), { minimumFolds: 3, minimumTradesPerFold: 30 });
    if (!walkForward.validated || !syntheticRobustness.passed) throw new Error(`Walk-forward Synthetic/robustesse non validé (${walkForward.validatedFolds}/${walkForward.foldCount} fenêtres, folds positifs ${syntheticRobustness.positiveFolds}).`);
    const stake = Number(policy.maxStake);
    const barrier = isBarrier ? buildSyntheticRelativeBarrier({ ticks: freshRows, semanticType, direction: signal.direction, multiple: Number(market.barrierMultiple), pipSize: market.pipSize ?? 5 }) : null;
    if (isBarrier && !barrier) throw new Error('Barrière relative Synthetic impossible à calculer à partir des ticks récents.');
    const request = buildSyntheticProposalRequest({ symbol: market.symbol, direction: signal.direction, contractType, semanticType,
      family: contractFamily, stake, currency: account.currency, duration, durationUnit, barrier });
    const proposalStarted = Date.now();
    const proposalResponse = await wsRequest(accountSocket, request, 'proposal', 15000);
    const proposalLatency = Date.now() - proposalStarted;
    proposalSubscriptionId = proposalResponse.subscription?.id || proposalResponse.data?.subscription?.id || null;
    let proposal = extractSyntheticProposal(proposalResponse);
    if (!proposal) throw new Error('Proposition Synthetic Deriv invalide ou sans identifiant de souscription.');
    if (proposalSubscriptionId) activeProposalStreams.set(String(proposalSubscriptionId), { latest: proposal });
    await wait(250);
    proposal = activeProposalStreams.get(String(proposalSubscriptionId))?.latest || proposal;
    if (Date.now() - proposal.receivedAt > quoteMaxAgeMs()) throw new Error('Proposition Synthetic périmée.');
    if (isBarrier && !proposal.longcode) throw new Error('Proposition Synthetic à barrière refusée : longcode Deriv absent.');
    const economics = evaluateSyntheticProposalEconomics(proposal, { test: walkForward.aggregate }, stake, stakeTolerancePct());
    if (!economics.approved) throw new Error(`Économie de proposition refusée : ${economics.reason}`);
    setTraderState('RISK_CHECK', { symbol: market.symbol, contractType, semanticType, duration, durationUnit, barrier });
    const portfolioOpenCount = await getOpenPortfolioCount();
    const risk = evaluateForexRisk({ accountType: accountKind(account), stake: proposal.askPrice, openPositions: Math.max(openContracts.size, portfolioOpenCount),
      tradesToday: session.trades, lossToday: session.loss, sessionDrawdown: Number(activeTraderSession?.sessionDrawdown) || 0,
      cooldownActive, marketOpen: liveStatus.open === true, signalFresh: true, proposalValid: true, accountingCertain: session.uncertain !== true }, policy);
    if (!risk.approved) throw new Error(`RiskEngine : ${risk.reason}`);
    if (!botRunning || runId !== botRunId || stopRequestedByUser) return false;
    const finalStatus = await getLiveMarketStatus(market.symbol);
    if (!finalStatus.open) { stopTraderForSession({ stopped: true, code: 'MARKET_NOT_OPEN', reason: finalStatus.reason }); return false; }
    const finalGuard = traderSessionGuard(true); if (finalGuard.stopped) { stopTraderForSession(finalGuard); return false; }
    const timeResponse = await publicRequest({ time: 1 }, 'time', 10000);
    const serverTime = Number(timeResponse.time ?? timeResponse.data?.time); syncDerivClock(serverTime);
    const signalAge = serverTime - newest.epoch;
    if (!Number.isFinite(serverTime) || signalAge < 0 || signalAge > 5 || Date.now() - proposal.receivedAt > quoteMaxAgeMs()) throw new Error(`Horloge Deriv, signal Synthetic (${signalAge}s) ou proposition devenue invalide avant achat.`);
    if (!setTraderState('BUYING', { symbol: market.symbol, contractType, semanticType, barrier, stake: proposal.askPrice })) throw new Error('Transition d’état vers BUYING refusée.');
    journalTraderEvent('buy.requested', { engine: 'synthetic', symbol: market.symbol, contractType, semanticType, contractFamily, barrier, duration, durationUnit, stake: proposal.askPrice, proposalId: proposal.id, proposalLongcode: proposal.longcode || '', direction: signal.direction });
    buyRequestSent = true; buySentAt = Date.now();
    const buyResponse = await wsRequest(accountSocket, { buy: proposal.id, price: policy.maxStake }, 'buy', 15000);
    const bought = extractBuyConfirmation(buyResponse), contractId = bought.contractId;
    if (!contractId) throw new Error('Réponse achat Synthetic sans identifiant de contrat ; réconciliation requise.');
    buyRequestSent = false; forgetProposalSubscription(proposalSubscriptionId); proposalSubscriptionId = null;
    const entry = { engine: 'synthetic', accountType: accountKind(account), demoOnly: true, contractId: String(contractId), accountId: String(account.account_id || account.id || account.loginid),
      symbol: market.symbol, direction: signal.direction, contractType, semanticType, contractFamily, barrier, barrierMultiple: isBarrier ? Number(market.barrierMultiple) : null, proposalLongcode: proposal.longcode || '',
      stake: proposal.askPrice, payout: proposal.payout, payoutMultiplier: economics.payoutMultiplier, duration, durationUnit,
      strategyId: market.strategyId, strategyName: market.strategyName, openedAt: Date.now(), closed: false, mode: activeTraderMode,
      sessionId: activeTraderSession?.id || null, validityLabel: 'NON VALIDÉ', signalAt: newest.epoch * 1000, proposalAt: proposal.receivedAt,
      buySentAt, buyConfirmedAt: Date.now(), latencySignalToProposalMs: Math.max(0, proposal.receivedAt - newest.epoch * 1000),
      latencyProposalToBuyMs: Math.max(0, buySentAt - proposal.receivedAt), latencyProposalRequestMs: proposalLatency, latencyBuyAckMs: Date.now() - buySentAt };
    openContracts.set(String(contractId), entry); saveOpenContracts(); updateOpenPositionControls(); recordTradeOpened(entry);
    session.trades += 1; saveSessionStats(session); if (activeTraderSession) activeTraderSession.trades += 1;
    setTraderState('OPEN', { contractId: String(contractId), symbol: market.symbol });
    journalTraderEvent('buy.confirmed', { engine: 'synthetic', contractId: String(contractId), symbol: market.symbol, contractType, semanticType, contractFamily, barrier, duration, durationUnit, stake: proposal.askPrice, payout: proposal.payout, proposalLongcode: proposal.longcode || '', latencySignalToProposalMs: entry.latencySignalToProposalMs, latencyProposalToBuyMs: entry.latencyProposalToBuyMs, latencyProposalRequestMs: proposalLatency, latencyBuyAckMs: entry.latencyBuyAckMs, validityLabel: 'NON VALIDÉ' });
    if ($('botOpenCount')) $('botOpenCount').textContent = String(openContracts.size); if($('botTradesDone'))$('botTradesDone').textContent=String(activeTraderSession?.trades||0);
    stopMarketWatchAfterTrade();
    addBotLog(`ACHAT DÉMO SYNTHETIC CONFIRMÉ · ${market.display_name} · ${semanticType} (${contractType}) · ${signal.direction} · ${duration} ${durationUnit === 't' ? 'ticks' : 'minutes'}${barrier ? ` · barrière ${barrier}` : ''} · contrat ${contractId} · mise ${proposal.askPrice} ${account.currency}.`);
    $('botProgress').textContent = `Contrat Synthetic ${contractId} ouvert. Le BOT attend son règlement avant toute nouvelle entrée.`;
    await subscribeOpenContract(String(contractId)); return true;
  } catch (error) {
    addBotLog(`${market.display_name} · achat Synthetic refusé/échoué : ${error.message}`);
    journalTraderEvent('execution.error', { engine: 'synthetic', symbol: market.symbol, contractType, semanticType, barrier: market.recommendedBarrier || null,
      reasonCode: buyRequestSent ? 'BUY_RESPONSE_UNCERTAIN' : 'EXECUTION_REJECTED', reason: error.message, buyRequestSent, at: Date.now() });
    if (buyRequestSent) { if (error.apiError === true) { buyRequestSent = false; addBotLog(`Deriv a explicitement refusé l’achat (${error.apiCode || 'erreur API'}).`); return false; }
      haltForUnresolvedBuy(`achat Synthetic envoyé sans confirmation : ${error.message}`); return false; }
    return false;
  } finally {
    forgetProposalSubscription(proposalSubscriptionId); executionInProgress = false;
    if (botRunning && ['SIGNAL', 'QUOTING', 'RISK_CHECK', 'BUYING'].includes(traderState)) setTraderState('WATCHING', { reason: 'Signal Synthetic refusé ou non exécuté.' });
    if(!openContracts.size&&activeTraderSession&&!activeTraderSession.finalizedAt&&traderState!=='BLOCKED'&&(!botRunning&&(stopRequestedByUser||traderState==='SETTLED'||activeTraderSession.status==='STOPPED')))finalizeTraderSession(stopRequestedByUser?'USER_STOP':(activeTraderSession.stopCode||'CONTRACT_SETTLED'));
  }
}

async function monitorTraderMarkets(runId) {
  while (botRunning && runId === botRunId) {
    if (!publicSocket || publicSocket.readyState !== WebSocket.OPEN) {
      $('botState').textContent = 'Flux en reconnexion';
      $('botProgress').textContent = 'Le BOT conserve sa sélection et attend le retour du flux Deriv.';
      await wait(2000);
      continue;
    }
    $('botState').textContent = 'Recherche de signaux';
    for (const market of traderMarkets) {
      if (!botRunning || runId !== botRunId) break;
      try {
        const liveStatus = await getLiveMarketStatus(market.symbol);
        if (!liveStatus.open) { stopTraderForSession({ stopped: true, code: 'MARKET_NOT_OPEN', reason: liveStatus.reason }); break; }
        const sessionCheck = traderSessionGuard(true);
        if (sessionCheck.stopped) { stopTraderForSession(sessionCheck); break; }
        if(selectedEngine==='synthetic'){
          const executed=await monitorSyntheticMarket(market,runId);
          if(!executed&&botRunning&&traderState==='SIGNAL')setTraderState('WATCHING',{reason:'Signal Synthetic refusé ou exécution désactivée.'});
          if(executed||!botRunning||runId!==botRunId)break;
          continue;
        }
        const timeResponse = await publicRequest({ time: 1 }, 'time', 10000);
        const serverTime = Number(timeResponse.time ?? timeResponse.data?.time);
        syncDerivClock(serverTime);
        if (!Number.isFinite(serverTime)) throw new Error('Heure serveur Deriv indisponible.');
        const m1 = await fetchClosedCandles(market.symbol, 60, serverTime, 120);
        const m5 = await fetchClosedCandles(market.symbol, 300, serverTime, 120);
        const m15 = await fetchClosedCandles(market.symbol, 900, serverTime, 120);
        const last = m1.at(-1);
        const previousEpoch = lastEvaluatedCandle.get(market.symbol) || 0;
        if (last.epoch <= previousEpoch) continue;
        lastEvaluatedCandle.set(market.symbol, last.epoch);
        const signal = evaluateForexStrategy(market.strategyId || market.strategy?.id || FOREX_STRATEGIES[0].id, { m15, m5, m1 }, { lastCandlesClosed: true });
        if (signal.status !== 'CANDIDATE_SIGNAL') {
          addBotLog(`${market.display_name} · nouvelle bougie ${new Date(last.epoch * 1000).toLocaleTimeString()} : pas de signal — ${signal.reason}`);
          continue;
        }
        setTraderState('SIGNAL', { symbol: market.symbol, strategyId: signal.strategyId, direction: signal.direction, candleEpoch: last.epoch });
        journalTraderEvent('signal.detected', { symbol: market.symbol, strategyId: signal.strategyId, direction: signal.direction, candleEpoch: last.epoch, scanId: market.scanId, status: signal.status });
        const signalKey = `${market.symbol}:${signal.strategyId}:${signal.direction}:${last.epoch}`;
        if (consumedSignals.has(signalKey)) { if (traderState === 'SIGNAL') setTraderState('WATCHING', { reason: 'Signal déjà consommé.' }); continue; }
        consumedSignals.add(signalKey);
        if (signal.direction !== market.recommendedDirection) {
          addBotLog(`${market.display_name} · signal ${signal.direction} ignoré : le Scanner a retenu ${market.recommendedDirection} pour ${market.recommendedContractType}.`);
          journalTraderEvent('signal.rejected', { symbol: market.symbol, direction: signal.direction, reasonCode: 'DIRECTION_MISMATCH', recommendedDirection: market.recommendedDirection, candleEpoch: last.epoch });
          if (traderState === 'SIGNAL') setTraderState('WATCHING', { reason: 'Direction différente du ticket.' });
          continue;
        }
        const matchingContract = market.contracts.find(c => String(c.contract_type || '').toUpperCase() === String(market.recommendedContractType || '').toUpperCase());
        if (!matchingContract) {
          addBotLog(`${market.display_name} · signal ${signal.direction} refusé : contrat exact indisponible.`);
          journalTraderEvent('signal.rejected', { symbol: market.symbol, direction: signal.direction, reasonCode: 'OPTION_NOT_ALLOWED', contractType: market.recommendedContractType, candleEpoch: last.epoch });
          if (traderState === 'SIGNAL') setTraderState('WATCHING', { reason: 'Contrat indisponible.' });
          continue;
        }
        const ageSeconds = serverTime - (last.epoch + 60);
        if (ageSeconds < 0 || ageSeconds > 30) {
          addBotLog(`${market.display_name} · signal ${signal.direction} refusé : bougie trop ancienne (${Math.round(ageSeconds)} s).`);
          journalTraderEvent('signal.rejected', { symbol: market.symbol, direction: signal.direction, reasonCode: 'STALE_SIGNAL', ageSeconds, candleEpoch: last.epoch });
          if (traderState === 'SIGNAL') setTraderState('WATCHING', { reason: 'Signal périmé.' });
          continue;
        }
        addBotLog(`${market.display_name} · NOUVEAU CANDIDAT ${signal.direction} · ${matchingContract.contract_type} · ${signal.reason}`);
        $('botProgress').textContent = `${market.display_name} : nouveau candidat ${signal.direction}. Contrôle hors échantillon, proposition Deriv et RiskEngine en cours.`;
        $('botState').textContent = 'Validation du candidat';
        const executed = await executeForexCandidate(market, signal, market.research, serverTime, runId);
        if (!executed && botRunning && traderState === 'SIGNAL') setTraderState('WATCHING', { reason: 'Candidat non exécuté.' });
        if (executed || !botRunning || runId !== botRunId) break;
      } catch (error) {
        journalTraderEvent('watch.error', { symbol: market.symbol, reasonCode: 'WATCH_CYCLE_ERROR', reason: error.message, at: Date.now() });
        if (botRunning && runId === botRunId) addBotLog(`${market.display_name} · surveillance suspendue pour ce cycle : ${error.message}`);
      }
    }
    if (botRunning && runId === botRunId) await wait(selectedEngine==='synthetic'?1000:TRADER_POLL_MS);
  }
}

function emergencyStop({ guardStop = false } = {}) {
  if (!['IDLE','STOPPED','BLOCKED'].includes(traderState)) setTraderState('STOPPED', { reason: 'USER_STOP' });
  const wasScanning = scanBusy;
  if (activeTraderSession && activeTraderSession.status !== 'STOPPED') {
    activeTraderSession.status = 'STOPPED'; activeTraderSession.stopCode = 'USER_STOP'; activeTraderSession.stoppedAt = Date.now();
    journalTraderEvent('session.stopped', { code: 'USER_STOP', stoppedAt: activeTraderSession.stoppedAt, trades: activeTraderSession.trades });
  }
  if (wasScanning) scanStopRequested = true;
  botRunning = false;
  for (const id of ['riskStake','riskDailyLoss','riskDrawdown','riskDailyTrades','riskSessionTrades','riskSessionDuration','riskTicketTtl','riskQuoteAge','riskPriceTolerance']) if ($(id)) $(id).disabled = false;
  updateDemoExecutionAvailability();
  stopRequestedByUser = !guardStop;
  botRunId++;
  syntheticFeedReady.clear();syntheticTickBuffers.clear();
  const ids = [...new Set(botSubscriptionIds)];
  botSubscriptionIds = [];
  traderMarkets = [];
  if (publicSocket?.readyState === WebSocket.OPEN) {
    for (const id of ids) publicSocket.send(JSON.stringify({ forget: id }));
  }
  $('botState').textContent = 'Arrêté'; $('botState').classList.remove('active');
  $('botProgress').textContent = openContracts.size ? `Bot arrêté : aucune nouvelle entrée. Le suivi de ${openContracts.size} contrat(s) ouvert(s) continue jusqu’à leur clôture Deriv.` : wasScanning ? 'Arrêt demandé : le scan en cours termine sa requête actuelle, puis s’interrompt. Aucune nouvelle surveillance ne sera lancée.' : 'Bot arrêté : aucune nouvelle analyse ni entrée ne sera lancée. Le flux du graphique reste actif.';
  updateOpenPositionControls();
  if (!scanBusy && !openContracts.size && !executionInProgress) { $('botPanel').classList.add('hidden'); $('botMonitorOverlay')?.classList.add('hidden'); document.body.classList.remove('modal-open'); }
  addBotLog(`STOP BOT : ${wasScanning ? 'annulation du scan demandée' : 'surveillance stoppée'} ; le flux du graphique reste actif.`);
  if (!openContracts.size && !executionInProgress && activeTraderSession && traderState !== 'BLOCKED') finalizeTraderSession('USER_STOP');
  if (!openContracts.size && !executionInProgress && botSessionElapsedTimer){window.clearInterval(botSessionElapsedTimer);botSessionElapsedTimer=null;}
  if(executionInProgress){$('botState').textContent='ARRÊT EN ATTENTE DE CONFIRMATION';$('botProgress').textContent='Aucune nouvelle entrée ne sera lancée. Le BOT attend la réponse de la requête en cours pour vérifier qu’aucun contrat n’a été ouvert.';$('botMonitorOverlay')?.classList.remove('hidden');}
  toast('STOP BOT : arrêt demandé. Aucun nouvel ordre ne sera autorisé.');
}

$('timeframes').addEventListener('click', event => { const button = event.target.closest('button[data-tf]'); if (!button) return; document.querySelectorAll('.timeframes button').forEach(x => x.classList.toggle('active', x === button)); timeframe = button.dataset.tf; const selected = activeSymbols.find(x => x.symbol === chartSymbol); if (selected) subscribeChart(selected); else toast(`Unité ${timeframe} sélectionnée ; attente du flux Deriv.`); });
function switchChartForEngine(engine) {
  const candidates = activeSymbols.filter(item => marketMatchesEngine(item, engine));
  const chosen = engine === 'forex' ? candidates.find(isPriorityForexMarket) : candidates[0];
  if (!chosen) return;
  chartSymbol = chosen.symbol;
  $('symbolName').textContent = chosen.display_name;
  $('symbolCode').textContent = chosen.symbol;
  if (publicSocket?.readyState === WebSocket.OPEN) subscribeChart(chosen.symbol);
}
// Parcours unifié : aucun sélecteur de moteur ni de mode manuel/auto dans l'interface.
let radarHistoryEntry = false;
function stopActiveScanner() {
  if (!unifiedScanActive && !scanBusy) { toast('Aucun scan manuel actif.'); return; }
  scanStopRequested = true;
  for (const [id, item] of pending) if (item.scanRequest) {
    clearTimeout(item.timer); pending.delete(id); item.reject(new Error('SCAN_STOPPED_BY_USER'));
  }
  radarLog('Arrêt demandé : requête en cours annulée, aucune nouvelle tâche ne sera lancée.', 'error');
  $('radarStop').disabled = true;
  $('radarElapsed').textContent = 'ARRÊT EN COURS · sauvegarde des résultats partiels';
}
$('closeRadar')?.addEventListener('click',()=>{ closeScannerRadar(); if(unifiedScanActive||scanBusy) toast('Fenêtre fermée ; le scan continue. Utilise ARRÊTER LE SCAN pour l’interrompre.'); });
$('radarStop')?.addEventListener('click',stopActiveScanner);
$('scannerOverlay')?.addEventListener('click',event=>{if(event.target===$('scannerOverlay'))closeScannerRadar();});
document.addEventListener('keydown',event=>{if(event.key==='Escape'&&!$('scannerOverlay')?.classList.contains('hidden'))closeScannerRadar();});
window.addEventListener('popstate',()=>{if(!$('scannerOverlay')?.classList.contains('hidden'))closeScannerRadar();radarHistoryEntry=false;});
$('closeReport')?.addEventListener('click',closeReportOverlay);
document.querySelectorAll('[data-export-scan]').forEach(button=>button.addEventListener('click',()=>exportScannerReport(button.dataset.exportScan)));$('reportReturn')?.addEventListener('click',closeReportOverlay);$('reportBack')?.addEventListener('click',()=>{closeReportOverlay();$('scannerPanel').scrollIntoView({behavior:'smooth',block:'start'});});
$('reportOverlay')?.addEventListener('click',event=>{if(event.target===$('reportOverlay'))closeReportOverlay();});
$('scanBtn').addEventListener('click', () => { if (unifiedScanActive) { $('scannerOverlay').classList.remove('hidden'); document.body.classList.add('modal-open'); if (!radarHistoryEntry) { history.pushState({ ...(history.state||{}), leoGoldXScannerRadar:true }, ''); radarHistoryEntry=true; } return; } if (!globalResearchDataReady || globalResearchWorkerRunning || botRunning || openContracts.size || executionInProgress || traderState==='BLOCKED') { toast('Le Global Scanner doit avoir validé son cycle et libéré la main avant le scan manuel.'); return; } scanAllSixMarkets(); });
// Recherche Global liée à la session PWA : heartbeat tant que l’application est ouverte.
$('tradeBtn').addEventListener('click', () => {
  const ticket=getUserTicketMarket();
  if (!ticket) return toast('Ticket invalide : sélectionne un marché, un contrat et une durée proposés par le Scanner.');
  const stake=readNumber('riskStake');
  if (!Number.isFinite(stake)||stake<=0) return toast('Renseigne ta mise personnelle dans Limites de risque avant de commander le BOT.');
  selectedEngine=ticket.engine;
  selectedSymbols=new Set([ticket.item.symbol]);
  if(ticket.engine==='synthetic'){if(!applySyntheticScannerCandidate(ticket.item))return;}else if(!applyScannerCandidate(ticket.item,ticket.index))return;
  renderScanResults();
  startTrader([ticket.item],'manual');
});
$('marketSearch').addEventListener('input', renderScanResults);
for (const id of ['ticketMarket','ticketContract','ticketDuration','ticketStrategy']) $(id)?.addEventListener('change', () => { if(id==='ticketMarket') selectedSymbols=new Set([$('ticketMarket').value]); renderUserTicketForm(); });
$('riskStake')?.addEventListener('input', renderUserTicketForm);
$('emergencyBtn').addEventListener('click', emergencyStop);
$('closeBotMonitor')?.addEventListener('click', () => { if(botRunning || openContracts.size){$('botMonitorOverlay')?.classList.add('hidden');if(!$('reportOverlay')?.classList.contains('hidden')||!$('scannerOverlay')?.classList.contains('hidden'))document.body.classList.add('modal-open');else document.body.classList.remove('modal-open');return;} $('botMonitorOverlay')?.classList.add('hidden');$('botPanel')?.classList.add('hidden');if(!$('reportOverlay')?.classList.contains('hidden')||!$('scannerOverlay')?.classList.contains('hidden'))document.body.classList.add('modal-open');else document.body.classList.remove('modal-open'); });
$('enableDemoTrading')?.addEventListener('change', () => { if ($('enableDemoTrading').checked && accountKind(account) !== 'DÉMO') { $('enableDemoTrading').checked = false; toast('Les ordres automatiques sont autorisés uniquement sur un compte Démo.'); } else { updateDemoExecutionAvailability(); toast($('enableDemoTrading').checked ? 'Exécution Démo activée sous réserve des limites et validations.' : 'Exécution désactivée.'); } });
$('acknowledgePortfolioBtn')?.addEventListener('click', () => {
  if (!window.confirm('As-tu vérifié directement dans le portefeuille Deriv que toutes les positions et transactions incertaines sont identifiées et qu’aucune position inconnue ne reste ouverte ?')) return;
  const stats = readSessionStats(); stats.uncertain = false; saveSessionStats(stats);
  if (traderState === 'BLOCKED') setTraderState('STOPPED', { userConfirmedPortfolio: true });
  toast('Vérification confirmée. Le RiskEngine pourra réévaluer les prochains signaux.');
});
$('logoutBtn')?.addEventListener('click', async () => {
  if (openContracts.size) return toast('Déconnexion refusée : attends la clôture confirmée des contrats ouverts pour conserver leur suivi.');
  emergencyStop();
  try { await api('/api/logout', { method: 'POST', body: '{}' }); }
  catch (error) { toast(`Déconnexion : ${error.message}`); return; }
  if (accountSocket) { accountSocket.onclose = null; accountSocket.close(); accountSocket = null; }
  account = null; accountConnected = false; accountReconnectAttempts = 0;
  $('balance').textContent = '—'; $('accountIdLabel').textContent = 'Aucun compte sélectionné'; $('accountSafety').textContent = 'Trading désactivé';
  $('logoutBtn').classList.add('hidden'); $('connectionAction').textContent = 'Connexion ↗'; $('connectionAction').href = '/connect';
  updateDemoExecutionAvailability(); setConnection('offline', 'Déconnecté'); toast('Compte Deriv déconnecté.');
});
// Le lien Connexion utilise sa navigation HTML native vers /connect : aucun gestionnaire JS ne bloque le clic.
function tradeHistoryLatency(field, engine = null) {
  const values = readTradeHistory().filter(row=>!engine||(row.engine||'forex')===engine).map(row => Number(row[field])).filter(value => Number.isFinite(value) && value >= 0).sort((a,b)=>a-b);
  const percentile = q => values.length ? values[Math.max(0, Math.ceil(values.length*q)-1)] : null;
  return { count: values.length, p50: percentile(0.50), p95: percentile(0.95), p99: percentile(0.99) };
}
function tradeHistorySummary(engine = null) {
  const history = readTradeHistory().filter(row=>!engine||(row.engine||'forex')===engine);
  const closed = history.filter(item => item.status !== 'OPEN' && item.profit != null && Number.isFinite(Number(item.profit)));
  const wins = closed.filter(item => Number(item.profit) > 0).length;
  const losses = closed.filter(item => Number(item.profit) < 0).length;
  const net = closed.reduce((sum, item) => sum + Number(item.profit), 0);
  return { history, closed, wins, losses, net };
}
const pageContent = {
  trades: { title: 'Contrats ouverts du BOT', message: () => `${openContracts.size} contrat(s) du BOT actuellement suivi(s). STOP BOT bloque les nouvelles entrées sans fermer un contrat déjà ouvert.`, note: 'Les positions sont suivies depuis les confirmations Deriv. La déconnexion du compte est bloquée tant qu’un contrat suivi reste ouvert.', cards: [['CONTRATS OUVERTS', () => openContracts.size], ['UNIVERS', 'Forex + Synthetic'], ['COMPTE', () => account ? accountKind(account) : 'Non connecté'], ['SOLDE CONFIRMÉ', () => $('balance').textContent || '—']] },
  history: { title: 'Historique du BOT', message: () => { const all=tradeHistorySummary(),f=tradeHistorySummary('forex'),y=tradeHistorySummary('synthetic');return `${all.history.length} contrat(s) enregistrés · Forex ${f.history.length} · Synthetic ${y.history.length}. Les transactions manuelles hors BOT ne sont pas incluses.`; }, note: () => { const latest=readTradeHistory().slice(-8).reverse();return latest.length?latest.map(item=>`${String(item.engine||'forex').toUpperCase()} · ${item.symbol} ${item.direction} · ${item.strategyName||'—'} · ${item.duration??item.durationMinutes??'?'}${item.durationUnit||'m'} · mise ${Number(item.stake||0).toFixed(2)} · payout ${item.payout==null?'n/d':Number(item.payout).toFixed(2)} · ${item.status} · ${item.profit==null?(item.status==='OPEN'?'résultat en attente':'résultat inconnu'):`${Number(item.profit).toFixed(2)} ${account?.currency||''}`}`).join('\n'):'Aucun contrat du BOT enregistré.'; }, cards: [['CONTRATS', () => readTradeHistory().length], ['FOREX', () => tradeHistorySummary('forex').history.length], ['SYNTHETIC', () => tradeHistorySummary('synthetic').history.length], ['OUVERTS', () => readTradeHistory().filter(x => x.status === 'OPEN').length]] },
  stats: { title: 'Statistiques séparées Forex / Synthetic', message: () => { const f=tradeHistorySummary('forex'),y=tradeHistorySummary('synthetic'),df=f.wins+f.losses,dy=y.wins+y.losses,proposal=tradeHistoryLatency('latencyProposalRequestMs'),buy=tradeHistoryLatency('latencyBuyAckMs'),fmt=x=>x==null?'n/d':`${Math.round(x)} ms`;return `FOREX : ${f.closed.length} clôturé(s), ${df?`${(f.wins/df*100).toFixed(1)} %`:'taux n/d'}, net ${f.net.toFixed(2)}. SYNTHETIC : ${y.closed.length} clôturé(s), ${dy?`${(y.wins/dy*100).toFixed(1)} %`:'taux n/d'}, net ${y.net.toFixed(2)}. Latence proposition p50/p95 ${fmt(proposal.p50)}/${fmt(proposal.p95)} · achat→ACK ${fmt(buy.p50)}/${fmt(buy.p95)}.`; }, note: 'Les journaux et statistiques sont segmentés par univers. Les latences sont mesurées localement sur les réponses WebSocket reçues ; elles ne constituent pas une certification HFT. Les performances passées ne garantissent pas les résultats futurs.', cards: [['FOREX · TRADES', () => tradeHistorySummary('forex').closed.length], ['FOREX · P&L', () => `${tradeHistorySummary('forex').net.toFixed(2)} ${account?.currency || ''}`], ['SYNTHETIC · TRADES', () => tradeHistorySummary('synthetic').closed.length], ['SYNTHETIC · P&L', () => `${tradeHistorySummary('synthetic').net.toFixed(2)} ${account?.currency || ''}`], ['PROPOSITION P95', () => { const x=tradeHistoryLatency('latencyProposalRequestMs').p95; return x==null?'n/d':`${Math.round(x)} ms`; }], ['ACHAT→ACK P95', () => { const x=tradeHistoryLatency('latencyBuyAckMs').p95; return x==null?'n/d':`${Math.round(x)} ms`; }]] }
};

function exportScannerReport(format = 'json') {
  const report = { app:'leoGoldX', build:APP_BUILD, scanId:currentScanId, engine:'combined', issuedAt:currentScanIssuedAt, exportedAt:new Date().toISOString(), analyzed:{forex:scanResults,synthetic:scanSyntheticResults}, rejected:{forex:scanRejections,synthetic:scanSyntheticRejections}, disclaimer:'Rapport de recherche. Une mesure directionnelle Synthetic ne constitue pas une validation contractuelle ni une autorisation d’exécution.' };
  let content, mime, extension;
  if(format==='csv') {
    const rows=[];
    for(const market of [...scanResults,...scanSyntheticResults]) {
      if(market.researchOnly) {
        for(const strategy of market.strategyReports||[]) for(const contract of strategy.contractReports||[]) rows.push({engine:'synthetic',market:market.display_name,symbol:market.symbol,strategy:strategy.strategyName,contractType:contract.contractType,semanticType:contract.semanticType,contractFamily:contract.contractFamily,direction:contract.direction,horizon:`${contract.duration}${contract.durationUnit}`,barrier:contract.barrier||'',barrierMultiple:contract.barrierMultiple??'',trainSignals:contract.research.train.signals,testSignals:contract.research.test.signals,testWins:contract.research.test.wins,testWinRate:contract.research.test.winRate,wilsonLower99:contract.research.test.wilsonLower99,walkForwardStatus:contract.walkForward?.status||'NOT_RUN',walkForwardFolds:contract.walkForward?.validatedFolds??0,walkForwardSignals:contract.walkForward?.aggregate?.signals??0,walkForwardNetUnits:contract.walkForward?.aggregate?.netUnits??null,walkForwardWilsonLower99:contract.walkForward?.aggregate?.wilsonLower99??null,payout:contract.quote?.payout??null,expectedNetPerStake:contract.economics?.expectedNetPerStake??null,status:contract.economics?.approved?'RESEARCH_ECONOMICS_PASS':'RESEARCH_ONLY',executionAuthorized:false});
      } else rows.push({engine:'forex',market:market.display_name,symbol:market.symbol,strategy:market.strategyName,contractType:market.recommendedContractType,horizon:market.durationMinutes,trainSignals:market.research?.train?.signals,testSignals:market.research?.test?.signals,testWins:market.research?.test?.wins,testWinRate:market.research?.test?.winRate,wilsonLower99:market.research?.test?.wilsonLowerBound,walkForwardStatus:market.walkForward?.status||'SEE_JSON_REPORT',walkForwardFolds:market.walkForward?.validatedFolds??null,walkForwardSignals:market.walkForward?.aggregate?.signals??null,walkForwardNetUnits:market.walkForward?.aggregate?.netUnits??null,walkForwardWilsonLower99:market.walkForward?.aggregate?.wilsonLowerBound??null,status:'SCANNER_CANDIDATE',executionAuthorized:false});
    }
    const columns=['engine','market','symbol','strategy','contractType','semanticType','contractFamily','direction','horizon','barrier','barrierMultiple','trainSignals','testSignals','testWins','testWinRate','wilsonLower99','walkForwardStatus','walkForwardFolds','walkForwardSignals','walkForwardNetUnits','walkForwardWilsonLower99','payout','expectedNetPerStake','status','executionAuthorized'];
    const q=value=>`"${String(value??'').replaceAll('"','""')}"`;
    content=[columns.join(','),...rows.map(row=>columns.map(column=>q(row[column])).join(',')),...[...scanRejections.map(row=>({...row,engine:'forex'})),...scanSyntheticRejections.map(row=>({...row,engine:'synthetic'}))].map(row=>{const rejected={engine:row.engine||'forex',market:row.display_name||'',symbol:row.symbol||'',strategy:'',horizon:'',trainSignals:'',testSignals:'',testWins:'',testWinRate:'',wilsonLower95:'',status:`REJECTED: ${row.reason||'raison indisponible'}`,executionAuthorized:false};return columns.map(column=>q(rejected[column])).join(',');})].join('\r\n'); mime='text/csv;charset=utf-8'; extension='csv';
  } else { content=JSON.stringify(report,null,2); mime='application/json'; extension='json'; }
  const url=URL.createObjectURL(new Blob([content],{type:mime}));const link=document.createElement('a');link.href=url;link.download=`leoGoldX-scanner-${currentScanId||'report'}.${extension}`;document.body.append(link);link.click();link.remove();URL.revokeObjectURL(url);toast(`Rapport Scanner ${extension.toUpperCase()} exporté.`);
}

function exportTradeReport(format = 'json', engine = 'all') {
  const rows = readTradeHistory().filter(row=>engine==='all'||(row.engine||'forex')===engine);
  const fields = ['engine','contractId','symbol','direction','contractType','semanticType','contractFamily','barrier','barrierMultiple','proposalLongcode','strategyName','duration','durationUnit','durationMinutes','stake','payout','payoutMultiplier','status','profit','openedAt','closedAt','currency','latencySignalToProposalMs','latencyProposalToBuyMs','latencyProposalRequestMs','latencyBuyAckMs'];
  let content, mime, extension;
  if (format === 'csv') {
    const quote = value => `"${String(value ?? '').replaceAll('"','""')}"`;
    content = [fields.join(','), ...rows.map(row => fields.map(field => quote(row[field])).join(','))].join('\r\n'); mime = 'text/csv;charset=utf-8'; extension = 'csv';
  } else { content = JSON.stringify({ app: 'leoGoldX', exportedAt: new Date().toISOString(), accountType: account ? accountKind(account) : 'UNKNOWN', source: 'journal local + événements serveur synchronisés', analytics: lastJournalAnalytics, trades: rows.map(({accountId, ...trade})=>trade) }, null, 2); mime = 'application/json'; extension = 'json'; }
  const url = URL.createObjectURL(new Blob([content], { type: mime })); const link = document.createElement('a'); link.href = url; link.download = `leoGoldX-trades-${engine}-${new Date().toISOString().slice(0,10)}.${extension}`; document.body.append(link); link.click(); link.remove(); URL.revokeObjectURL(url);
  toast(`Export ${extension.toUpperCase()} ${engine} préparé · ${rows.length} contrat(s).`);
}
let lastPageTrigger = null;
function closePageModal() { $('pageOverlay').classList.add('hidden'); document.querySelectorAll('[data-page]').forEach(x => x.classList.toggle('active', x.dataset.page === 'home')); lastPageTrigger?.focus(); }
document.querySelectorAll('[data-page]').forEach(button => button.addEventListener('click', () => {
  lastPageTrigger = button;
  document.querySelectorAll('[data-page]').forEach(x => x.classList.toggle('active', x === button));
  if (button.dataset.page === 'home') { closePageModal(); return; }
  const content = pageContent[button.dataset.page]; const resolveContent = value => typeof value === 'function' ? value() : value; $('pageTitle').textContent = content.title; $('pageMessage').textContent = resolveContent(content.message); $('pageNote').textContent = resolveContent(content.note);
  const details = $('pageDetails'); if (details) details.replaceChildren();
  for (const [label, value] of content.cards) { if (!details) break; const card = document.createElement('div'); card.className = 'detail-card'; const small = document.createElement('small'); small.textContent = label; const strong = document.createElement('strong'); strong.textContent = typeof value === 'function' ? value() : value; card.append(small, strong); details.append(card); }
  if (['history','stats'].includes(button.dataset.page)) {
    const actions = document.createElement('div'); actions.className = 'export-actions';
    for(const engine of ['all','forex','synthetic'])for(const format of ['json','csv']){const exportButton=document.createElement('button');exportButton.type='button';exportButton.className='secondary-button';exportButton.textContent=`Exporter ${engine==='all'?'TOUT':engine.toUpperCase()} ${format.toUpperCase()}`;exportButton.addEventListener('click',()=>exportTradeReport(format,engine));actions.append(exportButton);}
    details?.append(actions);
  }
  $('pageOverlay').classList.remove('hidden'); $('closePage').focus();
}));
$('closePage')?.addEventListener('click', closePageModal);
$('pageOverlay').addEventListener('click', event => { if (event.target === $('pageOverlay')) closePageModal(); });
document.addEventListener('keydown', event => { if (event.key === 'Escape' && !$('pageOverlay').classList.contains('hidden')) closePageModal(); });
window.addEventListener('resize', drawChart);
if ('serviceWorker' in navigator) navigator.serviceWorker.register('/service-worker.js').catch(() => {});
try { const savedContracts = JSON.parse(localStorage.getItem('leoGoldX.openContracts.v1') || '[]'); if (Array.isArray(savedContracts)) for (const item of savedContracts) if (item?.contractId) openContracts.set(String(item.contractId), item); } catch {}
if ($('botOpenCount')) $('botOpenCount').textContent = String(openContracts.size); if($('botTradesDone'))$('botTradesDone').textContent=String(activeTraderSession?.trades||0);
updateRiskSessionStatus(); updateOpenPositionControls();
connectPublicFeed(); refreshAccount();
// Recherche Global : active uniquement pendant une session PWA ouverte.
let globalResearchHeartbeatTimer = null;
async function startGlobalResearchSession() {
  if (botRunning || scanBusy || openContracts.size) return;
  globalResearchWorkerRunning = true;
  if ($('scanBtn')) $('scanBtn').disabled = true;
  try {
    await api('/api/global-research-worker/start', { method: 'POST', body: '{}' });
    if (globalResearchHeartbeatTimer) window.clearInterval(globalResearchHeartbeatTimer);
    globalResearchHeartbeatTimer = window.setInterval(() => {
      api('/api/global-research-worker/heartbeat', { method: 'POST', body: '{}' }).catch(() => {});
    }, 5000);
  } catch (error) { globalResearchWorkerRunning = false; globalResearchDataReady = false; if($('scanBtn'))$('scanBtn').disabled=true; console.warn('[GlobalResearch] Session non démarrée:', error.message); }
}
function stopGlobalResearchSession() {
  if (globalResearchHeartbeatTimer) window.clearInterval(globalResearchHeartbeatTimer);
  globalResearchHeartbeatTimer = null;
  if (globalResearchStatusTimer) window.clearInterval(globalResearchStatusTimer);
  globalResearchStatusTimer = null;
  // Best effort à la fermeture ; le watchdog serveur stoppe aussi si Android tue la PWA.
  fetch('/api/global-research-worker/stop', { method: 'POST', body: '{}', headers: { 'content-type': 'application/json' }, keepalive: true }).catch(() => {});
}
let globalResearchStatusTimer = null, globalResearchLastLogKey = '', globalResearchLogRows = [], globalResearchSeenMessages = new Set(), globalResearchDataReady = false, globalResearchWorkerRunning = false;
try { const savedGlobalLog = JSON.parse(localStorage.getItem('leoGoldX.globalResearchLog.v1') || '[]'); if (Array.isArray(savedGlobalLog)) { globalResearchLogRows = savedGlobalLog.filter(row => row && row.message).slice(-100); globalResearchSeenMessages = new Set(globalResearchLogRows.map(row => `${row.tone}|${row.message}`)); } } catch {}
function globalResearchAddLog(message, tone='info') {
  if (!message) return;
  const stamp = new Date().toLocaleTimeString('fr-FR', { hour12:false });
  const key = `${tone}|${message}`;
  if (globalResearchSeenMessages.has(key)) return;
  globalResearchSeenMessages.add(key); globalResearchLastLogKey = key;
  if (globalResearchSeenMessages.size > 500) globalResearchSeenMessages = new Set([...globalResearchSeenMessages].slice(-250));
  globalResearchLogRows.push({ stamp, message: String(message), tone });
  globalResearchLogRows = globalResearchLogRows.slice(-100);
  try { localStorage.setItem('leoGoldX.globalResearchLog.v1', JSON.stringify(globalResearchLogRows)); } catch {}
  const log = $('globalWorkerLog'); if (!log) return;
  log.replaceChildren(...globalResearchLogRows.slice(-8).map(row => {
    const p = document.createElement('p'); p.className = row.tone; p.textContent = `[${row.stamp}] ${row.message}`; return p;
  }));
}
function globalResearchTaskKey(engine, row={}) {
  const duration = engine === 'forex' ? row.durationMinutes : row.duration;
  return [String(row.strategyId||''),String(row.contractType||'').toUpperCase(),String(row.direction||'').toUpperCase(),duration,engine==='forex'?'m':String(row.durationUnit||''),row.barrierMultiple==null?'':Number(row.barrierMultiple),row.semanticType||''].join('|');
}
function isGlobalMarketMatrixValid(market) {
  if (!market || market.baseComplete !== true || !Array.isArray(market.results) || !Array.isArray(market.expectedTasks) || !market.expectedTasks.length || market.results.length !== market.expectedTasks.length) return false;
  if (!/^[a-f0-9]{64}$/.test(String(market.researchFingerprint||''))) return false;
  const expected = market.expectedTasks.map(task=>globalResearchTaskKey(market.engine,task));
  const actual = market.results.map(row=>globalResearchTaskKey(market.engine,row));
  if (new Set(expected).size !== expected.length || new Set(actual).size !== actual.length || expected.some(key=>!actual.includes(key))) return false;
  return market.results.every(row=>{
    const validStats = stats => stats && Number.isSafeInteger(stats.signals) && stats.signals>=0 && Number.isSafeInteger(stats.wins) && stats.wins>=0 && Number.isSafeInteger(stats.losses) && stats.losses>=0 && stats.wins+stats.losses===stats.signals && Number.isFinite(Number(stats.netUnits)) && Math.abs(Number(stats.netUnits)-(stats.wins-stats.losses))<1e-8 && (stats.winRate==null || (stats.signals>0 && Math.abs(Number(stats.winRate)-stats.wins/stats.signals)<1e-6));
    return row.engine===market.engine && row.symbol===market.symbol && ['RESEARCH_RESULT','INCREMENTAL_AGGREGATE','INSUFFICIENT_TEST_SIGNALS','INSUFFICIENT_SAMPLE'].includes(row.status) && validStats(row.train) && validStats(row.test);
  });
}
function renderGlobalResearchStatus(worker={}) {
  const status = String(worker.status || 'unknown').toLowerCase();
  globalResearchWorkerRunning = (Boolean(worker.running) && !['ready','completed'].includes(status)) || Boolean(worker.busy) || ['running','resuming','starting'].includes(status);
  const pill = $('globalWorkerState'), radar = $('globalRadar');
  const isRunning = (Boolean(worker.running) && !['ready','completed'].includes(status)) || ['running','resuming','starting'].includes(status) || Boolean(worker.busy);
  const isError = ['error'].includes(status) || Boolean(worker.lastError);
  const isDone = ['ready','completed'].includes(status);
  const report = worker.lastReport || worker.partialReport || null;
  const reportMarkets = Array.isArray(report?.markets) ? report.markets : [];
  globalResearchDataReady = status === 'ready' && reportMarkets.length === 6 && reportMarkets.filter(market=>market?.engine==='forex').length===3 && reportMarkets.filter(market=>market?.engine==='synthetic').length===3 && new Set(reportMarkets.map(market=>market?.symbol).filter(Boolean)).size===6 && reportMarkets.every(isGlobalMarketMatrixValid); 
  const scanButton = $('scanBtn');
  if (scanButton) { if (unifiedScanActive) { scanButton.disabled = false; scanButton.innerHTML = '<span>⌕</span> MONTRER LE SCAN EN COURS'; } else { scanButton.disabled = !globalResearchDataReady || isRunning || botRunning || openContracts.size>0; scanButton.innerHTML = globalResearchDataReady ? '<span>⌕</span> SCANNER LES 6 MARCHÉS' : '<span>⌕</span> DONNÉES GLOBAL EN COURS'; } }
  if (pill) { pill.textContent = isError ? 'ERREUR' : isRunning ? (status==='resuming'?'REPRISE':'EN RECHERCHE') : isDone ? 'MAIN LIBÉRÉE' : status==='partial' ? 'DONNÉES PARTIELLES · REPRISE' : 'EN PAUSE'; pill.className = `global-mini-pill ${isError?'error':isRunning?'running':isDone?'done':''}`; }
  if (radar) radar.classList.toggle('is-running', isRunning);
  if ($('globalWorkerCycle')) $('globalWorkerCycle').textContent = `Cycle ${Number(worker.cycle)||0}`;
  const streams = Object.values(worker.historyStreams || {});
  const storedRows = streams.reduce((sum, item) => sum + (Number(item.storedRows)||0), 0);
  const completeStreams = streams.filter(item => item.complete).length;
  const marketsDone = worker.partialReport?.markets?.length || worker.lastReport?.markets?.length || 0;
  const current = worker.currentMarket ? `Marché actif : ${worker.currentMarket}` : isRunning ? 'Recherche historique / préparation backtests' : isDone ? 'Cycle Global validé · Scanner manuel autorisé' : 'Aucun marché en cours';
  if (worker.lastError) globalResearchAddLog(`Erreur système : ${worker.lastError}`, 'error');
  for (const warning of [...(worker.partialReport?.warnings||[]), ...(worker.lastReport?.warnings||[])]) globalResearchAddLog(`Avertissement Global : ${warning}`, 'error');
  if (worker.currentResearchTask) { const task=worker.currentResearchTask; globalResearchAddLog(`${task.engine||'Recherche'} · ${task.symbol||'marché'} · ${task.phase||'backtest'} · tâche ${Number(task.completed||0)+1}/${task.total||'?'}`, 'info'); }
  if (globalResearchDataReady) { globalResearchAddLog('Données Global prêtes : historique initial et backtests terminés pour les six marchés. Main libérée pour le Scanner manuel.', 'success'); if(globalResearchHeartbeatTimer){window.clearInterval(globalResearchHeartbeatTimer);globalResearchHeartbeatTimer=null;} }
  else if (worker.lastSuccessAt && (!worker.lastCycleAt || worker.lastSuccessAt >= worker.lastCycleAt)) globalResearchAddLog(`Dernier cycle réussi · ${new Date(worker.lastSuccessAt).toLocaleTimeString('fr-FR',{hour12:false})}`, 'success');
  else if (worker.currentMarket) globalResearchAddLog(current);
  else if (isRunning) globalResearchAddLog('Récupération historique et backtests en cours');
  else if (worker.status === 'paused') globalResearchAddLog('Session en pause · checkpoints conservés');
  if (worker.partialReport?.warnings?.length) globalResearchAddLog(`Avertissement : ${worker.partialReport.warnings.at(-1)}`, 'error');
  if ($('globalWorkerMeta')) $('globalWorkerMeta').textContent = `Historique : ${storedRows.toLocaleString('fr-FR')} lignes · ${completeStreams}/${streams.length} flux complets · ${marketsDone}/6 marchés · ${globalResearchDataReady?'DONNÉES PRÊTES':'données en préparation'} · ${worker.nextRunAt ? 'prochain cycle '+new Date(worker.nextRunAt).toLocaleTimeString('fr-FR',{hour12:false}) : 'pas de cycle programmé'}`;
}
async function refreshGlobalResearchStatus() {
  try { const result = await api('/api/global-research-worker/status'); if (result?.worker) renderGlobalResearchStatus(result.worker); }
  catch (error) { globalResearchAddLog(`Service indisponible : ${error.message}`, 'error'); const pill=$('globalWorkerState'); if(pill){pill.textContent='HORS LIGNE';pill.className='global-mini-pill error';} $('globalRadar')?.classList.remove('is-running'); }
}
window.addEventListener('error', event => globalResearchAddLog(`Erreur JavaScript : ${event.message || 'erreur inconnue'}${event.filename ? ` · ${event.filename.split('/').at(-1)}:${event.lineno||0}` : ''}`, 'error'));
window.addEventListener('unhandledrejection', event => globalResearchAddLog(`Promesse système rejetée : ${event.reason?.message || String(event.reason || 'raison inconnue')}`, 'error'));
function startGlobalResearchStatusMonitor() {
  if (globalResearchStatusTimer) window.clearInterval(globalResearchStatusTimer);
  void refreshGlobalResearchStatus();
  globalResearchStatusTimer = window.setInterval(refreshGlobalResearchStatus, 4000);
}
window.addEventListener('pagehide', stopGlobalResearchSession);
window.addEventListener('beforeunload', stopGlobalResearchSession);
startGlobalResearchSession();
startGlobalResearchStatusMonitor();
