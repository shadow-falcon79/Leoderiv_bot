import test from 'node:test';
import assert from 'node:assert/strict';
import { runForexMultiTimeframeBacktest, selectBestForexDuration, selectBestForexDurationFromResults } from '../public/forex-backtest.js';

function series(count, step, base = 1.1) {
  return Array.from({ length: count }, (_, i) => {
    const close = base + i * step + Math.sin(i / 3) * step * 2;
    return { epoch: 1_700_000_000 + i * (step === 0.00001 ? 60 : step === 0.00004 ? 300 : 900), open: close - step / 5, high: close + step, low: close - step, close };
  });
}

test('backtest MTF refuse données insuffisantes', () => {
  const result = runForexMultiTimeframeBacktest({ m15: [], m5: [], m1: [] });
  assert.equal(result.status, 'INSUFFICIENT_DATA');
});

test('backtest MTF compare une durée séparée et décrit la méthode sans look-ahead', () => {
  const data = { m15: series(70, 0.0001), m5: series(200, 0.00004), m1: series(1000, 0.00001) };
  const result = runForexMultiTimeframeBacktest(data, { durationMinutes: 5, minimumTestSignals: 1 });
  assert.equal(result.durationMinutes, 5);
  assert.ok(result.train && result.test);
  assert.match(result.methodology, /sans look-ahead/);
  const selection = selectBestForexDuration(data, [1, 5, 15], { minimumTestSignals: 1 });
  assert.equal(selection.results.length, 3);
});

test('sélectionne la durée sur TRAIN puis vérifie TEST sans optimiser sur TEST', () => {
  const results = [
    { durationMinutes: 1, train: { wins: 40, losses: 20, netDirectionalUnits: 20, maxDrawdownDirectionalUnits: 5 }, test: { signals: 50, wins: 20, losses: 30, netDirectionalUnits: -10 }, status: 'RESEARCH_RESULT' },
    { durationMinutes: 5, train: { wins: 35, losses: 25, netDirectionalUnits: 10, maxDrawdownDirectionalUnits: 4 }, test: { signals: 50, wins: 30, losses: 20, netDirectionalUnits: 10 }, status: 'RESEARCH_RESULT' }
  ];
  const result = selectBestForexDurationFromResults(results, 30, 30);
  assert.equal(result.bestTrainingDuration.durationMinutes, 1);
  assert.equal(result.selected, null);
  assert.match(result.selectionBasis, /TRAIN_ONLY/);
});
