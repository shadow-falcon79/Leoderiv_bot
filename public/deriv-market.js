/* Normalisation des réponses du WebSocket Deriv Options (API nouvelle génération). */
function collectObjects(root, key, out = [], depth = 0) {
  if (!root || typeof root !== 'object' || depth > 6) return out;
  if (Array.isArray(root)) { for (const item of root) collectObjects(item, key, out, depth + 1); return out; }
  if (Object.prototype.hasOwnProperty.call(root, key)) out.push(root[key]);
  for (const childKey of ['data', 'result', 'response', 'payload']) {
    if (root[childKey] && typeof root[childKey] === 'object') collectObjects(root[childKey], key, out, depth + 1);
  }
  return out;
}

export function extractActiveSymbols(response) {
  const values = collectObjects(response, 'active_symbols');
  for (const value of values) if (Array.isArray(value)) return value;
  // Some gateway wrappers return the list itself under data/results.
  for (const key of ['data', 'result', 'response', 'payload']) {
    const value = response?.[key];
    if (Array.isArray(value) && value.some(x => x && (x.underlying_symbol || x.symbol))) return value;
  }
  return Array.isArray(response) ? response : [];
}


export function normalizeMarketTradingStatus(item) {
  if (!item || typeof item !== 'object') return { known: false, open: false, suspended: false, reason: 'Statut de marché absent.' };
  const raw = item.exchange_is_open;
  const known = raw === true || raw === false || raw === 1 || raw === 0 || raw === '1' || raw === '0';
  const suspended = item.is_trading_suspended === true || item.is_trading_suspended === 1 || item.is_trading_suspended === '1';
  const open = known && (raw === true || raw === 1 || raw === '1') && !suspended;
  return { known, open, suspended, reason: !known ? 'Statut exchange_is_open inconnu.' : suspended ? 'Marché suspendu par Deriv.' : open ? 'Marché ouvert.' : 'Marché fermé selon Deriv.' };
}

export function normalizeSymbols(raw) {
  if (!Array.isArray(raw)) return [];
  const seen = new Set();
  return raw.map(item => {
    if (!item || typeof item !== 'object') return null;
    const symbol = item.underlying_symbol ?? item.symbol ?? item.underlying ?? item.name;
    if (typeof symbol !== 'string' || !symbol.trim() || seen.has(symbol.trim())) return null;
    seen.add(symbol.trim());
    const suspended = item.is_trading_suspended === true || item.is_trading_suspended === 1 || item.is_trading_suspended === '1';
    return {
      symbol: symbol.trim(),
      display_name: String(item.underlying_symbol_name || item.display_name || item.name || symbol).trim(),
      market: String(item.market_display_name || item.market || item.underlying_symbol_type || 'Autres').trim(),
      submarket: String(item.submarket_display_name || item.submarket || item.subgroup || '').trim(),
      exchange_is_open: item.exchange_is_open === true || item.exchange_is_open === 1 || item.exchange_is_open === '1',
      is_trading_suspended: suspended,
      pip_size: Number.isFinite(Number(item.pip_size ?? item.pip)) ? Number(item.pip_size ?? item.pip) : null,
      trade_count: Number.isFinite(Number(item.trade_count)) ? Number(item.trade_count) : 0
    };
  }).filter(item => item && !item.is_trading_suspended);
}

export function extractContracts(response) {
  const values = collectObjects(response, 'contracts_for');
  for (const value of values) {
    if (Array.isArray(value?.available)) return value.available;
    if (Array.isArray(value?.contracts)) return value.contracts;
    if (Array.isArray(value)) return value;
  }
  for (const key of ['available', 'contracts']) {
    const valuesAtKey = collectObjects(response, key);
    for (const value of valuesAtKey) if (Array.isArray(value)) return value;
  }
  if (Array.isArray(response?.data)) return response.data;
  return null;
}

export function normalizeTick(message) {
  const tick = message?.tick || message?.data?.tick || message?.result?.tick;
  if (!tick) return null;
  const symbol = tick.underlying_symbol || tick.symbol;
  const quote = Number(tick.quote ?? tick.price);
  if (!symbol || !Number.isFinite(quote)) return null;
  return { symbol: String(symbol), quote, epoch: Number(tick.epoch || Date.now() / 1000) };
}

export function marketMatchesEngine(item, engine) {
  const market = `${item?.market || ''} ${item?.submarket || ''}`.toLowerCase();
  if (engine === 'forex') return /forex|currency|currencies|major\s*pairs|minor\s*pairs|exotic\s*pairs/.test(market);
  if (engine === 'synthetic') return /synthetic|derived|volatility|crash|boom|step|range\s*break/.test(market);
  return false;
}

export function extractCandles(response) {
  const values = collectObjects(response, 'candles');
  for (const value of values) if (Array.isArray(value)) return value;
  return null;
}

export function normalizeCandles(raw) {
  if (!Array.isArray(raw)) return [];
  return raw.map(candle => ({
    epoch: Number(candle?.epoch),
    open: Number(candle?.open),
    high: Number(candle?.high),
    low: Number(candle?.low),
    close: Number(candle?.close)
  }));
}


export function lastContinuousCandleSegment(candles, granularity) {
  if (!Array.isArray(candles) || !Number.isFinite(granularity) || granularity <= 0) return [];
  const ordered = candles.filter(c => Number.isFinite(Number(c?.epoch))).slice().sort((a,b)=>Number(a.epoch)-Number(b.epoch));
  if (!ordered.length) return [];
  let start = 0;
  for (let i=1;i<ordered.length;i++) if (Number(ordered[i].epoch)-Number(ordered[i-1].epoch)!==granularity) start=i;
  return ordered.slice(start);
}

export function mergeHistoricalCandlePages(pages, granularity, serverTime, maxCandles = Infinity) {
  if (!Array.isArray(pages) || !Number.isFinite(granularity) || granularity <= 0 || !Number.isFinite(serverTime)) return [];
  const byEpoch = new Map();
  for (const page of pages) {
    if (!Array.isArray(page)) continue;
    for (const candle of page) {
      const epoch = Number(candle?.epoch), open = Number(candle?.open), high = Number(candle?.high), low = Number(candle?.low), close = Number(candle?.close);
      if (!Number.isFinite(epoch) || epoch + granularity > serverTime || ![open, high, low, close].every(Number.isFinite)) continue;
      if (high < Math.max(open, close) || low > Math.min(open, close) || low > high) continue;
      byEpoch.set(epoch, { epoch, open, high, low, close });
    }
  }
  return [...byEpoch.values()].sort((a, b) => a.epoch - b.epoch).slice(-maxCandles);
}


/**
 * Fetches historical candle pages even when the API returns fewer candles than requested.
 * A short page is not proof that history is exhausted: only an empty page or a non-advancing
 * oldest epoch terminates pagination.
 */
export async function collectHistoricalCandlePages({ requestPage, granularity, serverTime, pageSize, maxCandles, maxPages, stopBeforeEpoch = null }) {
  if (typeof requestPage !== 'function' || !Number.isFinite(granularity) || granularity <= 0 ||
      !Number.isFinite(serverTime) || !Number.isInteger(pageSize) || pageSize < 1 ||
      !Number.isInteger(maxCandles) || maxCandles < 1 || !Number.isInteger(maxPages) || maxPages < 1) {
    throw new Error('Paramètres de pagination historique invalides.');
  }
  const pages = [];
  let end = 'latest';
  let previousOldest = Infinity;
  let stopReason = 'PAGE_LIMIT';
  for (let page = 0; page < maxPages; page++) {
    const raw = normalizeCandles(await requestPage({ end, count: pageSize }));
    if (!raw.length) { stopReason = 'EMPTY_PAGE'; break; }
    const epochs = raw.map(c => Number(c.epoch)).filter(Number.isFinite);
    if (!epochs.length) { stopReason = 'NO_VALID_EPOCH'; break; }
    const oldest = Math.min(...epochs);
    if (oldest >= previousOldest) { stopReason = 'CURSOR_NOT_ADVANCING'; break; }
    pages.push(raw);
    previousOldest = oldest;
    const merged = mergeHistoricalCandlePages(pages, granularity, serverTime, maxCandles);
    if (stopBeforeEpoch != null && Number.isFinite(Number(stopBeforeEpoch)) && oldest <= Number(stopBeforeEpoch)) { stopReason = 'CHECKPOINT_REACHED'; break; }
    if (merged.length >= maxCandles) { stopReason = 'TARGET_REACHED'; break; }
    end = String(Math.floor(oldest) - 1);
  }
  const candles = mergeHistoricalCandlePages(pages, granularity, serverTime, maxCandles);
  const raw = pages.flat();
  const seenEpochs = new Set();
  let duplicateCandles = 0, invalidCandles = 0, unclosedCandles = 0;
  for (const candle of raw) {
    const epoch = Number(candle?.epoch), open = Number(candle?.open), high = Number(candle?.high), low = Number(candle?.low), close = Number(candle?.close);
    if (Number.isFinite(epoch)) {
      if (seenEpochs.has(epoch)) duplicateCandles++;
      seenEpochs.add(epoch);
    }
    if (!Number.isFinite(epoch) || ![open, high, low, close].every(Number.isFinite) || high < Math.max(open, close) || low > Math.min(open, close) || low > high) invalidCandles++;
    else if (epoch + granularity > serverTime) unclosedCandles++;
  }
  return { candles, pagesFetched: pages.length, stopReason, requestedPerPage: pageSize, maxCandles,
    rawReceived: raw.length, duplicateCandles, invalidCandles, unclosedCandles,
    oldestEpoch: candles[0]?.epoch ?? null, newestEpoch: candles.at(-1)?.epoch ?? null };
}

export const FOREX_PRIORITY_PAIRS = Object.freeze(['EURUSD', 'GBPUSD', 'USDJPY']);
export function isPriorityForexMarket(item) {
  const combined = `${item?.symbol || ''} ${item?.display_name || ''}`.toUpperCase().replace(/[^A-Z]/g, '');
  return FOREX_PRIORITY_PAIRS.some(pair => combined.includes(pair));
}
