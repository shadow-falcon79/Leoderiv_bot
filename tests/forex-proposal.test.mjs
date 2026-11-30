import test from 'node:test';
import assert from 'node:assert/strict';
import { buildForexProposalRequest, extractProposal, wilsonLowerBound, evaluateForexProposalEconomics } from '../public/forex-proposal.js';

test('construit les codes Rise/Fall Deriv avec leur sens officiel', () => {
  const rise = buildForexProposalRequest({ symbol: 'frxEURUSD', direction: 'RISE', stake: 3, currency: 'USD' });
  assert.equal(rise.proposal, 1); assert.equal(rise.contract_type, 'CALL'); assert.equal(rise.duration, 15); assert.equal(rise.duration_unit, 'm');
  const fall = buildForexProposalRequest({ symbol: 'frxEURUSD', direction: 'FALL', stake: 3, currency: 'USD', duration: 5, durationUnit: 'm' });
  assert.equal(fall.contract_type, 'PUT'); assert.equal(fall.duration, 5); assert.equal(rise.basis, 'stake'); assert.equal(rise.subscribe, 1);
  assert.equal(buildForexProposalRequest({symbol:'frxEURUSD',direction:'RISE',contractType:'CALLE',stake:3,currency:'USD'}).contract_type,'CALLE');
  assert.equal(buildForexProposalRequest({symbol:'frxEURUSD',direction:'FALL',contractType:'PUTE',stake:3,currency:'USD'}).contract_type,'PUTE');
  assert.throws(() => buildForexProposalRequest({ symbol: 'frxEURUSD', direction: 'RISE', contractType: 'PUT', stake: 3, currency: 'USD' }), /correspondance/);
});

test('refuse les paramètres de proposition incomplets', () => {
  assert.throws(() => buildForexProposalRequest({ symbol: 'frxEURUSD', direction: 'UP', stake: 3, currency: 'USD' }), /Direction/);
  assert.throws(() => buildForexProposalRequest({ symbol: 'frxEURUSD', direction: 'RISE', stake: 0, currency: 'USD' }), /Mise/);
});

test('extrait uniquement une proposition avec ID, prix et payout valides', () => {
  const quote = extractProposal({ proposal: { id: 'abc', ask_price: 3, payout: 5.4, spot_time: 1800000000, date_start: 1800000001 }, subscription: { id: 'sub-1' } });
  assert.equal(quote.id, 'abc'); assert.equal(quote.subscriptionId, 'sub-1'); assert.equal(quote.askPrice, 3); assert.equal(quote.payout, 5.4); assert.equal(quote.spotTime, 1800000000); assert.equal(quote.dateStart, 1800000001); assert.ok(Number.isFinite(quote.receivedAt));
  assert.equal(extractProposal({ proposal: { id: 'abc', ask_price: 0, payout: 5 }, subscription: { id: 'sub-2' } }), null);
  assert.equal(extractProposal({ proposal: { id: 'abc', ask_price: 3, payout: 5 } }), null);
});

test('borne Wilson prudente est inférieure au taux observé', () => { const lower = wilsonLowerBound(40, 50); assert.ok(lower > 0 && lower < 0.8); });

test('économie ne fixe pas de multiplicateur payout arbitraire et compare au seuil réel', () => {
  const research = { test: { signals: 50, wins: 45, losses: 5 } };
  const weak = evaluateForexProposalEconomics({ askPrice: 3, payout: 5.5 }, research, 3);
  const strong = evaluateForexProposalEconomics({ askPrice: 3, payout: 8 }, research, 3);
  assert.equal(weak.approved, true); assert.equal(strong.approved, true); assert.equal(strong.preferredPayout, false);
  const preferred = evaluateForexProposalEconomics({ askPrice: 3, payout: 9 }, research, 3); assert.equal(preferred.approved, true); assert.equal(preferred.preferredPayout, true); assert.ok(strong.lowerProbability > strong.breakEvenProbability);
});

test('économie live expose gain net, perte nette et espérance prudente sans payout historique',()=>{
  const result=evaluateForexProposalEconomics({id:'p1',subscriptionId:'s1',askPrice:3,payout:9},{test:{wins:28,losses:2}},3);
  assert.equal(result.approved,true); assert.equal(result.netWinAmount,6); assert.equal(result.netLossAmount,-3); assert.equal(result.payoutSource,'LIVE_DERIV_PROPOSAL'); assert.equal(result.historicalPayoutAssumed,false); assert.ok(Number.isFinite(result.expectedNetPerStake));
});

test('ne rejette pas un payout inférieur à 2x si l’espérance prudente live est positive', async () => {
  const { evaluateForexProposalEconomics } = await import('../public/forex-proposal.js');
  const result = evaluateForexProposalEconomics({ askPrice: 2, payout: 3.8 }, { test: { wins: 60, losses: 10 } }, 2);
  assert.equal(result.approved, true); assert.ok(result.lowerProbability > result.breakEvenProbability);
});

test('la proposition ne peut jamais dépasser la mise maximale de l’utilisateur', () => { const research={test:{wins:28,losses:2}}; assert.equal(evaluateForexProposalEconomics({askPrice:2.01,payout:6},research,2).approved,false); assert.equal(evaluateForexProposalEconomics({askPrice:1.99,payout:6},research,2).approved,true); });
