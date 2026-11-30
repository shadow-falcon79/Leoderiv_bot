import test from 'node:test';
import assert from 'node:assert/strict';
import { matchUncertainBuyTransaction } from '../public/forex-reconcile.js';

const criteria = { stake: 3, contractType: 'CALL', buySentAtSec: 1_800_000_000, nowSec: 1_800_000_020, appId: '1234', symbol: 'frxEURUSD', displayName: 'EUR/USD', direction: 'RISE' };
const transaction = { action_type: 'buy', amount: -3, transaction_time: 1_800_000_003, contract_id: 987, app_id: '1234', shortcode: 'CALL_EURUSD_5M' };

test('retrouve un achat incertain par app id, montant, symbole, direction et heure', () => {
  const result = matchUncertainBuyTransaction([transaction], criteria);
  assert.equal(result.status, 'FOUND');
  assert.equal(result.transaction.contract_id, 987);
});

test('ne confond pas un autre montant ou un autre symbole', () => {
  assert.equal(matchUncertainBuyTransaction([{ ...transaction, amount: -4 }], criteria).status, 'NOT_FOUND');
  assert.equal(matchUncertainBuyTransaction([{ ...transaction, shortcode: 'PUT_GBPUSD_5M' }], criteria).status, 'AMBIGUOUS');
});

test('signale plusieurs achats correspondants comme ambigus', () => {
  assert.equal(matchUncertainBuyTransaction([transaction, { ...transaction, contract_id: 988 }], criteria).status, 'AMBIGUOUS');
});

test('refuse une liste de transactions invalide', () => {
  assert.equal(matchUncertainBuyTransaction(null, criteria).status, 'INVALID_STATEMENT');
});

test('reconnaît la variante Allow Equals exacte du contrat sélectionné', () => {
  const allowEquals = { ...transaction, shortcode: 'CALLE_EURUSD_5M' };
  assert.equal(matchUncertainBuyTransaction([allowEquals], { ...criteria, contractType: 'CALLE' }).status, 'FOUND');
});
