import test from 'node:test';
import assert from 'node:assert/strict';
import { buildGlobalResearchEvidenceIndex, attachGlobalResearchEvidence, globalResearchEvidenceKey, isGlobalResearchEvidenceAdmissible, assessGlobalResearchEvidence } from '../public/global-research-evidence.js';

const good = (extra={}) => ({status:'RESEARCH_RESULT',strategyId:'ema-pullback',contractType:'CALL',direction:'RISE',durationMinutes:5,durationUnit:'m',barrierMultiple:0.5,test:{signals:42,wins:26,losses:16,netUnits:10,winRate:26/42},train:{signals:80},...extra});

test('Global worker evidence is indexed by exact engine/market/strategy/contract/direction/duration/barrier',()=>{
  const report={cycle:4,completedAt:'2026-11-25T00:00:00Z',markets:[{engine:'forex',symbol:'frxEURUSD',baseComplete:true,processedThroughEpoch:1790000000,researchFingerprint:'a'.repeat(64),results:[good()]}]};
  const index=buildGlobalResearchEvidenceIndex(report);
  const key=globalResearchEvidenceKey({engine:'forex',symbol:'frxEURUSD',strategyId:'ema-pullback',contractType:'CALL',direction:'RISE',duration:5,durationUnit:'m',barrierMultiple:.5});
  assert.equal(index.size,1); assert.equal(index.get(key).test.netUnits,10); assert.equal(index.get(key).globalResearchBaseComplete,true);
  assert.equal(index.has(globalResearchEvidenceKey({engine:'forex',symbol:'frxEURUSD',strategyId:'ema-pullback',contractType:'CALL',direction:'RISE',duration:1,durationUnit:'m',barrierMultiple:.5})),false);
});

test('Global research evidence requires completed base, minimum OOS sample and positive directional net',()=>{
  assert.equal(isGlobalResearchEvidenceAdmissible({globalResearchBaseComplete:true,globalResearchFingerprint:'f'.repeat(64),status:'RESEARCH_RESULT',test:{signals:30,netUnits:1}}),true);
  assert.equal(isGlobalResearchEvidenceAdmissible({globalResearchBaseComplete:true,globalResearchFingerprint:'f'.repeat(64),status:'RESEARCH_RESULT',test:{signals:29,netUnits:1}}),false);
  assert.equal(isGlobalResearchEvidenceAdmissible({globalResearchBaseComplete:true,globalResearchFingerprint:'f'.repeat(64),status:'RESEARCH_RESULT',test:{signals:40,netUnits:-1}}),false);
  assert.equal(isGlobalResearchEvidenceAdmissible({globalResearchBaseComplete:false,globalResearchFingerprint:'f'.repeat(64),status:'RESEARCH_RESULT',test:{signals:40,netUnits:1}}),false);
});

test('Global evidence is attached to exact Forex/Synthetic ticket candidates and unmatched configs are rejected',()=>{
  const report={cycle:3,status:'COMPLETED',markets:[
    {engine:'forex',symbol:'frxEURUSD',baseComplete:true,processedThroughEpoch:1,researchFingerprint:'a'.repeat(64),results:[good()]},
    {engine:'synthetic',symbol:'R_50',baseComplete:true,processedThroughEpoch:2,researchFingerprint:'b'.repeat(64),results:[{status:'RESEARCH_RESULT',strategyId:'synthetic-breakout',contractType:'CALL',direction:'RISE',duration:5,durationUnit:'t',barrierMultiple:null,test:{signals:35,wins:20,losses:15,netUnits:5}}]}
  ]};
  const forex=[{symbol:'frxEURUSD',strategyCandidates:[{id:'ema-pullback',contractType:'CALL',direction:'RISE',durationMinutes:5,barrierMultiple:.5,score:2},{id:'other',contractType:'CALL',direction:'RISE',durationMinutes:5,barrierMultiple:.5,score:1}]}];
  const synthetic=[{symbol:'R_50',syntheticCandidates:[{id:'synthetic-breakout',contractType:'CALL',direction:'RISE',duration:5,durationUnit:'t',score:3}]}];
  const result=attachGlobalResearchEvidence({report,forexMarkets:forex,syntheticMarkets:synthetic});
  assert.equal(forex[0].strategyCandidates.length,1); assert.equal(forex[0].strategyCandidates[0].globalResearchEvidence.test.netUnits,10);assert.equal(isGlobalResearchEvidenceAdmissible(forex[0].strategyCandidates[0].globalResearchEvidence),true);
  assert.equal(synthetic[0].syntheticCandidates.length,1); assert.equal(synthetic[0].syntheticCandidates[0].globalResearchEvidence.test.netUnits,5);
  assert.equal(result.stats.matchedForex,1); assert.equal(result.stats.matchedSynthetic,1); assert.equal(result.stats.missingEvidence,1); assert.equal(result.executionAuthorized,false);
});

test('Touch/No Touch BOTH exige et combine les deux backtests Global directionnels',()=>{
  const side=(direction,netUnits)=>({status:'RESEARCH_RESULT',strategyId:'touch-strategy',contractType:'ONETOUCH',semanticType:'ONETOUCH',direction,duration:5,durationUnit:'m',barrierMultiple:2,test:{signals:40,wins:20+netUnits/2,losses:20-netUnits/2,netUnits,winRate:(20+netUnits/2)/40}});
  const report={markets:[{engine:'synthetic',symbol:'R_50',baseComplete:true,researchFingerprint:'c'.repeat(64),processedThroughEpoch:100,results:[side('RISE',10),side('FALL',4)]}]};
  const markets=[{symbol:'R_50',syntheticCandidates:[{id:'touch-strategy',contractType:'ONETOUCH',semanticType:'ONETOUCH',contractFamily:'TOUCH_NO_TOUCH',direction:'BOTH',duration:5,durationUnit:'m',barrierMultiple:2}]}];
  attachGlobalResearchEvidence({report,syntheticMarkets:markets});
  const evidence=markets[0].syntheticCandidates[0].globalResearchEvidence;
  assert.equal(evidence.status,'RESEARCH_RESULT');assert.equal(evidence.test.signals,80);assert.equal(evidence.test.netUnits,14);
  assert.ok(evidence.directions.RISE);assert.ok(evidence.directions.FALL);
});

test('résultat Global incrémental reste admissible si la base initiale était valide',()=>{const row={globalResearchBaseComplete:true,globalResearchFingerprint:'d'.repeat(64),status:'INCREMENTAL_AGGREGATE',baseStatus:'RESEARCH_RESULT',test:{signals:45,netUnits:7}};assert.equal(isGlobalResearchEvidenceAdmissible(row),true);const candidate={baseComplete:true,fingerprint:'e'.repeat(64),status:'RESEARCH_RESULT',workerStatus:'INCREMENTAL_AGGREGATE',test:{signals:45,netUnits:7}};assert.equal(isGlobalResearchEvidenceAdmissible(candidate),true);});


test('admission exploratoire 20–29 exige une marge statistique plus forte et ne promet pas la fiabilité',()=>{
  const base={globalResearchBaseComplete:true,globalResearchFingerprint:'9'.repeat(64),status:'RESEARCH_RESULT'};
  const strong={...base,test:{signals:20,wins:17,losses:3,netUnits:14}};
  const weak={...base,test:{signals:24,wins:13,losses:11,netUnits:2}};
  assert.equal(isGlobalResearchEvidenceAdmissible(strong),true);
  assert.equal(isGlobalResearchEvidenceAdmissible(weak),false);
  assert.equal(assessGlobalResearchEvidence(strong).tier,'EXPLORATORY_STRONG');
  assert.match(assessGlobalResearchEvidence(strong).reason,/exploratoire/);
  assert.equal(assessGlobalResearchEvidence({...base,test:{signals:45,wins:25,losses:20,netUnits:5}}).tier,'SCREENING_30_49');
});
