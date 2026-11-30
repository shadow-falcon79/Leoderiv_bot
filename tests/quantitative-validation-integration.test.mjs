import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
const app=await readFile(new URL('../public/app.js',import.meta.url),'utf8');
const sw=await readFile(new URL('../public/service-worker.js',import.meta.url),'utf8');
const store=await readFile(new URL('../lib/global-scanner-store.js',import.meta.url),'utf8');
test('Bot Forex détecte un changement de régime et invalide avant de demander une proposition',()=>{
  assert.match(app,/detectRegimeChange\(m15\)/);assert.match(app,/evaluateStrategyInvalidation\(/);assert.ok(app.indexOf('invalidation.valid')<app.indexOf('const proposalResponse = await wsRequest', app.indexOf('async function executeForexCandidate')));
});
test('Bot Synthetic contrôle les bursts sur les ticks frais avant proposition',()=>{
  assert.match(app,/syntheticInvalidation/);assert.match(app,/freshSignal\.features/);assert.ok(app.indexOf('syntheticInvalidation.valid')<app.indexOf('const request = buildSyntheticProposalRequest', app.indexOf('async function executeSyntheticCandidate')));
});
test('walk-forward OOS impose une robustesse supplémentaire sur trois folds',()=>{
  assert.match(app,/assessWalkForwardRobustness/);assert.match(app,/minimumFolds: 3/);assert.match(app,/syntheticRobustness\.passed/);assert.match(app,/robustness\.passed/);
});
test('historique Démo conserve la mise et affiche expectancy, profit factor et drawdown après payout',()=>{
  assert.match(store,/const stake = Number\(entry\.stake\)/);assert.match(store,/units: result\.profit \/ stake/);assert.match(app,/calculateTradePerformance\(settledRows\)/);assert.match(app,/espérance/);assert.match(app,/profit factor/);assert.match(app,/drawdown max/);
});
test('nouveau moteur de validation est inclus dans le shell PWA',()=>assert.match(sw,/quantitative-validation\.js/));

test('achat retrouvé après réconciliation est marqué explicitement Demo pour le ledger settled',()=>{const start=app.indexOf('function registerRecoveredBuy');const end=app.indexOf('function ',start+10);const body=app.slice(start,end>start?end:undefined);assert.match(body,/accountType: accountKind\(account\), demoOnly: true/);});
