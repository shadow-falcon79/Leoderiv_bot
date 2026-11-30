import test from 'node:test';
import assert from 'node:assert/strict';
import { runForexContractBacktest, selectBestForexContractConfiguration } from '../public/forex-contract-backtest.js';

function candles(count, step, start=1_700_000_000, gapAt=-1, gapSeconds=0) {
  return Array.from({length:count},(_,i)=>{
    const epoch=start+i*step+(gapAt>=0 && i>=gapAt ? gapSeconds : 0);
    const close=1.1+i*0.00001;
    return {epoch,open:close-0.000005,high:close+0.00002,low:close-0.00002,close};
  });
}

test('backtest historique accepte une interruption hebdomadaire sans raccorder les prix',()=>{
  const series={m1:candles(1200,60,1_700_000_000,600,2*86400),m5:candles(300,300,1_700_000_000,150,2*86400),m15:candles(120,900,1_700_000_000,60,2*86400)};
  const result=runForexContractBacktest(series,{contractType:'PUT',strategyId:'FX_M5_BREAKOUT_ATR_V1',durationMinutes:1,minimumTrainSignals:1,minimumTestSignals:1});
  assert.notEqual(result.status,'INSUFFICIENT_DATA');
});

test('backtest refuse les petits trous de données intraseance',()=>{
  const series={m1:candles(1200,60,1_700_000_000,600,120),m5:candles(300,300),m15:candles(120,900)};
  const result=runForexContractBacktest(series,{contractType:'PUT',strategyId:'FX_M5_BREAKOUT_ATR_V1',durationMinutes:1});
  assert.equal(result.status,'INSUFFICIENT_DATA');
});

test('diagnostic conserve les décisions TRAIN même si leur résultat net ne passe pas le filtre',()=>{
  const m1=candles(1200,60),m5=candles(300,300),m15=candles(120,900);
  const result=selectBestForexContractConfiguration({m1,m5,m15},['PUT'],{strategyId:'UNKNOWN',durations:[1],minimumTrainSignals:1,minimumTestSignals:1});
  assert.ok('bestObserved' in result);
  assert.ok(Array.isArray(result.journal));
  assert.ok(result.journal.length>0);
  assert.ok(result.journal.every(entry=>entry.status==='REJECTED_TRAIN_SAMPLE')); 
  assert.ok(result.bestObserved===null || Number.isFinite(result.bestObserved.train.signals));
  assert.equal(result.selected,null);
});


test('règlement Rise/Fall suit le sens officiel : CALL monte, PUT baisse', async()=>{
  const { settleForexContractOutcome, getForexContractDirection } = await import('../public/forex-contract-backtest.js');
  const futureUp=[{close:101}], futureDown=[{close:99}], futureEqual=[{close:100}];
  assert.equal(settleForexContractOutcome('CALL','RISE',100,futureUp,0),'WIN');
  assert.equal(settleForexContractOutcome('CALL','RISE',100,futureDown,0),'LOSS');
  assert.equal(settleForexContractOutcome('PUT','FALL',100,futureDown,0),'WIN');
  assert.equal(settleForexContractOutcome('PUT','FALL',100,futureUp,0),'LOSS');
  assert.equal(settleForexContractOutcome('CALL','RISE',100,futureEqual,0),'LOSS');
  assert.equal(settleForexContractOutcome('PUT','FALL',100,futureEqual,0),'LOSS');
  assert.equal(settleForexContractOutcome('CALLE','RISE',100,futureEqual,0),'WIN');
  assert.equal(settleForexContractOutcome('PUTE','FALL',100,futureEqual,0),'WIN');
  assert.equal(getForexContractDirection('CALL','RISE'),true);
  assert.equal(getForexContractDirection('PUT','FALL'),true);
  assert.equal(getForexContractDirection('PUT','RISE'),false);
});


test('backtest incremental limite TEST aux nouvelles bougies après le checkpoint',()=>{
  const m1=candles(1200,60),m5=candles(300,300),m15=candles(120,900),cutoff=m1[900].epoch;
  const result=runForexContractBacktest({m1,m5,m15},{contractType:'PUT',strategyId:'FX_M5_BREAKOUT_ATR_V1',durationMinutes:1,testStartEpoch:cutoff,minimumTrainSignals:0,minimumTestSignals:0,includeTestOutcomes:true});
  assert.equal(result.split.testStartIndex,900);
  assert.ok(result.testOutcomes.length===result.test.signals);
  assert.equal(result.executionAuthorized,undefined);
});
