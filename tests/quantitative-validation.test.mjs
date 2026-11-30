import test from 'node:test';
import assert from 'node:assert/strict';
import { detectRegimeChange, calculateTradePerformance, assessWalkForwardRobustness, evaluateStrategyInvalidation, evaluateProspectiveEvidence } from '../public/quantitative-validation.js';
import { extractBuyConfirmation, normalizeSettlement } from '../public/deriv-execution-protocol.js';

function candles({n=100,changeAt=50,first=.0001,second=.001}={}) {
  let price=1.1; const rows=[];
  for(let i=0;i<n;i++){const step=i<changeAt?first:second;const direction=i%2?1:-1;const open=price;price+=direction*step;rows.push({epoch:1700000000+i*60,open,high:Math.max(open,price)+step*.2,low:Math.min(open,price)-step*.2,close:price});}
  return rows;
}

test('détecte une rupture de volatilité entre fenêtres disjointes',()=>{
  const result=detectRegimeChange(candles({n:100,changeAt:70,first:.00001,second:.002}),{window:30});
  assert.equal(result.status,'OK');assert.equal(result.changed,true);assert.ok(result.features.volatilityRatio>1.8);
});
test('refuse une détection de régime sur historique insuffisant ou OHLC invalide',()=>{
  assert.equal(detectRegimeChange(candles({n:40}),{window:30}).status,'INSUFFICIENT_DATA');
  const bad=candles();bad[40].high=0;assert.equal(detectRegimeChange(bad).status,'INSUFFICIENT_DATA');
});
test('calcule expectancy, profit factor, drawdown et Wilson sur contrats réglés uniques',()=>{
  const rows=[
    {contractId:'1',settled:true,stake:1,profit:.8},{contractId:'2',settled:true,stake:1,profit:-1},
    {contractId:'2',settled:true,stake:1,profit:-1},{contractId:'3',settled:true,stake:2,profit:1.6},
    {contractId:'4',settled:false,stake:1,profit:1},{contractId:'5',settled:true,accountingCertain:false,stake:1,profit:1}
  ];
  const m=calculateTradePerformance(rows);assert.equal(m.sample,3);assert.equal(m.wins,2);assert.equal(m.losses,1);
  assert.ok(Math.abs(m.netUnits-.6)<1e-9);assert.ok(Math.abs(m.expectancyPerStake-.2)<1e-9);
  assert.ok(m.profitFactor>1);assert.ok(m.maxDrawdownUnits>0);assert.ok(m.wilsonLower95>=0);
});
test('walk-forward exige plusieurs fenêtres OOS positives et suffisamment échantillonnées',()=>{
  const folds=[1,2,3].map(i=>({outOfSample:true,signals:25,netUnits:2,expectancyPerStake:.08}));
  assert.equal(assessWalkForwardRobustness(folds).passed,true);
  assert.equal(assessWalkForwardRobustness(folds.slice(0,2)).passed,false);
  assert.equal(assessWalkForwardRobustness(folds.map(x=>({...x,netUnits:-1}))).passed,false);
});
test('invalidation stratégique bloque régime contraire, rupture, signal périmé et burst',()=>{
  const signal={status:'CANDIDATE_SIGNAL',direction:'RISE'};
  assert.equal(evaluateStrategyInvalidation({strategyId:'FX_MTF_EMA_PULLBACK_RSI_ATR_V1',signal,regime:'RANGE'}).code,'REGIME_MISMATCH');
  assert.equal(evaluateStrategyInvalidation({strategyId:'FX_MTF_EMA_PULLBACK_RSI_ATR_V1',signal,regime:'TREND',regimeChanged:true}).code,'REGIME_SHIFT');
  assert.equal(evaluateStrategyInvalidation({strategyId:'FX_MTF_EMA_PULLBACK_RSI_ATR_V1',signal,signalAgeMs:31000}).code,'SIGNAL_STALE');
  assert.equal(evaluateStrategyInvalidation({engine:'synthetic',strategyId:'SYN_TICK_MOMENTUM_V1',signal:{...signal,status:'RESEARCH_CANDIDATE'},features:{burstRatio:3}}).code,'SYNTHETIC_BURST');
  assert.equal(evaluateStrategyInvalidation({strategyId:'FX_MTF_EMA_PULLBACK_RSI_ATR_V1',signal,regime:'TREND'}).valid,true);
});
test('évidence prospective ne retient que les contrats Démo réglés et comptabilisés',()=>{
  const trades=Array.from({length:30},(_,i)=>({contractId:String(i),settled:true,stake:1,profit:i%3?0.5:-0.5}));
  assert.equal(evaluateProspectiveEvidence(trades).eligible,true);
  assert.equal(evaluateProspectiveEvidence(trades.slice(0,10)).eligible,false);
});
test('cycle achat puis règlement Deriv simulé sans double comptage',()=>{
  const ack=extractBuyConfirmation({buy:{contract_id:987654,transaction_id:123,buy_price:1,payout:1.85}});
  assert.equal(ack.contractId,'987654');
  const open=normalizeSettlement({contract_id:987654,status:'open',is_sold:0,is_expired:0});
  assert.equal(open.closed,false);
  const settled=normalizeSettlement({contract_id:987654,status:'won',is_expired:1,buy_price:1,sell_price:1.85,profit:.85});
  assert.equal(settled.closed,true);assert.equal(settled.profit,.85);assert.equal(settled.accountingCertain,true);
  const metrics=calculateTradePerformance([{contractId:ack.contractId,settled:settled.closed,accountingCertain:settled.accountingCertain,stake:1,profit:settled.profit},{contractId:ack.contractId,settled:true,stake:1,profit:.85}]);
  assert.equal(metrics.sample,1);assert.equal(metrics.netUnits,.85);
});
