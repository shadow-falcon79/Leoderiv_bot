/* Deriv streaming proposal validation and conservative payout economics. */
const RISE_FALL = Object.freeze({ RISE: 'CALL', FALL: 'PUT', RISE_OR_EQUAL: 'CALLE', FALL_OR_EQUAL: 'PUTE' });
const BARRIER_TYPES = new Set(['HIGHER','LOWER','ONETOUCH','NOTOUCH']);
const SUPPORTED = new Set(['PUT','CALL','PUTE','CALLE','HIGHER','LOWER','ONETOUCH','NOTOUCH']);
function expectedBarrierSign(type,direction){
  if(type==='HIGHER')return 1;
  if(type==='ONETOUCH')return direction==='RISE'?1:-1;
  if(type==='LOWER')return -1;
  if(type==='NOTOUCH')return direction==='RISE'?-1:1;
  return 0;
}
export function buildForexProposalRequest({ symbol, direction, contractType, barrier, stake, currency, duration = 15, durationUnit = 'm' } = {}) {
  if (!/^\w{2,30}$/.test(String(symbol || ''))) throw new Error('Symbole Deriv invalide.');
  const directionCode=String(direction||'').toUpperCase(), requested=String(contractType||'').toUpperCase();
  if(!['RISE','FALL','RISE_OR_EQUAL','FALL_OR_EQUAL'].includes(directionCode))throw new Error('Direction Forex invalide.');
  const mapped=RISE_FALL[directionCode], type=requested||mapped;
  if(!SUPPORTED.has(type))throw new Error('Famille de contrat Forex non autorisée.');
  if(type==='CALL'&&directionCode!=='RISE'||type==='CALLE'&&directionCode!=='RISE'||type==='PUT'&&directionCode!=='FALL'||type==='PUTE'&&directionCode!=='FALL')throw new Error('Direction Forex ou correspondance Rise/Fall incompatible.');
  if(type==='HIGHER'&&directionCode!=='RISE'||type==='LOWER'&&directionCode!=='FALL')throw new Error('Higher/Lower incompatible avec la direction.');
  if(BARRIER_TYPES.has(type)){
    if(typeof barrier!=='string'||! /^[+-](?=.{1,19}$)\d+(?:\.\d+)?$/.test(barrier)||Number(barrier)===0)throw new Error('Barrière relative signée obligatoire pour ce contrat.');
    if(Math.sign(Number(barrier))!==expectedBarrierSign(type,directionCode))throw new Error('Signe de barrière incompatible avec le contrat et la stratégie.');
  } else if(barrier!==undefined&&barrier!==null&&barrier!=='') throw new Error('Rise/Fall ne doit pas recevoir de barrière.');
  if (!Number.isFinite(Number(stake)) || Number(stake) <= 0) throw new Error('Mise invalide.');
  if (!/^[A-Za-z0-9]{2,20}$/.test(String(currency || ''))) throw new Error('Devise du compte indisponible.');
  if (!Number.isInteger(duration) || duration < 1 || !['s', 'm', 'h', 'd', 't'].includes(durationUnit)) throw new Error('Durée de contrat invalide.');
  const request={proposal:1,amount:Number(stake),basis:'stake',contract_type:type,currency:String(currency),duration,duration_unit:durationUnit,underlying_symbol:String(symbol),subscribe:1};
  if(BARRIER_TYPES.has(type))request.barrier=barrier;
  return request;
}
export function extractProposal(response) {
  const proposal = response?.proposal || response?.data?.proposal || response?.result?.proposal;
  if (!proposal) return null;
  const id = proposal.id || proposal.proposal_id;
  const subscriptionId = response?.subscription?.id || response?.data?.subscription?.id;
  const askPrice = Number(proposal.ask_price), payout = Number(proposal.payout);
  if (!id || !subscriptionId || !Number.isFinite(askPrice) || !Number.isFinite(payout) || askPrice <= 0 || payout <= 0) return null;
  return { id: String(id), subscriptionId: String(subscriptionId), askPrice, payout, spot: Number.isFinite(Number(proposal.spot)) ? Number(proposal.spot) : null, spotTime: Number.isFinite(Number(proposal.spot_time)) ? Number(proposal.spot_time) : null, dateStart: Number.isFinite(Number(proposal.date_start)) ? Number(proposal.date_start) : null, receivedAt: Date.now(), longcode: String(proposal.longcode || '') };
}
export function wilsonLowerBound(wins, total, z = 1.96) {
  if (!Number.isInteger(wins) || !Number.isInteger(total) || total <= 0 || wins < 0 || wins > total) return null;
  const p = wins / total, z2 = z * z, denominator = 1 + z2 / total, center = p + z2 / (2 * total), margin = z * Math.sqrt((p * (1 - p) + z2 / (4 * total)) / total);
  return Math.max(0, (center - margin) / denominator);
}
export function evaluateForexProposalEconomics(proposal, research, expectedStake, minimumPayoutMultiplier = null, stakeTolerancePct = 0.01) {
  const reject = reason => ({ approved: false, reason });
  if (!proposal || !Number.isFinite(proposal.askPrice) || !Number.isFinite(proposal.payout) || proposal.askPrice <= 0 || proposal.payout <= proposal.askPrice) return reject('Proposition Deriv invalide ou sans gain potentiel net.');
  if (!Number.isFinite(expectedStake) || expectedStake <= 0 || !Number.isFinite(stakeTolerancePct) || stakeTolerancePct < 0 || stakeTolerancePct > 0.05) return reject('Paramètres de mise ou de tolérance invalides.');
  if (proposal.askPrice > expectedStake || Math.abs(proposal.askPrice - expectedStake) > Math.max(0.01, expectedStake * stakeTolerancePct)) return reject('La proposition dépasse la mise maximale ou ne correspond pas à la tolérance autorisée.');
  const test = research?.test, total = Number(test?.wins) + Number(test?.losses);
  if (!Number.isFinite(total) || total < 30 || !Number.isFinite(test?.wins)) return reject('Échantillon hors échantillon insuffisant.');
  const lowerProbability = wilsonLowerBound(test.wins, total, 2.576);
  const payoutMultiplier = proposal.payout / proposal.askPrice;
  if (Number.isFinite(minimumPayoutMultiplier) && minimumPayoutMultiplier > 0 && payoutMultiplier < minimumPayoutMultiplier) return reject(`Payout ${payoutMultiplier.toFixed(2)}x inférieur au seuil explicitement configuré ${minimumPayoutMultiplier.toFixed(2)}x.`);
  const breakEvenProbability = proposal.askPrice / proposal.payout;
  if (lowerProbability <= breakEvenProbability) return reject('La borne basse de réussite ne dépasse pas le seuil de rentabilité du payout proposé.');
  const expectedNetPerStake = lowerProbability * proposal.payout - proposal.askPrice;
  return { approved: true, reason: 'Proposition et espérance prudente conformes.', payoutMultiplier, preferredPayout: payoutMultiplier >= 3, lowerProbability, breakEvenProbability, expectedNetPerStake, expectedReturnOnStake: expectedNetPerStake / proposal.askPrice, netWinAmount: proposal.payout - proposal.askPrice, netLossAmount: -proposal.askPrice, payoutSource: 'LIVE_DERIV_PROPOSAL', confidenceLevel: 0.99, historicalPayoutAssumed: false };
}
