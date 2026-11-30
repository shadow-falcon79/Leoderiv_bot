import test from 'node:test';
import assert from 'node:assert/strict';
import { runSyntheticContractResearch, settleSyntheticRiseFall } from '../public/synthetic-contract-research.js';

test('règlement Synthetic CALL monte et PUT baisse, égalité perd', () => {
  assert.equal(settleSyntheticRiseFall('CALL', 100, 101), 'WIN');
  assert.equal(settleSyntheticRiseFall('CALL', 100, 99), 'LOSS');
  assert.equal(settleSyntheticRiseFall('CALL', 100, 100), 'LOSS');
  assert.equal(settleSyntheticRiseFall('PUT', 100, 99), 'WIN');
  assert.equal(settleSyntheticRiseFall('PUT', 100, 101), 'LOSS');
  assert.equal(settleSyntheticRiseFall('PUT', 100, 100), 'LOSS');
});

test('recherche contractuelle Synthetic refuse les données invalides et les contrats inconnus', () => {
  assert.equal(runSyntheticContractResearch([], {}).status, 'INSUFFICIENT_DATA');
  const ticks = Array.from({length:150},(_,i)=>({epoch:1000+i,quote:100+i}));
  assert.equal(runSyntheticContractResearch(ticks,{strategyId:'SYN_TICK_MOMENTUM_V1',marketKind:'VOLATILITY',contractType:'MULTUP'}).status,'INVALID_CONFIGURATION');
});

test('recherche contractuelle Synthetic sépare TRAIN/TEST et interdit l’exécution', () => {
  const ticks = Array.from({length:5000},(_,i)=>({epoch:1000+i,quote:100+Math.sin(i/5)*2+i*0.0001}));
  const result = runSyntheticContractResearch(ticks,{strategyId:'SYN_TICK_MOMENTUM_V1',marketKind:'VOLATILITY',contractType:'CALL',horizonTicks:5,minimumTrainSignals:1,minimumTestSignals:1});
  assert.ok(['RESEARCH_RESULT','INSUFFICIENT_SAMPLE'].includes(result.status));
  assert.equal(result.executionAuthorized,false);
  assert.equal(result.validityLabel,'NON VALIDÉ');
  assert.equal(result.diagnostics.strictChronology,true);
  assert.equal(result.diagnostics.nonOverlappingContracts,true);
});

import { runSyntheticWalkForwardValidation } from '../public/synthetic-contract-research.js';

test('walk-forward Synthetic utilise trois fenêtres TEST disjointes et ne confère aucune autorité d’exécution', () => {
  const ticks = Array.from({length:2000},(_,i)=>({epoch:1000+i,quote:100+i+(i%3)*0.01}));
  const result = runSyntheticWalkForwardValidation(ticks,{strategyId:'SYN_STEP_RUN_STRUCTURE_V1',marketKind:'STEP',contractType:'CALL',horizonTicks:5,folds:3,minimumFoldSignals:8});
  assert.equal(result.foldCount,3);
  assert.equal(result.validated,true);
  assert.equal(result.validityLabel,'NON VALIDÉ');
  assert.equal(result.executionAuthorized,false);
  assert.ok(result.aggregate.signals>=90);
  assert.ok(result.folds.every(f=>f.status==='FOLD_VALIDATED'&&f.selectedOnPastOnly));
  assert.ok(result.folds[0].testEndEpoch<result.folds[1].testStartEpoch);
  assert.ok(result.folds[1].testEndEpoch<result.folds[2].testStartEpoch);
  assert.match(result.methodology,/30 décisions minimum/);
});

test('walk-forward Synthetic refuse les fenêtres ou échantillons insuffisants', () => {
  const ticks = Array.from({length:150},(_,i)=>({epoch:1000+i,quote:100+i+(i%3)*0.01}));
  const result = runSyntheticWalkForwardValidation(ticks,{strategyId:'SYN_STEP_RUN_STRUCTURE_V1',marketKind:'STEP',contractType:'CALL',horizonTicks:5});
  assert.equal(result.validated,false);
  assert.equal(result.executionAuthorized,false);
  assert.ok(result.folds.some(f=>f.status==='INSUFFICIENT_WINDOW'||f.status==='FOLD_NOT_VALIDATED'));
});

test('le walk-forward Synthetic ne peut pas être réduit à moins de trois fenêtres',async()=>{const {readFile}=await import('node:fs/promises');const source=await readFile(new URL('../public/synthetic-contract-research.js',import.meta.url),'utf8');assert.match(source,/Math\.max\(3, Math\.min\(5/);});


test('recherche Synthetic incremental commence les TEST au checkpoint epoch',()=>{
  const ticks=Array.from({length:2000},(_,i)=>({epoch:1000+i,quote:100+Math.sin(i/5)*2+i*0.0001})),cutoff=ticks[1200].epoch;
  const result=runSyntheticContractResearch(ticks,{strategyId:'SYN_TICK_MOMENTUM_V1',marketKind:'VOLATILITY',contractType:'CALL',horizonTicks:5,testStartEpoch:cutoff,minimumTrainSignals:0,minimumTestSignals:0,includeTestOutcomes:true});
  assert.equal(result.splitEpoch,cutoff);
  assert.ok(result.testOutcomes.length===result.test.signals);
  assert.equal(result.executionAuthorized,false);
});
