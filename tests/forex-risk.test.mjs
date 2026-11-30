import test from 'node:test';
import assert from 'node:assert/strict';
import { DEFAULT_FOREX_RISK_POLICY, evaluateForexRisk } from '../public/forex-risk.js';

test('exécution bloquée par défaut', () => {
  const result = evaluateForexRisk({ accountType: 'DÉMO', stake: 1, openPositions: 0, tradesToday: 0, lossToday: 0, sessionDrawdown: 0, marketOpen: true, signalFresh: true, proposalValid: true, accountingCertain: true });
  assert.equal(result.approved, false);
  assert.match(result.reason, /verrouillée/);
  assert.equal(DEFAULT_FOREX_RISK_POLICY.executionEnabled, false);
});

test('refuse le compte réel sous politique démo', () => {
  const policy = { ...DEFAULT_FOREX_RISK_POLICY, executionEnabled: true, maxStake: 1, maxTradesPerDay: 5, maxLossPerDay: 10, maxSessionDrawdown: 5 };
  const result = evaluateForexRisk({ accountType: 'RÉEL', stake: 1, openPositions: 0, tradesToday: 0, lossToday: 0, sessionDrawdown: 0, marketOpen: true, signalFresh: true, proposalValid: true, accountingCertain: true }, policy);
  assert.match(result.reason, /Compte réel interdit/);
});

test('refuse la mise trop élevée et la martingale', () => {
  const policy = { ...DEFAULT_FOREX_RISK_POLICY, executionEnabled: true, maxStake: 1, maxTradesPerDay: 5, maxLossPerDay: 10, maxSessionDrawdown: 5 };
  const context = { accountType: 'DÉMO', stake: 2, openPositions: 0, tradesToday: 0, lossToday: 0, sessionDrawdown: 0, marketOpen: true, signalFresh: true, proposalValid: true, accountingCertain: true };
  assert.match(evaluateForexRisk(context, policy).reason, /Mise absente/);
  assert.match(evaluateForexRisk({ ...context, stake: 1 }, { ...policy, martingaleEnabled: true }).reason, /Martingale/);
});

test('autorise uniquement quand toutes les limites configurées sont satisfaites', () => {
  const policy = { ...DEFAULT_FOREX_RISK_POLICY, executionEnabled: true, maxStake: 1, maxTradesPerDay: 5, maxLossPerDay: 10, maxSessionDrawdown: 5 };
  const context = { accountType: 'DÉMO', stake: 1, openPositions: 0, tradesToday: 0, lossToday: 0, sessionDrawdown: 0, marketOpen: true, signalFresh: true, proposalValid: true, accountingCertain: true };
  assert.equal(evaluateForexRisk(context, policy).approved, true);
});

test('refuse des limites financières facultatives si elles sont renseignées sous la mise', () => {
  const policy = { ...DEFAULT_FOREX_RISK_POLICY, executionEnabled: true, maxStake: 3, maxTradesPerDay: 2, maxLossPerDay: 2, maxSessionDrawdown: 2 };
  const context = { accountType: 'DÉMO', stake: 3, openPositions: 0, tradesToday: 0, lossToday: 0, sessionDrawdown: 0, marketOpen: true, signalFresh: true, proposalValid: true, accountingCertain: true };
  assert.match(evaluateForexRisk(context, policy).reason, /couvrir au minimum une perte complète/);
});

test('autorise la phase de test sans plafonds quotidiens ni drawdown configurés', () => {
  const policy = { ...DEFAULT_FOREX_RISK_POLICY, executionEnabled: true, maxStake: 2, maxTradesPerDay: null, maxLossPerDay: null, maxSessionDrawdown: null };
  const context = { accountType: 'DÉMO', stake: 2, openPositions: 0, tradesToday: 200, lossToday: 50, sessionDrawdown: 50, marketOpen: true, signalFresh: true, proposalValid: true, accountingCertain: true };
  assert.equal(evaluateForexRisk(context, policy).approved, true);
});
