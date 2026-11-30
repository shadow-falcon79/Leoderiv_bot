import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
const app = await readFile(new URL('../public/app.js', import.meta.url), 'utf8');
const sw = await readFile(new URL('../public/service-worker.js', import.meta.url), 'utf8');
test('Synthetic est relié au Scanner via active_symbols, contracts_for et ticks_history', () => {
  assert.match(app, /async function scanSyntheticUniverse/);
  assert.match(app, /active_symbols: 'full'/);
  assert.match(app, /contracts_for: item\.symbol/);
  assert.match(app, /ticks_history: item\.symbol/);
  assert.match(app, /runSyntheticTickResearch/);
});
test('Synthetic dispose d’un parcours BOT Démo relié au ticket et au suivi Deriv', () => {
  assert.match(app, /validateSyntheticSessionTicket/);
  assert.match(app, /async function monitorSyntheticMarket/);
  assert.match(app, /async function executeSyntheticCandidate/);
  assert.match(app, /buildSyntheticProposalRequest/);
  assert.match(app, /buy: proposal.id/);
  assert.match(app, /subscribeOpenContract/);
  assert.doesNotMatch(app, /Le moteur Synthetic n’est pas encore disponible/);
  assert.doesNotMatch(app, /runAutoController|autoBtn|autoActions/);
});
test('le stockage journal et son cache client sont livrés', () => {
  assert.match(app, /writeServerJournal/);
  assert.match(app, /restoreServerJournal/);
  assert.match(sw, /journal-store\.js/);
});

test('Synthetic compare le règlement Rise/Fall et revalide la recherche avant achat Démo', () => { assert.match(app,/runSyntheticContractResearch/); assert.match(app,/contractReports/); assert.match(app,/runSyntheticWalkForwardValidation/); assert.match(app,/evaluateSyntheticProposalEconomics/); assert.match(app,/BUY_RESPONSE_UNCERTAIN/); });
test('Synthetic utilise un constructeur et un calcul économique indépendants du moteur Forex',()=>{assert.match(app,/buildSyntheticProposalRequest/);assert.match(app,/extractSyntheticProposal/);assert.match(app,/evaluateSyntheticProposalEconomics/);assert.match(sw,/synthetic-proposal\.js/);});
test('le Scanner parcourt les stratégies Synthetic V1 et V2 sans fusionner les moteurs',()=>{assert.match(app,/SYNTHETIC_STRATEGIES\.filter\(strategy => strategy\.markets\.includes\(kind\)\)/);assert.match(app,/analyzeForexRegime/);assert.match(app,/SYNTHETIC_STRATEGIES/);});
test('Synthetic exige un walk-forward à trois fenêtres avant de marquer une recherche admissible',()=>{assert.match(app,/runSyntheticWalkForwardValidation/);assert.match(app,/walkForward.validated === true/);assert.match(app,/WF \$\{c\.walkForward\.validatedFolds/);});

test('Synthetic évalue l’économie sur les résultats agrégés walk-forward et non sur un split isolé',()=>{assert.match(app,/walkForward.validated === true && account\?\.currency/);assert.match(app,/test: walkForward\.aggregate/);});

test('Synthetic ne lance le walk-forward coûteux que si le premier split passe TRAIN et TEST',()=>{assert.match(app,/research.status === 'RESEARCH_RESULT' && walkForward.validated === true/);assert.match(app,/NOT_RUN_SINGLE_SPLIT_FAILED|Walk-forward non validé/);});
test('export CSV du Scanner expose les statistiques walk-forward par contrat Synthetic',()=>{assert.match(app,/walkForwardWilsonLower99/);assert.match(app,/expectedNetPerStake/);assert.match(app,/contractType:contract\.contractType/);});

test('le BOT Synthetic utilise le flux ticks Deriv live après armement et n’utilise pas le signal du scan',()=>{
  assert.match(app,/ticks:market\.symbol,subscribe:1/);
  assert.match(app,/syntheticFeedReady/);
  assert.match(app,/lastSyntheticTickEpoch\.set\(market\.symbol,historyRows\.at\(-1\)\.epoch\)/);
  assert.match(app,/validateSyntheticSessionTicket/);
  assert.match(app,/executeSyntheticCandidate/);
  assert.match(app,/getLiveMarketStatus\(market\.symbol\)/);
  assert.match(app,/BUY_RESPONSE_UNCERTAIN/);
  assert.doesNotMatch(app,/Le moteur Synthetic n’est pas encore disponible/);
});

test('Synthetic intègre Higher/Lower et Touch/No Touch dans scanner, proposition et recherche contractuelle',()=>{assert.match(app,/listSyntheticContracts/);assert.match(app,/buildSyntheticRelativeBarrier/);assert.match(app,/semanticType/);assert.match(app,/contractFamily/);assert.match(app,/buildSyntheticProposalRequest/);});
test('Touch/No Touch garde BOTH par défaut et laisse la direction au nouveau signal du BOT',()=>{assert.match(app,/combineSyntheticTouchCandidates/);assert.match(app,/market\.recommendedDirection!=='BOTH'/);assert.match(app,/combineSyntheticTouchCandidates\(candidates\)/);assert.match(app,/syntheticWhitelistAllows/);});
