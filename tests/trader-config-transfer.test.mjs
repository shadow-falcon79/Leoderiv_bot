import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
const app = await readFile(new URL('../public/app.js', import.meta.url), 'utf8');
test('le ticket transmet la définition de stratégie réellement enregistrée et sa fonction moteur',()=>{
  assert.match(app,/const strategyLibrary = selectedEngine === 'synthetic' \? SYNTHETIC_STRATEGIES : FOREX_STRATEGIES/);
  assert.match(app,/definition: strategyDefinition \? JSON\.parse\(JSON\.stringify\(strategyDefinition\)\) : null/);
  assert.match(app,/implementation: selectedEngine === 'synthetic' \? 'evaluateSyntheticTickStrategy' : 'evaluateForexStrategy'/);
  assert.match(app,/schemaVersion: 2/);
});
test('le Bot valide la définition contre la bibliothèque avant d’armer la session',()=>{
  assert.match(app,/registeredStrategy=strategyLibrary\.find/);
  assert.match(app,/s\.definition\?\.id!==registeredStrategy\.id/);
  assert.match(app,/s\.implementation!==expectedImplementation/);
});
test('le moteur surveille le symbole et la stratégie du ticket approuvé, pas une autre recommandation',()=>{
  assert.match(app,/const approvedTicket = traderConfig\.marketSelection\[0\]/);
  assert.match(app,/strategyId: approvedTicket\.strategy\.id/);
  assert.match(app,/ticketSnapshot: traderConfig\.marketSelection\[0\]/);
});
