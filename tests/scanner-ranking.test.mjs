import test from 'node:test';
import assert from 'node:assert/strict';
import { rankScannerConfigurations } from '../public/scanner-ranking.js';
const candidate=(id,score)=>({id,name:id,score,expectedNetPerStake:score/10,contractType:'PUT',direction:'FALL',durationMinutes:5,walkForward:{validated:true,foldCount:3,aggregate:{signals:90,netUnits:12,wilsonLowerBound:.58}},quote:{askPrice:2,payout:3.8},test:{signals:180,netUnits:12}});
const market=(symbol,cs)=>({symbol,exchange_is_open:true,availableDirectionalContracts:[{contract_type:'PUT'}],strategyCandidates:cs});
test('une seule recommandation principale est choisie globalement et la réserve reste distincte',()=>{const r=rankScannerConfigurations([market('A',[candidate('a',.5)]),market('B',[candidate('b',.9),candidate('c',.7)])]);assert.equal(r.primary.symbol,'B');assert.equal(r.primary.strategyId,'b');assert.equal(r.reserve.symbol,'B');assert.equal(r.reserve.strategyId,'c');assert.equal(r.executionAuthorized,false);});
test('refuse marché fermé, contrat absent, espérance négative ou walk-forward non validé',()=>{const bad= candidate('bad',.8);bad.expectedNetPerStake=-1;const r=rankScannerConfigurations([market('closed',[candidate('a',.9)]),{...market('missing',[candidate('b',.8)]),availableDirectionalContracts:[]},market('bad',[bad]),market('wf',[{...candidate('c',.7),walkForward:{validated:false}}])].map(x=>({...x,exchange_is_open:x.symbol!=='closed'})));assert.equal(r.status,'NO_ADMISSIBLE_CONFIGURATION');assert.equal(r.primary,null);});

test('après une session perdante, la configuration précédente peut être exclue pour promouvoir la suivante au prochain scan',()=>{const markets=[market('A',[candidate('a',.95)]),market('B',[candidate('b',.85)]),market('C',[candidate('c',.75)])];const failed={symbol:'A',strategyId:'a',contractType:'PUT',duration:5,durationUnit:'m'};const r=rankScannerConfigurations(markets,{excludedConfigKeys:[`${failed.symbol}|${failed.strategyId}|${failed.contractType}|${failed.duration}|${failed.durationUnit}`]});assert.equal(r.primary.symbol,'B');assert.equal(r.primary.strategyId,'b');assert.equal(r.reserve.symbol,'C');});



test('refuse les directions incohérentes, durées hors whitelist, payout invalide et TEST non positif',()=>{
  const base=candidate('strict',.9);
  for(const patch of [
    {direction:'RISE'},
    {durationMinutes:7},
    {quote:{askPrice:2,payout:2}},
    {test:{signals:180,netUnits:0}},
    {test:{signals:29,netUnits:10}}
  ]) {
    const r=rankScannerConfigurations([market('A',[{...base,...patch}])]);
    assert.equal(r.primary,null);
  }
});

test('refuse un walk-forward marqué validé mais sans agrégat robuste',()=>{const base=candidate('wf',.9);for(const aggregate of [null,{signals:30,netUnits:5,wilsonLowerBound:.6},{signals:90,netUnits:0,wilsonLowerBound:.6},{signals:90,netUnits:10,wilsonLowerBound:.5}]){const r=rankScannerConfigurations([market('A',[{...base,walkForward:{validated:true,foldCount:3,aggregate}}])]);assert.equal(r.primary,null);}});
