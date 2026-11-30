import test from 'node:test';
import assert from 'node:assert/strict';
import { FOREX_CONTRACT_CATALOG, normalizeAvailableForexContracts, isForexContractExecutionEligible, getDerivRiseFallContractType } from '../public/forex-contracts.js';

test('catalogue Forex autorise uniquement les trois familles choisies', () => {
  assert.ok(FOREX_CONTRACT_CATALOG.some(x => x.type === 'CALL'));
  assert.ok(FOREX_CONTRACT_CATALOG.some(x => x.type === 'PUTE'));
  assert.ok(FOREX_CONTRACT_CATALOG.some(x => x.type === 'CALLE'));
  assert.ok(FOREX_CONTRACT_CATALOG.some(x => x.type === 'ONETOUCH'));
  assert.equal(FOREX_CONTRACT_CATALOG.length, 8);
  assert.equal(FOREX_CONTRACT_CATALOG.some(x => x.type === 'MULTUP' || x.type === 'MULTDOWN'), false);
  assert.equal(isForexContractExecutionEligible('CALL'), true);
  assert.equal(isForexContractExecutionEligible('PUTE'), false);
  assert.equal(isForexContractExecutionEligible('CALLE'), false);
  assert.equal(getDerivRiseFallContractType('RISE'), 'CALL');
  assert.equal(getDerivRiseFallContractType('FALL'), 'PUT');
  assert.equal(getDerivRiseFallContractType('RISE', true), 'CALLE');
  assert.equal(getDerivRiseFallContractType('FALL', true), 'PUTE');
  assert.equal(isForexContractExecutionEligible('ONETOUCH'), false);
  assert.equal(isForexContractExecutionEligible('NOTOUCH'), false);
  assert.equal(isForexContractExecutionEligible('HIGHER'), false);
  assert.equal(isForexContractExecutionEligible('LOWER'), false);
  assert.equal(isForexContractExecutionEligible('MULTUP'), false);
});

test('CALL correspond à Rise et PUT à Fall selon la description officielle des contrats', () => {
  assert.equal(FOREX_CONTRACT_CATALOG.find(x=>x.type==='CALL').label,'Rise');
  assert.equal(FOREX_CONTRACT_CATALOG.find(x=>x.type==='PUT').label,'Fall');
  assert.equal(FOREX_CONTRACT_CATALOG.find(x=>x.type==='CALLE').label,'Rise or Equal');
  assert.equal(FOREX_CONTRACT_CATALOG.find(x=>x.type==='PUTE').label,'Fall or Equal');
});

test('catalogue ne conserve que les types explicitement retournés par contracts_for', () => {
  const result = normalizeAvailableForexContracts([{ contract_type: 'CALL' }, { contract_type: 'NOTOUCH' }, { contract_type: 'PUTE' }, { contract_type: 'UNKNOWN' }, { contract_type: 'CALL' }]);
  assert.deepEqual(result.map(x => x.type), ['CALL', 'NOTOUCH', 'PUTE']);
  const unsupported = normalizeAvailableForexContracts([{ contract_type: 'FUTURE_NEW_TYPE', contract_display: 'New type' }, { contract_type: 'MULTUP' }, { contract_type: 'MULTDOWN' }]);
  assert.deepEqual(unsupported, []);
});

test('le catalogue Forex est strictement limité aux trois familles approuvées', () => {
  const expected = 'CALL PUT CALLE PUTE HIGHER LOWER ONETOUCH NOTOUCH'.split(' ').sort();
  assert.deepEqual(FOREX_CONTRACT_CATALOG.map(item => item.type).sort(), expected);
  assert.equal(isForexContractExecutionEligible('MULTUP'), false);
  assert.equal(isForexContractExecutionEligible('MULTDOWN'), false);
});
