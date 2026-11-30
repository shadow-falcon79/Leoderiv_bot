import test from 'node:test';
import assert from 'node:assert/strict';
import { validateSessionTicket, SESSION_WHITELIST_VERSION } from '../public/session-ticket.js';
const base = { engine:'forex', accountType:'DÉMO', scanId:'scan-test', scanIssuedAt:Date.now(), whitelistVersion:SESSION_WHITELIST_VERSION, marketOpen:true, symbol:'frxEURUSD', strategyId:'FX_MTF', contractType:'CALL', direction:'RISE', duration:5, durationUnit:'m', contractsForTypes:['PUT','CALL'], minDuration:1, maxDuration:15, stake:2, maxStake:5, currency:'USD', globalResearchBaseComplete:true, globalResearchStatus:'RESEARCH_RESULT', globalResearchFingerprint:'a'.repeat(64), globalResearchSignals:120, globalResearchNetUnits:18, globalResearchWinRate:.625 };
test('ticket complet et compatible accepté sans autoriser un ordre', () => { const r=validateSessionTicket(base); assert.equal(r.valid,true); assert.equal(r.code,'TICKET_VALID'); });
test('refuse compte réel ou inconnu', () => { assert.equal(validateSessionTicket({...base,accountType:'RÉEL'}).code,'DEMO_ACCOUNT_REQUIRED'); assert.equal(validateSessionTicket({...base,accountType:'COMPTE'}).valid,false); });
test('refuse contrats verrouillés, direction incohérente ou absents de contracts_for', () => { assert.equal(validateSessionTicket({...base,contractType:'HIGHER'}).code,'OPTION_NOT_ALLOWED'); assert.equal(validateSessionTicket({...base,direction:'FALL'}).code,'DIRECTION_CONTRACT_MISMATCH'); assert.equal(validateSessionTicket({...base,contractsForTypes:['PUT']}).code,'CONTRACT_NOT_IN_DERIV_CATALOG'); });
test('refuse les durées non autorisées, les unités ticks et les bornes Deriv', () => { assert.equal(validateSessionTicket({...base,duration:7}).code,'DURATION_NOT_ALLOWED'); assert.equal(validateSessionTicket({...base,durationUnit:'t'}).code,'DURATION_NOT_ALLOWED'); assert.equal(validateSessionTicket({...base,minDuration:10}).code,'DURATION_BELOW_DERIV_MIN'); assert.equal(validateSessionTicket({...base,maxDuration:3}).code,'DURATION_ABOVE_DERIV_MAX'); });
test('refuse mise hors limites, scan expiré et whitelist divergente', () => { assert.equal(validateSessionTicket({...base,stake:6}).code,'STAKE_INVALID'); assert.equal(validateSessionTicket({...base,scanIssuedAt:Date.now()-31*60*1000}).code,'SCAN_EXPIRED'); assert.equal(validateSessionTicket({...base,whitelistVersion:'old'}).code,'WHITELIST_VERSION_MISMATCH'); });

test('refuse une mise avec plus de deux décimales et comprend les bornes Deriv avec unité', () => { assert.equal(validateSessionTicket({...base,stake:1.234}).code,'STAKE_INVALID'); assert.equal(validateSessionTicket({...base,minDuration:'10m'}).code,'DURATION_BELOW_DERIV_MIN'); assert.equal(validateSessionTicket({...base,maxDuration:'1h'}).valid,true); });

test('bornes absentes ne sont pas interprétées comme une durée maximale nulle', () => { assert.equal(validateSessionTicket({...base,minDuration:null,maxDuration:null}).valid,true); });


test('normalise le code de contrat avant le contrôle directionnel', () => {
  assert.equal(validateSessionTicket({...base,contractType:'call',direction:'FALL'}).code,'DIRECTION_CONTRACT_MISMATCH');
  assert.equal(validateSessionTicket({...base,contractType:'call',direction:'RISE'}).valid,true);
});

test('refuse les horodatages de scan futurs ou nuls', () => {
  assert.equal(validateSessionTicket({...base,scanIssuedAt:Date.now()+60_000}).code,'SCAN_EXPIRED');
  assert.equal(validateSessionTicket({...base,scanIssuedAt:0}).code,'SCAN_EXPIRED');
});

test('ticket Forex accepte la nouvelle durée 3 minutes et conserve les bornes Deriv', () => {
  const result = validateSessionTicket({ ...base, duration:3, minDuration:3, maxDuration:3 });
  assert.equal(result.valid, true);
});

test('ticket Forex refuse une preuve Global absente ou non positive',()=>{assert.equal(validateSessionTicket({...base,globalResearchFingerprint:null}).code,'GLOBAL_RESEARCH_EVIDENCE_REQUIRED');assert.equal(validateSessionTicket({...base,globalResearchNetUnits:-1}).code,'GLOBAL_RESEARCH_TEST_FAILED');assert.equal(validateSessionTicket({...base,globalResearchSignals:29}).code,'GLOBAL_RESEARCH_TEST_FAILED');});
