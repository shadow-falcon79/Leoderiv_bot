import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { DEFAULT_FOREX_RISK_POLICY, evaluateForexRisk } from '../public/forex-risk.js';
const app = await readFile(new URL('../public/app.js', import.meta.url), 'utf8');

test('le RiskEngine accepte la mise seule quand les limites quotidiennes sont laissées vides', () => {
  const policy={...DEFAULT_FOREX_RISK_POLICY,executionEnabled:true,maxStake:2,maxLossPerDay:null,maxSessionDrawdown:null,maxTradesPerDay:null};
  const context={accountType:'DÉMO',stake:2,openPositions:0,tradesToday:0,lossToday:0,sessionDrawdown:0,marketOpen:true,signalFresh:true,proposalValid:true,accountingCertain:true,cooldownActive:false};
  assert.equal(evaluateForexRisk(context,policy).approved,true);
});

test('le moteur Forex ne transforme pas les plafonds facultatifs en champs obligatoires', () => {
  assert.doesNotMatch(app,/const required = \[policy\.maxStake, policy\.maxLossPerDay, policy\.maxSessionDrawdown, policy\.maxTradesPerDay\]/);
  assert.match(app,/Les plafonds quotidiens et le drawdown restent facultatifs/);
});
