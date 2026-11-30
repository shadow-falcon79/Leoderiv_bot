import test from 'node:test';
import assert from 'node:assert/strict';
import { calculateSessionRiskMetrics } from '../public/session-risk-metrics.js';

test('le drawdown de session est calculé depuis le pic de la session, pas depuis la journée', () => {
  assert.deepEqual(calculateSessionRiskMetrics(4, 0), { valid: true, peakNet: 4, drawdown: 0 });
  assert.deepEqual(calculateSessionRiskMetrics(1, 4), { valid: true, peakNet: 4, drawdown: 3 });
  assert.deepEqual(calculateSessionRiskMetrics(-2, 4), { valid: true, peakNet: 4, drawdown: 6 });
});

test('un résultat de session invalide ne crée pas de métrique de risque', () => {
  assert.equal(calculateSessionRiskMetrics(Number.NaN, 0).valid, false);
  assert.equal(calculateSessionRiskMetrics(0, Number.NaN).valid, false);
});
