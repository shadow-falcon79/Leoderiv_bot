import test from 'node:test';
import assert from 'node:assert/strict';
import { listSyntheticContracts, resolveSyntheticContract, syntheticContractDurationOptions, buildSyntheticRelativeBarrier } from '../public/synthetic-contracts.js';
import { settleSyntheticBarrierContract, runSyntheticContractResearch } from '../public/synthetic-contract-research.js';
import { buildSyntheticProposalRequest } from '../public/synthetic-proposal.js';

const higher = { contract_type: 'CALL', contract_display: 'Higher', min_contract_duration: '60s', max_contract_duration: '1d' };
const lower = { contract_type: 'PUT', contract_display: 'Lower', min_contract_duration: '60s', max_contract_duration: '1d' };
const touch = { contract_type: 'ONETOUCH', contract_display: 'Touch', min_contract_duration: '60s', max_contract_duration: '1d' };
const noTouch = { contract_type: 'NOTOUCH', contract_display: 'No Touch', min_contract_duration: '60s', max_contract_duration: '1d' };

test('catalogue Synthetic distingue les codes API bruts des familles et libellés', () => {
  const resolved = listSyntheticContracts([higher, lower, touch, noTouch]);
  assert.deepEqual(resolved.map(x => x.semanticType), ['HIGHER', 'LOWER', 'ONETOUCH', 'NOTOUCH']);
  assert.equal(resolved[0].apiType, 'CALL'); // code brut conservé pour l’adaptateur API
  assert.equal(resolved[0].family, 'HIGHER_LOWER');
  assert.equal(resolveSyntheticContract({ contract_type: 'CALL' }), null); // ne devine pas une famille ambiguë
});

test('les durées à barrière sont des minutes et respectent les bornes Deriv', () => {
  assert.deepEqual(syntheticContractDurationOptions(higher, [1, 5, 10, 15]).map(x => x.value), [1, 5, 10, 15]);
  assert.deepEqual(syntheticContractDurationOptions({ ...higher, min_contract_duration: '10m', max_contract_duration: '15m' }, [1, 5, 10, 15]).map(x => x.value), [10, 15]);
  assert.deepEqual(syntheticContractDurationOptions({ contract_type: 'ONETOUCH', contract_display: 'Touch' }, [1, 5]), []);
  assert.deepEqual(syntheticContractDurationOptions({ ...higher, min_contract_duration: '5t', max_contract_duration: '10t' }, [1, 5, 10, 15]), []);
});

test('barrière relative signée : Higher, Lower, Touch et No Touch', () => {
  const ticks = Array.from({ length: 30 }, (_, i) => ({ epoch: 1000 + i, quote: 100 + i * .1 }));
  assert.match(buildSyntheticRelativeBarrier({ ticks, semanticType: 'HIGHER', direction: 'RISE', pipSize: 2 }), /^\+\d+\.\d{2}$/);
  assert.match(buildSyntheticRelativeBarrier({ ticks, semanticType: 'LOWER', direction: 'FALL', pipSize: 2 }), /^-\d+\.\d{2}$/);
  assert.match(buildSyntheticRelativeBarrier({ ticks, semanticType: 'ONETOUCH', direction: 'FALL', pipSize: 2 }), /^-\d+\.\d{2}$/);
  assert.match(buildSyntheticRelativeBarrier({ ticks, semanticType: 'NOTOUCH', direction: 'RISE', pipSize: 2 }), /^-\d+\.\d{2}$/);
});

test('règlement Higher/Lower est strict et l’égalité perd', () => {
  assert.equal(settleSyntheticBarrierContract('HIGHER', 'RISE', 100, [{ quote: 101 }], 100.5), 'WIN');
  assert.equal(settleSyntheticBarrierContract('HIGHER', 'RISE', 100, [{ quote: 100.5 }], 100.5), 'LOSS');
  assert.equal(settleSyntheticBarrierContract('LOWER', 'FALL', 100, [{ quote: 99 }], 99.5), 'WIN');
  assert.equal(settleSyntheticBarrierContract('LOWER', 'FALL', 100, [{ quote: 99.5 }], 99.5), 'LOSS');
});

test('Touch/No Touch évaluent tout le chemin et non le seul tick final', () => {
  const path = [{ quote: 100.2 }, { quote: 101.1 }, { quote: 100.1 }];
  assert.equal(settleSyntheticBarrierContract('ONETOUCH', 'RISE', 100, path, 101), 'WIN');
  assert.equal(settleSyntheticBarrierContract('NOTOUCH', 'RISE', 100, [{ quote: 99.2 }, { quote: 99.8 }], 99), 'WIN');
  assert.equal(settleSyntheticBarrierContract('NOTOUCH', 'RISE', 100, [{ quote: 100.2 }, { quote: 98.9 }], 99), 'LOSS');
  assert.equal(settleSyntheticBarrierContract('ONETOUCH', 'FALL', 100, [{ quote: 98.9 }, { quote: 100.1 }], 99), 'WIN');
  assert.equal(settleSyntheticBarrierContract('NOTOUCH', 'FALL', 100, [{ quote: 100.2 }, { quote: 100.1 }], 101), 'WIN');
});

test('proposition Synthetic conserve le type API exact, la barrière signée et la durée en minutes', () => {
  const request = buildSyntheticProposalRequest({ symbol: 'R_50', direction: 'RISE', contractType: 'CALL', semanticType: 'HIGHER', family: 'HIGHER_LOWER', stake: 2, currency: 'USD', duration: 5, durationUnit: 'm', barrier: '+0.25' });
  assert.equal(request.contract_type, 'CALL');
  assert.equal(request.barrier, '+0.25');
  assert.equal(request.duration_unit, 'm');
  assert.equal(request.underlying_symbol, 'R_50');
  assert.equal(request.subscribe, 1);
  assert.throws(() => buildSyntheticProposalRequest({ symbol: 'R_50', direction: 'RISE', contractType: 'ONETOUCH', semanticType: 'ONETOUCH', family: 'TOUCH_NO_TOUCH', stake: 2, currency: 'USD', duration: 5, durationUnit: 't', barrier: '+0.25' }));
});

test('recherche contractuelle Synthetic à barrière refuse ticks au lieu de simuler une durée incorrecte', () => {
  const ticks = Array.from({ length: 200 }, (_, i) => ({ epoch: 1000 + i, quote: 100 + Math.sin(i / 5) }));
  const result = runSyntheticContractResearch(ticks, { strategyId: 'SYN_TICK_MOMENTUM_V1', marketKind: 'VOLATILITY', contractType: 'CALL', semanticType: 'HIGHER', duration: 5, durationUnit: 't', barrierMultiple: 2, minimumTrainSignals: 1, minimumTestSignals: 1 });
  assert.equal(result.status, 'INVALID_CONFIGURATION');
  assert.equal(result.executionAuthorized, false);
});

test('liste blanche statique Synthetic limite chaque famille et unité avant le verrou Deriv',async()=>{
 const { syntheticWhitelistAllows, syntheticWhitelistRule } = await import('../public/synthetic-contracts.js');
 assert.equal(syntheticWhitelistAllows('VOLATILITY','HIGHER','m',5),true);
 assert.equal(syntheticWhitelistAllows('STEP','NOTOUCH','m',15),true);
 assert.equal(syntheticWhitelistAllows('VOLATILITY','HIGHER','t',5),false);
 assert.equal(syntheticWhitelistAllows('VOLATILITY','ONETOUCH','m',2),false);
 assert.equal(syntheticWhitelistRule('STEP','NOTOUCH','m').status,'DEMO_TEST_REQUIRED');
});
test('proposition Touch/No Touch vérifie le signe relatif selon le sens du signal BOT',()=>{
 const touchRise=buildSyntheticProposalRequest({symbol:'R_50',direction:'RISE',contractType:'ONETOUCH',semanticType:'ONETOUCH',family:'TOUCH_NO_TOUCH',stake:2,currency:'USD',duration:5,durationUnit:'m',barrier:'+0.25'});
 const touchFall=buildSyntheticProposalRequest({symbol:'R_50',direction:'FALL',contractType:'ONETOUCH',semanticType:'ONETOUCH',family:'TOUCH_NO_TOUCH',stake:2,currency:'USD',duration:5,durationUnit:'m',barrier:'-0.25'});
 const noTouchRise=buildSyntheticProposalRequest({symbol:'R_50',direction:'RISE',contractType:'NOTOUCH',semanticType:'NOTOUCH',family:'TOUCH_NO_TOUCH',stake:2,currency:'USD',duration:5,durationUnit:'m',barrier:'-0.25'});
 const noTouchFall=buildSyntheticProposalRequest({symbol:'R_50',direction:'FALL',contractType:'NOTOUCH',semanticType:'NOTOUCH',family:'TOUCH_NO_TOUCH',stake:2,currency:'USD',duration:5,durationUnit:'m',barrier:'+0.25'});
 assert.equal(touchRise.barrier,'+0.25');assert.equal(touchFall.barrier,'-0.25');assert.equal(noTouchRise.barrier,'-0.25');assert.equal(noTouchFall.barrier,'+0.25');
 assert.throws(()=>buildSyntheticProposalRequest({symbol:'R_50',direction:'RISE',contractType:'ONETOUCH',semanticType:'ONETOUCH',family:'TOUCH_NO_TOUCH',stake:2,currency:'USD',duration:5,durationUnit:'m',barrier:'-0.25'}));
});

test('Touch/No Touch ne devient BOTH que si RISE et FALL ont chacun validation et proposition',async()=>{
 const { combineSyntheticTouchCandidates } = await import('../public/synthetic-contract-selection.js');
 const make=(direction,askPrice,payout)=>({id:'S1',name:'Strategy',contractType:'ONETOUCH',semanticType:'ONETOUCH',contractFamily:'TOUCH_NO_TOUCH',direction,duration:5,durationUnit:'m',barrier:direction==='RISE'?'+0.2':'-0.2',quote:{askPrice,payout,currency:'USD',longcode:'Deriv longcode'},economics:{approved:true,expectedNetPerStake:.1,lowerProbability:.7,breakEvenProbability:.5,netWinAmount:payout-askPrice},research:{train:{signals:40,wins:25,losses:15,netUnits:10},test:{signals:40,wins:25,losses:15,netUnits:10}},walkForward:{validated:true,validatedFolds:3,foldCount:3,aggregate:{signals:90,wins:60,losses:30,netUnits:30,wilsonLower99:.5}}});
 const combined=combineSyntheticTouchCandidates([make('RISE',2,3),make('FALL',2.2,3.1)]);
 assert.equal(combined.length,1);assert.equal(combined[0].direction,'BOTH');assert.equal(combined[0].quote.askPrice,2.2);assert.equal(combined[0].quote.payout,3);assert.equal(combined[0].barrier.RISE,'+0.2');assert.equal(combined[0].barrier.FALL,'-0.2');
 assert.equal(combineSyntheticTouchCandidates([make('RISE',2,3)]).length,0);
 assert.equal(combineSyntheticTouchCandidates([make('RISE',2,2),make('FALL',2.2,2.1)]).length,0);
});

test('recherche Synthetic expose les durées Rise/Fall de 1 à 10 ticks sous bornes contracts_for', async () => {
  const { syntheticContractDurationOptions, syntheticWhitelistAllows } = await import('../public/synthetic-contracts.js');
  const contract = { contract_type: 'CALL', contract_display: 'Rise', min_contract_duration: '1t', max_contract_duration: '10t' };
  const options = syntheticContractDurationOptions(contract, [1,2,3,4,5,6,7,8,9,10], 't');
  assert.deepEqual(options.map(row => row.value), [1,2,3,4,5,6,7,8,9,10]);
  for (let duration = 1; duration <= 10; duration++) assert.equal(syntheticWhitelistAllows('VOLATILITY', 'CALL', 't', duration), true);
  assert.equal(syntheticWhitelistAllows('VOLATILITY', 'CALL', 't', 11), false);
});
