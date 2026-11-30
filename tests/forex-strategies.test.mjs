import test from 'node:test';
import assert from 'node:assert/strict';
import { evaluateForexMultiTimeframe, listForexStrategies } from '../public/forex-strategies.js';

function candles(count = 70) {
  return Array.from({ length: count }, (_, index) => {
    const close = 1.08 + index * 0.0002 + Math.sin(index / 3) * 0.00008;
    return { epoch: 1_700_000_000 + index * 900, open: close - 0.00005, high: close + 0.0001, low: close - 0.0001, close };
  });
}

test('stratégie Forex documentée comme recherche non validée', () => {
  const [strategy] = listForexStrategies();
  assert.equal(strategy.id, 'FX_MTF_EMA_PULLBACK_RSI_ATR_V1');
  assert.equal(strategy.status, 'RESEARCH_ONLY');
  assert.ok(strategy.entryRules.length >= 3);
});

test('stratégie MTF refuse les timeframes incomplets', async () => {
  const result = evaluateForexMultiTimeframe({ m15: candles(70), m5: candles(70) }, { lastCandlesClosed: true });
  assert.equal(result.status, 'NO_SIGNAL');
  assert.match(result.reason, /M1/);
});

test('stratégie MTF valide tendance M15, pullback M5 et cassure M1 concordants', async () => {
  const { FOREX_STRATEGIES } = await import('../public/forex-strategies.js');
  const m15 = Array.from({ length: 80 }, (_, i) => {
    const close = 1.1 + i * 0.0001 + Math.sin(i / 3) * 0.00005;
    return { epoch: 1_700_000_000 + i * 900, open: close - 0.00002, high: close + 0.0001, low: close - 0.0001, close };
  });
  const m5 = Array.from({ length: 100 }, (_, i) => {
    const close = 1.1 + i * 0.00004 + Math.sin(i * 1.7) * 0.00012;
    return { epoch: 1_700_042_000 + i * 300, open: close - 0.000015, high: close + 0.00008, low: close - 0.00008, close };
  });
  const { ema20 } = (() => {
    const closes = m5.map(x => x.close), mult = 2 / 21;
    let value = closes.slice(0, 20).reduce((a, b) => a + b, 0) / 20;
    for (const close of closes.slice(20)) value = (close - value) * mult + value;
    return { ema20: value };
  })();
  m5[m5.length - 1].low = ema20 - 0.00002;
  const m1 = Array.from({ length: 100 }, (_, i) => {
    const close = 1.1 + i * 0.00001;
    return { epoch: 1_700_072_000 + i * 60, open: close - 0.000005, high: close + 0.00002, low: close - 0.00002, close };
  });
  const previous = m1.at(-2).close;
  m1[m1.length - 1] = { epoch: m1.at(-1).epoch, open: previous, high: previous + 0.00012, low: previous - 0.00001, close: previous + 0.0001 };
  const result = evaluateForexMultiTimeframe({ m15, m5, m1 }, { lastCandlesClosed: true });
  assert.equal(result.status, 'CANDIDATE_SIGNAL');
  assert.equal(result.direction, 'RISE');
  assert.deepEqual(result.analysisTimeframes, ['M15', 'M5', 'M1']);
  assert.equal(result.strategyId, FOREX_STRATEGIES[0].id);
});
