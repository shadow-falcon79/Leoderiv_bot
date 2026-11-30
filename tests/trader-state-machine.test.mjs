import test from 'node:test';
import assert from 'node:assert/strict';
import { TRADER_STATES, transitionTraderState, allowedTraderTransitions } from '../public/trader-state-machine.js';

test('la machine expose tous les états obligatoires de la Partie 19.7', () => {
  for (const state of ['IDLE','ARMED','WATCHING','SIGNAL','QUOTING','RISK_CHECK','BUYING','OPEN','SETTLED','UNCERTAIN','BLOCKED','STOPPED']) assert.ok(TRADER_STATES.includes(state));
});

test('le chemin normal impose chaque étape avant BUYING', () => {
  let state='IDLE';
  for (const next of ['ARMED','WATCHING','SIGNAL','QUOTING','RISK_CHECK','BUYING','OPEN','SETTLED','STOPPED']) {
    const result=transitionTraderState(state,next); assert.equal(result.valid,true,`${state} -> ${next}`); state=result.state;
  }
});

test('aucun achat direct depuis WATCHING ou SIGNAL sans proposition et risque', () => {
  assert.equal(transitionTraderState('WATCHING','BUYING').valid,false);
  assert.equal(transitionTraderState('SIGNAL','BUYING').valid,false);
  assert.equal(transitionTraderState('QUOTING','BUYING').valid,false);
});

test('les achats incertains doivent être rapprochés ou bloqués', () => {
  assert.equal(transitionTraderState('BUYING','UNCERTAIN').valid,true);
  assert.equal(transitionTraderState('UNCERTAIN','BLOCKED').valid,true);
  assert.equal(allowedTraderTransitions('BLOCKED').includes('BUYING'),false);
});

test('un nouveau cycle ne peut repartir qu’après STOPPED et nouvelle autorisation', () => {
  assert.equal(transitionTraderState('STOPPED','ARMED').valid,true);
  assert.equal(transitionTraderState('STOPPED','WATCHING').valid,false);
});

test('après règlement, la session est terminale et exige un nouveau scan puis une nouvelle autorisation', () => { assert.equal(transitionTraderState('SETTLED','WATCHING').valid,false); assert.equal(transitionTraderState('SETTLED','STOPPED').valid,true); assert.equal(transitionTraderState('SETTLED','ARMED').valid,false); });

test('chaque transition déclarée est acceptée et toute transition non déclarée est refusée',()=>{
  for(const state of TRADER_STATES){for(const next of TRADER_STATES){const allowed=allowedTraderTransitions(state).includes(next);const result=transitionTraderState(state,next);assert.equal(result.valid,allowed,`${state} -> ${next}`);}}
});
test('une erreur inattendue depuis IDLE peut être bloquée en sécurité',()=>{assert.equal(transitionTraderState('IDLE','BLOCKED').valid,true);});
