import test from 'node:test';
import assert from 'node:assert/strict';
import { evaluateScannerConfiguration, chooseScannerRecommendation } from '../public/scanner-recommendation.js';

const now=1_800_000_000_000;
const base={symbol:'frxEURUSD',engine:'forex',contractType:'PUT',contractFamily:'RISE_FALL',duration:5,durationUnit:'m',strategyId:'FX_TEST',marketOpen:true,dataQuality:'GOOD',walkForwardValidated:true,testSignals:250,lowerWinProbability:.62,regimeConfidence:'HIGH',liveProposal:{askPrice:2,payout:3.8,timestampMs:now}};
test('refuse toute recommandation sans validation walk-forward',()=>assert.equal(evaluateScannerConfiguration({...base,walkForwardValidated:false},now).eligible,false));
test('refuse une proposition périmée',()=>assert.equal(evaluateScannerConfiguration({...base,liveProposal:{...base.liveProposal,timestampMs:now-5001}},now).eligible,false));
test('refuse un échantillon de moins de 100 décisions',()=>assert.equal(evaluateScannerConfiguration({...base,testSignals:99},now).eligible,false));
test('calcule le seuil et recommande seulement après espérance prudente positive',()=>{const r=evaluateScannerConfiguration(base,now);assert.equal(r.eligible,true);assert.ok(r.conservativeExpectedNet>0);assert.equal(r.breakEvenProbability,2/3.8);});
test('ne recommande rien si aucune configuration admissible et n’autorise jamais l’exécution',()=>{const r=chooseScannerRecommendation([{...base,walkForwardValidated:false}],now);assert.equal(r.status,'NO_RECOMMENDATION');assert.equal(r.executionAuthorized,false);});
test('classe les configurations admissibles et exige une revue humaine',()=>{const r=chooseScannerRecommendation([base,{...base,symbol:'frxGBPUSD',lowerWinProbability:.66}],now);assert.equal(r.status,'HUMAN_REVIEW_REQUIRED');assert.equal(r.selected.symbol,'frxGBPUSD');assert.equal(r.executionAuthorized,false);});
