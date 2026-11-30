import test from 'node:test';
import assert from 'node:assert/strict';
import { analyzeForexRegime } from '../public/forex-quant-regime.js';
function candles(kind='trend',n=180){let p=1.1;return Array.from({length:n},(_,i)=>{const drift=kind==='trend'?.00008:0,noise=kind==='range'?Math.sin(i*.9)*.0005:Math.sin(i*1.7)*.00012;p+=drift+noise;const spread=.00025;return{epoch:i*60,open:p-spread/3,high:p+spread,low:p-spread,close:p};});}
test('Forex regime refuses insufficient or malformed OHLC',()=>{assert.equal(analyzeForexRegime(candles().slice(0,40)).status,'INSUFFICIENT_DATA');const bad=candles();bad[90].epoch=bad[89].epoch;assert.equal(analyzeForexRegime(bad).status,'INVALID_DATA');});
test('Forex regime reports finite independent features and explicit suitability',()=>{const r=analyzeForexRegime(candles());assert.equal(r.status,'OK');assert.ok(Number.isFinite(r.features.atr14));assert.ok(Number.isFinite(r.features.efficiencyRatio));assert.ok(Number.isFinite(r.features.adx14));assert.ok(['TREND','RANGE','CONFUSED'].includes(r.regime));assert.ok(r.suitability.meanReversion);assert.match(r.interpretation,/ne constitue ni une prévision/);});
test('Forex diagnostics never grant execution authority',()=>{const r=analyzeForexRegime(candles());assert.equal(r.executionAuthorized,undefined);});
