import test from 'node:test';
import assert from 'node:assert/strict';
import { analyzeForexCandleQuality, buildForexDataQualityReport, runForexWalkForwardValidation, rankForexStrategyResearch, summarizeContractDecisionJournal, MINIMUM_WALK_FORWARD_FOLD_SIGNALS } from '../public/forex-research.js';

function candles(count, step=60, start=1_700_000_000, gapAt=-1, gap=0) {
  return Array.from({length:count},(_,i)=>{ const epoch=start+i*step+(gapAt>=0&&i>=gapAt?gap:0); const close=1.1+i*.00001; return {epoch,open:close-.000005,high:close+.00002,low:close-.00002,close}; });
}

test('qualité données calcule trous intraday et exclut les fermetures longues',()=>{
  const data=[...candles(3,60),...candles(2,60,1_700_000_000+5*60+2*86400)];
  const q=analyzeForexCandleQuality(data,60);
  assert.equal(q.excludedSessionClosures,1);
  assert.equal(q.missingCandles,0);
  const intraday=analyzeForexCandleQuality(candles(5,60,1_700_000_000,3,60),60);
  assert.equal(intraday.missingCandles,1);
  assert.ok(intraday.missingRate>0);
});

test('rapport qualité expose M1 M5 M15 et couverture',()=>{
  const report=buildForexDataQualityReport({m1:candles(100,60),m5:candles(100,300),m15:candles(100,900)});
  assert.equal(report.timeframes.m1.validCandles,100);
  assert.ok(report.timeframes.m15.coveredFrom);
  assert.equal(report.qualityStatus,'GOOD');
});

test('walk-forward refuse de valider sans fenêtres statistiques suffisantes',()=>{
  const result=runForexWalkForwardValidation({m1:candles(500),m5:candles(100,300),m15:candles(100,900)},['PUT'],{strategyId:'UNKNOWN',folds:3,minimumTrainSignals:30,minimumFoldSignals:30});
  assert.equal(result.validated,false);
  assert.equal(result.foldCount,3);
  assert.equal(result.status,'WALK_FORWARD_NOT_VALIDATED');
  assert.equal(result.folds.length,3);
  assert.ok(result.folds.every(f=>f.selectedOnPastOnly===true));
});

test('classement garde un ordre déterministe et pénalise le drawdown en égalité',()=>{
  const rows=rankForexStrategyResearch([
    {strategyName:'A',walkForward:{validated:false,aggregate:{signals:20,netUnits:4,wilsonLowerBound:.6,maxDrawdownUnits:8}}},
    {strategyName:'B',walkForward:{validated:true,aggregate:{signals:20,netUnits:4,wilsonLowerBound:.6,maxDrawdownUnits:2}}}
  ]);
  assert.equal(rows[0].strategyName,'B');
  assert.equal(rows[0].provisionalRank,1);
});

test('journal explique contrats disponibles et absents de contracts_for',()=>{
  const journal=summarizeContractDecisionJournal({journal:[{contractType:'PUT',status:'REJECTED_TEST_NET',reason:'TEST négatif',trainSignals:40,testSignals:30,trainNet:5,testNet:-2}]},['PUT']);
  assert.equal(journal.length,8);
  assert.equal(journal.find(x=>x.contractType==='PUT').reason,'TEST négatif');
  assert.equal(journal.find(x=>x.contractType==='CALL').status,'NOT_AVAILABLE');
});

test('ne classe pas les stratégies sans aucune décision TEST',()=>{
  const rows=rankForexStrategyResearch([
    {strategyName:'A',walkForward:{validated:false,aggregate:{signals:0,netUnits:0,wilsonLowerBound:null,maxDrawdownUnits:0}}},
    {strategyName:'B',walkForward:{validated:false,aggregate:{signals:0,netUnits:0,wilsonLowerBound:null,maxDrawdownUnits:0}}}
  ]);
  assert.equal(rows.length,2);
  assert.ok(rows.every(row=>row.provisionalRank===null));
  assert.ok(rows.every(row=>row.rankBasis==='NOT_RANKED_NO_TEST_EVIDENCE'));
});

test('classe uniquement les stratégies ayant des décisions TEST observées',()=>{
  const rows=rankForexStrategyResearch([
    {strategyName:'Sans données',walkForward:{validated:false,aggregate:{signals:0,netUnits:0,wilsonLowerBound:null,maxDrawdownUnits:0}}},
    {strategyName:'Avec données',walkForward:{validated:false,aggregate:{signals:12,netUnits:2,wilsonLowerBound:.2,maxDrawdownUnits:1}}}
  ]);
  assert.equal(rows.find(row=>row.strategyName==='Sans données').provisionalRank,null);
  assert.equal(rows.find(row=>row.strategyName==='Avec données').provisionalRank,1);
});


test('le walk-forward applique 30 décisions minimum par fenêtre TEST par défaut', async()=>{
  const {readFile}=await import('node:fs/promises');
  const source=await readFile(new URL('../public/forex-research.js',import.meta.url),'utf8');
  assert.match(source,/minimumTestSignals:minimumFoldSignals/);
  assert.match(source,/diagnostic\.test\?\.signals<minimumFoldSignals/);
});

test('le seuil minimal par fenêtre walk-forward ne peut pas être abaissé sous 30',()=>{assert.equal(MINIMUM_WALK_FORWARD_FOLD_SIGNALS,30);});

test('aucun appelant ne peut abaisser le nombre de fenêtres walk-forward exigées',async()=>{const {readFile}=await import('node:fs/promises');const source=await readFile(new URL('../public/forex-research.js',import.meta.url),'utf8');assert.match(source,/const minimumValidatedFolds=foldCount/);});

test('le walk-forward Forex ne peut pas être réduit à moins de trois fenêtres',async()=>{const {readFile}=await import('node:fs/promises');const source=await readFile(new URL('../public/forex-research.js',import.meta.url),'utf8');assert.match(source,/Math\.max\(3,Math\.min\(5/);});
