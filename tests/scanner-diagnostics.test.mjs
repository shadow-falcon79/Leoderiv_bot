import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { summarizeScanStages, classifySyntheticRow } from '../public/scanner-diagnostics.js';

test('entonnoir : compte les étapes et donne la plus avancée', () => {
  const s = summarizeScanStages([{ stage: 'NO_TRAIN_TEST' }, { stage: 'NO_TRAIN_TEST' }, { stage: 'WALK_FORWARD' }, { stage: 'ECONOMICS' }]);
  assert.equal(s.total, 4);
  assert.equal(s.counts.NO_TRAIN_TEST, 2);
  assert.equal(s.furthestStage, 'ECONOMICS');
  assert.match(s.text, /4 évaluées/);
});

test('entonnoir vide ou entrées invalides ne plante pas', () => {
  assert.equal(summarizeScanStages([]).total, 0);
  assert.equal(summarizeScanStages(undefined).furthestStage, null);
  assert.equal(summarizeScanStages([{ stage: 'INCONNU' }, null]).total, 0);
});

test('classification des lignes Synthetic', () => {
  assert.equal(classifySyntheticRow({ walkForward: { validated: false, status: 'NOT_RUN_SINGLE_SPLIT_FAILED' } }), 'NO_TRAIN_TEST');
  assert.equal(classifySyntheticRow({ walkForward: { validated: false, status: 'FAILED' } }), 'WALK_FORWARD');
  assert.equal(classifySyntheticRow({ walkForward: { validated: true }, proposalReason: 'Barrière relative impossible' }), 'BARRIER');
  assert.equal(classifySyntheticRow({ walkForward: { validated: true }, proposalReason: 'Proposition absente ou périmée.' }), 'PROPOSAL');
  assert.equal(classifySyntheticRow({ walkForward: { validated: true }, economics: { approved: false } }), 'ECONOMICS');
  assert.equal(classifySyntheticRow({ walkForward: { validated: true }, economics: { approved: true } }), 'ACCEPTED');
});

test('les deux scanners branchent le diagnostic et le cache PWA le contient', () => {
  const app = readFileSync(new URL('../public/app.js', import.meta.url), 'utf8');
  const sw = readFileSync(new URL('../public/service-worker.js', import.meta.url), 'utf8');
  assert.match(app, /import \{[^}]*summarizeScanStages[^}]*classifySyntheticRow[^}]*\} from '\.\/scanner-diagnostics\.js'/);
  assert.match(app, /summarizeScanStages\(stageOutcomes\)/);
  assert.match(app, /stageSummary: summarizeScanStages\(strategyReports/);
  assert.ok(sw.includes('/scanner-diagnostics.js'));
});

import { classifyJournalStage, buildForexEvidence } from '../public/scanner-diagnostics.js';
import { APP_BUILD } from '../public/build-info.js';

test('journal : historique trop court distingué d\'une espérance négative', () => {
  assert.equal(classifyJournalStage([{ available: true, status: 'REJECTED_TRAIN_SAMPLE' }, { available: true, status: 'REJECTED_TEST_SAMPLE' }, { available: true, status: 'REJECTED_TRAIN_NET' }]), 'SAMPLE');
  assert.equal(classifyJournalStage([{ available: true, status: 'REJECTED_TRAIN_NET' }, { available: true, status: 'REJECTED_TEST_NET' }, { available: true, status: 'REJECTED_TRAIN_SAMPLE' }]), 'NO_TRAIN_TEST');
  assert.equal(classifyJournalStage([]), 'NO_TRAIN_TEST');
});

test('preuves Forex : tailles de données et meilleur contrat par stratégie', () => {
  const lines = buildForexEvidence({ m1: 19800, m5: 5000, m15: 2500 }, [
    { strategyName: 'Trend', walkForwardStatus: 'non exécuté : aucun candidat TRAIN/TEST', entries: [{ available: true, contractType: 'CALL', status: 'REJECTED_TRAIN_SAMPLE', trainSignals: 20, testSignals: 31, trainNet: 4, testNet: -1 }, { available: true, contractType: 'PUT', status: 'REJECTED_TEST_SAMPLE', trainSignals: 97, testSignals: 11, trainNet: 31, testNet: 1 }] },
    { strategyName: 'Vide', entries: [{ available: false }] }
  ]);
  assert.match(lines[0], /M1 19800 · M5 5000 · M15 2500/);
  assert.match(lines[1], /Trend — meilleur contrat .*TRAIN \d+\/30 · TEST \d+\/30/);
  assert.match(lines[2], /aucun contrat disponible/);
});

test('le build est identifiable et affiché dans le rapport', () => {
  assert.equal(APP_BUILD, '1.9.30');
  const app = readFileSync(new URL('../public/app.js', import.meta.url), 'utf8');
  assert.match(app, /v\$\{APP_BUILD\}/);
  assert.match(app, /build:APP_BUILD/);
});
