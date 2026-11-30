import test from 'node:test';
import assert from 'node:assert/strict';
import { buildForexProposalRequest } from '../public/forex-proposal.js';
import { buildForexRelativeBarrier, settleForexContractOutcome } from '../public/forex-contract-backtest.js';

test('Higher/Lower proposal uses exact type and signed relative barrier',()=>{
  const higher=buildForexProposalRequest({symbol:'frxEURUSD',direction:'RISE',contractType:'HIGHER',barrier:'+0.00120',stake:3,currency:'USD',duration:5,durationUnit:'m'});
  assert.equal(higher.contract_type,'HIGHER'); assert.equal(higher.barrier,'+0.00120'); assert.equal(higher.duration_unit,'m');
  const lower=buildForexProposalRequest({symbol:'frxEURUSD',direction:'FALL',contractType:'LOWER',barrier:'-0.00120',stake:3,currency:'USD'});
  assert.equal(lower.contract_type,'LOWER'); assert.equal(lower.barrier,'-0.00120');
});
test('Touch/No Touch proposal requires correct relative barrier side',()=>{
  assert.equal(buildForexProposalRequest({symbol:'frxEURUSD',direction:'RISE',contractType:'ONETOUCH',barrier:'+0.001',stake:3,currency:'USD'}).contract_type,'ONETOUCH');
  assert.equal(buildForexProposalRequest({symbol:'frxEURUSD',direction:'RISE',contractType:'NOTOUCH',barrier:'-0.001',stake:3,currency:'USD'}).contract_type,'NOTOUCH');
  assert.throws(()=>buildForexProposalRequest({symbol:'frxEURUSD',direction:'RISE',contractType:'NOTOUCH',barrier:'+0.001',stake:3,currency:'USD'}),/Signe de barrière/);
});
test('Higher/Lower settles strictly at expiry; equality loses',()=>{
  assert.equal(settleForexContractOutcome('HIGHER','RISE',1.1,[{high:1.102,low:1.099,close:1.1011}],0.001),'WIN');
  assert.equal(settleForexContractOutcome('HIGHER','RISE',1.1,[{high:1.102,low:1.099,close:1.101}],0.002),'LOSS');
  assert.equal(settleForexContractOutcome('LOWER','FALL',1.1,[{high:1.101,low:1.097,close:1.099}],0.001),'LOSS');
});
test('Touch/No Touch use intraperiod high/low path, not only expiry close',()=>{
  const path=[{high:1.102,low:1.1005,close:1.101},{high:1.101,low:1.1005,close:1.1008}];
  assert.equal(settleForexContractOutcome('ONETOUCH','RISE',1.1,path,0.001),'WIN');
  assert.equal(settleForexContractOutcome('NOTOUCH','FALL',1.1,path,0.001),'LOSS');
  assert.equal(settleForexContractOutcome('NOTOUCH','RISE',1.1,path,0.001),'WIN');
});
test('barrier is relative, directional and quantized to symbol pip precision',()=>{
  assert.equal(buildForexRelativeBarrier({contractType:'HIGHER',direction:'RISE',atrValue:0.001,multiple:0.5,pipSize:5}),'+0.00050');
  assert.equal(buildForexRelativeBarrier({contractType:'NOTOUCH',direction:'RISE',atrValue:0.001,multiple:0.5,pipSize:5}),'-0.00050');
});

test('contract backtest refuses insufficient history and selection never chooses from TEST', async()=>{
  const {runForexContractBacktest,selectBestForexContractConfiguration}=await import('../public/forex-contract-backtest.js');
  const series={m15:[],m5:[],m1:[]};
  assert.equal(runForexContractBacktest(series,{strategyId:'FX_M5_BREAKOUT_ATR_V1',contractType:'HIGHER',direction:'RISE',durationMinutes:5}).status,'INSUFFICIENT_DATA');
  const selection=selectBestForexContractConfiguration(series,['PUT','HIGHER','ONETOUCH','NOTOUCH','MULTUP'],{strategyId:'FX_M5_BREAKOUT_ATR_V1'});
  assert.equal(selection.selected,null);
  assert.match(selection.selectionBasis,/TRAIN_ONLY/);
});
