import test from 'node:test';
import assert from 'node:assert/strict';
import { resolveSyntheticContract, listSyntheticContracts } from '../public/synthetic-contracts.js';

// Deriv renvoie « Up/Down » comme catégorie pour Rise, Fall, Higher ET Lower.
const base = { contract_category: 'callput', contract_category_display: 'Up/Down', min_contract_duration: '5t', max_contract_duration: '10t' };

test('le libellé de catégorie « Up/Down » ne transforme jamais Fall en Rise', () => {
  const cases = [['CALL', 'Rise', 'RISE_FALL', 'CALL'], ['PUT', 'Fall', 'RISE_FALL', 'PUT'], ['CALL', 'Higher', 'HIGHER_LOWER', 'HIGHER'], ['PUT', 'Lower', 'HIGHER_LOWER', 'LOWER']];
  for (const [type, display, family, semantic] of cases) {
    const r = resolveSyntheticContract({ ...base, contract_type: type, contract_display: display });
    assert.equal(r?.family, family, `${type} ${display}`);
    assert.equal(r?.semanticType, semantic, `${type} ${display}`);
  }
});

test('libellé et type API contradictoires : contrat refusé plutôt que deviné', () => {
  assert.equal(resolveSyntheticContract({ ...base, contract_type: 'PUT', contract_display: 'Rise' }), null);
  assert.equal(resolveSyntheticContract({ ...base, contract_type: 'CALL', contract_display: 'Fall' }), null);
});

test('liste complète : Rise et Fall restent deux contrats distincts avec leur propre sens', () => {
  const list = listSyntheticContracts([
    { ...base, contract_type: 'CALL', contract_display: 'Rise' },
    { ...base, contract_type: 'PUT', contract_display: 'Fall' }
  ]);
  assert.deepEqual(list.map(c => `${c.apiType}:${c.semanticType}`), ['CALL:CALL', 'PUT:PUT']);
});
