import test from 'node:test';
import assert from 'node:assert/strict';
import { forexLiveExecutionPermission, weekendResearchMode } from '../public/forex-session.js';

test('aucun démarrage Trader si un marché Forex est fermé', () => {
  const result = forexLiveExecutionPermission([{symbol:'frxEURUSD',display_name:'EUR/USD',exchange_is_open:false}]);
  assert.equal(result.allowed, false);
  assert.match(result.reason, /marché fermé/i);
  assert.match(result.reason, /recherche historique/i);
});

test('aucun démarrage Trader si le statut de marché est inconnu', () => {
  assert.equal(forexLiveExecutionPermission([{symbol:'frxEURUSD'}]).allowed, false);
});

test('Trader autorisé seulement si tous les marchés Forex sont explicitement ouverts', () => {
  assert.equal(forexLiveExecutionPermission([{symbol:'frxEURUSD',exchange_is_open:true},{symbol:'frxGBPUSD',exchange_is_open:true}]).allowed, true);
});

test('moteur Synthetic reste non disponible dans cette phase, sans recherche ni trading', () => {
  assert.deepEqual(weekendResearchMode('synthetic'), {researchAllowed:false,liveTradingAllowed:false,label:'Moteur non disponible dans cette phase'});
});
