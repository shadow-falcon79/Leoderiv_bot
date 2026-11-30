import test from 'node:test';
import assert from 'node:assert/strict';
import { FOREX_STRATEGIES, evaluateForexStrategyLibrary, evaluateForexStrategy } from '../public/forex-strategies.js';
import { runForexMultiTimeframeBacktest } from '../public/forex-backtest.js';

function candles(count, step, start = 1_700_000_000, drift = 0.0001) {
  return Array.from({ length: count }, (_, i) => {
    const close = 1.1 + i * drift;
    return { epoch: start + i * step, open: close - drift / 2, high: close + drift, low: close - drift, close };
  });
}

test('la bibliothèque Forex expose plusieurs stratégies sans affectation fixe à une paire', () => {
  assert.ok(FOREX_STRATEGIES.length >= 3);
  assert.ok(FOREX_STRATEGIES.every(x => x.status === 'RESEARCH_ONLY'));
  assert.ok(FOREX_STRATEGIES.every(x => x.marketScope.toLowerCase().includes('forex')));
});

test('le Scanner peut évaluer toutes les stratégies du catalogue pour un même marché', () => {
  const series = { m15: candles(80, 900), m5: candles(100, 300), m1: candles(120, 60) };
  const results = evaluateForexStrategyLibrary(series, { lastCandlesClosed: true });
  assert.equal(results.length, FOREX_STRATEGIES.length);
  assert.ok(results.every(x => x.strategy.id && x.result.status));
});

test('une stratégie inconnue est refusée proprement', () => {
  const result = evaluateForexStrategy('UNKNOWN', {}, { lastCandlesClosed: true });
  assert.equal(result.status, 'NO_SIGNAL');
});

test('le backtest accepte un identifiant de stratégie explicite', () => {
  const series = { m15: candles(100, 900), m5: candles(300, 300), m1: candles(900, 60) };
  const result = runForexMultiTimeframeBacktest(series, { strategyId: FOREX_STRATEGIES[1].id, durationMinutes: 1, minimumTestSignals: 1 });
  assert.equal(result.strategyId, FOREX_STRATEGIES[1].id);
  assert.ok(result.train && result.test);
  assert.ok(result.test.byDirection.RISE && result.test.byDirection.FALL);
  assert.ok(result.test.byContract.PUT && result.test.byContract.CALL && result.test.byContract.PUTE && result.test.byContract.CALLE);
  assert.equal(result.test.byDirection.RISE.signals, result.test.byDirection.RISE.wins + result.test.byDirection.RISE.losses);
});
