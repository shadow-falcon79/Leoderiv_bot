import test from 'node:test';
import assert from 'node:assert/strict';
import { extractActiveSymbols, normalizeSymbols, extractContracts, normalizeTick, marketMatchesEngine, extractCandles, normalizeCandles, isPriorityForexMarket, lastContinuousCandleSegment, mergeHistoricalCandlePages, collectHistoricalCandlePages } from '../public/deriv-market.js';

test('nouvelle réponse active_symbols Deriv utilise underlying_symbol', () => {
  const response = { msg_type: 'active_symbols', active_symbols: [
    { underlying_symbol: 'frxEURUSD', underlying_symbol_name: 'EUR/USD', market: 'forex', submarket: 'major_pairs', exchange_is_open: 1, is_trading_suspended: 0, pip_size: 4 },
    { underlying_symbol: 'R_100', underlying_symbol_name: 'Volatility 100 Index', market: 'synthetic_index', submarket: 'random_index', exchange_is_open: 1, is_trading_suspended: 0, pip_size: 2 },
    { underlying_symbol: 'CLOSED', underlying_symbol_name: 'Suspended', market: 'forex', is_trading_suspended: 1 }
  ] };
  const symbols = normalizeSymbols(extractActiveSymbols(response));
  assert.equal(symbols.length, 2);
  assert.equal(symbols[0].symbol, 'frxEURUSD');
  assert.equal(symbols[0].display_name, 'EUR/USD');
  assert.equal(symbols[1].symbol, 'R_100');
});

test('extractActiveSymbols accepte enveloppe data sans perdre le tableau', () => {
  const response = { msg_type: 'active_symbols', data: { active_symbols: [{ underlying_symbol: 'R_50' }] } };
  assert.equal(extractActiveSymbols(response)[0].underlying_symbol, 'R_50');
});

test('extractContracts lit contracts_for.available et distingue schéma inconnu', () => {
  assert.deepEqual(extractContracts({ msg_type: 'contracts_for', contracts_for: { available: [{ contract_type: 'CALL' }] } }), [{ contract_type: 'CALL' }]);
  assert.equal(extractContracts({ msg_type: 'contracts_for', echo_req: {} }), null);
  assert.deepEqual(extractContracts({ data: { contracts_for: { available: [] } } }), []);
});

test('normalizeTick accepte le code symbole moderne et le format historique', () => {
  assert.deepEqual(normalizeTick({ tick: { underlying_symbol: 'R_100', quote: '123.4', epoch: 10 } }), { symbol: 'R_100', quote: 123.4, epoch: 10 });
  assert.equal(normalizeTick({ tick: { symbol: 'R_50', quote: 99 } }).symbol, 'R_50');
  assert.equal(normalizeTick({ tick: { quote: 'bad' } }), null);
});

test('classification du marché respecte la séparation Forex / Synthetic', () => {
  assert.equal(marketMatchesEngine({ market: 'forex', submarket: 'major_pairs' }, 'forex'), true);
  assert.equal(marketMatchesEngine({ market: 'synthetic_index', submarket: 'volatility' }, 'synthetic'), true);
  assert.equal(marketMatchesEngine({ market: 'synthetic_index' }, 'forex'), false);
  assert.equal(marketMatchesEngine({ market: 'forex' }, 'synthetic'), false);
});

test('extraction et normalisation des bougies OHLC Deriv', () => {
  const response = { msg_type: 'candles', candles: [{ epoch: 100, open: '1.1', high: '1.2', low: '1.0', close: '1.15' }] };
  assert.deepEqual(normalizeCandles(extractCandles(response)), [{ epoch: 100, open: 1.1, high: 1.2, low: 1, close: 1.15 }]);
  assert.deepEqual(extractCandles({ data: { candles: [] } }), []);
  assert.equal(extractCandles({ msg_type: 'history' }), null);
});

test('univers Forex initial limité aux trois paires majeures choisies', () => {
  assert.equal(isPriorityForexMarket({ symbol: 'frxEURUSD', display_name: 'EUR/USD' }), true);
  assert.equal(isPriorityForexMarket({ symbol: 'frxGBPUSD', display_name: 'GBP/USD' }), true);
  assert.equal(isPriorityForexMarket({ symbol: 'frxUSDJPY', display_name: 'USD/JPY' }), true);
  assert.equal(isPriorityForexMarket({ symbol: 'frxAUDUSD', display_name: 'AUD/USD' }), false);
});


test('la recherche historique conserve le dernier segment M1 continu après une fermeture hebdomadaire', () => {
  const candles = [
    {epoch:100,open:1,high:1,low:1,close:1},
    {epoch:160,open:1,high:1,low:1,close:1},
    {epoch:220,open:1,high:1,low:1,close:1},
    {epoch:604900,open:1,high:1,low:1,close:1},
    {epoch:604960,open:1,high:1,low:1,close:1}
  ];
  assert.deepEqual(lastContinuousCandleSegment(candles,60).map(x=>x.epoch),[604900,604960]);
});


test('fusionne les pages historiques, déduplique et ignore les bougies non clôturées ou OHLC invalides', () => {
  const pages = [[
    {epoch:100,open:1,high:2,low:0.5,close:1.5},
    {epoch:160,open:1.5,high:2,low:1,close:1.7}
  ], [
    {epoch:160,open:1.5,high:2,low:1,close:1.7},
    {epoch:220,open:1.7,high:1.9,low:1.6,close:1.8},
    {epoch:280,open:1,high:0,low:2,close:1.5}
  ]];
  const merged = mergeHistoricalCandlePages(pages,60,300,10);
  assert.deepEqual(merged.map(x=>x.epoch),[100,160,220]);
});


test('la pagination continue après une page courte et atteint le volume demandé', async () => {
  const makePage = (start, count) => Array.from({length:count}, (_,i) => {
    const price = 1 + (start + i) / 100000;
    return {epoch:start + i * 60, open:price, high:price + 0.0001, low:price - 0.0001, close:price};
  });
  const pages = [makePage(100000,430), makePage(74200,430), makePage(48400,430)];
  let calls = 0;
  const result = await collectHistoricalCandlePages({
    requestPage: async () => pages[calls++] || [], granularity:60, serverTime:200000,
    pageSize:5000, maxCandles:1000, maxPages:10
  });
  assert.equal(result.pagesFetched,3);
  assert.equal(result.candles.length,1000);
  assert.equal(result.stopReason,'TARGET_REACHED');
  assert.equal(result.rawReceived,1290);
  assert.equal(result.duplicateCandles,0);
  assert.equal(result.invalidCandles,0);
});

test('la pagination s’arrête si le curseur ne progresse plus', async () => {
  const page = [{epoch:100,open:1,high:1.1,low:0.9,close:1}];
  const result = await collectHistoricalCandlePages({
    requestPage: async () => page, granularity:60, serverTime:1000,
    pageSize:5000, maxCandles:100, maxPages:10
  });
  assert.equal(result.pagesFetched,1);
  assert.equal(result.stopReason,'CURSOR_NOT_ADVANCING');
});


test('un statut exchange_is_open absent ou inconnu est traité fermé par sécurité', async()=>{
  const { normalizeSymbols } = await import('../public/deriv-market.js');
  assert.equal(normalizeSymbols([{underlying_symbol:'frxEURUSD',underlying_symbol_name:'EUR/USD',market:'forex'}])[0].exchange_is_open,false);
  assert.equal(normalizeSymbols([{underlying_symbol:'frxEURUSD',underlying_symbol_name:'EUR/USD',market:'forex',exchange_is_open:true}])[0].exchange_is_open,true);
});


test('statut de marché inconnu ou suspendu bloque le trading', async()=>{
  const { normalizeMarketTradingStatus } = await import('../public/deriv-market.js');
  assert.equal(normalizeMarketTradingStatus({exchange_is_open:true,is_trading_suspended:true}).open,false);
  assert.equal(normalizeMarketTradingStatus({exchange_is_open:'unknown'}).known,false);
  assert.equal(normalizeMarketTradingStatus({exchange_is_open:true}).open,true);
});

test('la pagination historique s’arrête dès que le checkpoint précédent est retrouvé', async () => {
  const { collectHistoricalCandlePages } = await import('../public/deriv-market.js');
  const calls = [];
  const makePage = (start) => Array.from({ length: 3 }, (_, index) => {
    const epoch = start + index * 60;
    return { epoch, open: 1, high: 1.2, low: 0.9, close: 1.1 };
  });
  const result = await collectHistoricalCandlePages({
    requestPage: async ({ end, count }) => { calls.push({ end, count }); return calls.length === 1 ? makePage(1000) : makePage(820); },
    granularity: 60, serverTime: 2000, pageSize: 3, maxCandles: 250000, maxPages: 50, stopBeforeEpoch: 900
  });
  assert.equal(result.stopReason, 'CHECKPOINT_REACHED');
  assert.equal(calls.length, 2);
});
