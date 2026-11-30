/* Synthetic-only Deriv proposal handling for the three cahier-approved families. */
const VALID_TYPES = new Set(['CALL', 'PUT', 'HIGHER', 'LOWER', 'ONETOUCH', 'NOTOUCH']);
const BARRIER_TYPES = new Set(['HIGHER', 'LOWER', 'ONETOUCH', 'NOTOUCH']);

export function buildSyntheticProposalRequest({ symbol, direction, contractType, semanticType = contractType, family, stake, currency, duration, durationUnit = 't', barrier = null } = {}) {
  if (!/^[A-Za-z0-9_]{2,30}$/.test(String(symbol || ''))) throw new Error('Symbole Synthetic invalide.');
  const dir = String(direction || '').toUpperCase();
  const apiType = String(contractType || '').toUpperCase();
  const semantic = String(semanticType || '').toUpperCase();
  if (!VALID_TYPES.has(apiType) || !VALID_TYPES.has(semantic) || !['RISE', 'FALL'].includes(dir)) throw new Error('Type ou direction de contrat Synthetic invalide.');
  const isBarrier = BARRIER_TYPES.has(semantic);
  if (family && family !== (isBarrier ? (semantic === 'HIGHER' || semantic === 'LOWER' ? 'HIGHER_LOWER' : 'TOUCH_NO_TOUCH') : 'RISE_FALL')) throw new Error('Famille Synthetic incompatible avec le contrat.');
  if (semantic === 'CALL' && (apiType !== 'CALL' || dir !== 'RISE')) throw new Error('CALL Synthetic exige le code CALL et la direction RISE.');
  if (semantic === 'PUT' && (apiType !== 'PUT' || dir !== 'FALL')) throw new Error('PUT Synthetic exige le code PUT et la direction FALL.');
  if (semantic === 'HIGHER' && !['HIGHER', 'CALL'].includes(apiType)) throw new Error('Higher doit conserver le code Deriv exact retourné pour cette famille.');
  if (semantic === 'LOWER' && !['LOWER', 'PUT'].includes(apiType)) throw new Error('Lower doit conserver le code Deriv exact retourné pour cette famille.');
  if (semantic === 'HIGHER' && dir !== 'RISE' || semantic === 'LOWER' && dir !== 'FALL') throw new Error('Direction incompatible avec Higher/Lower.');
  if (semantic === 'ONETOUCH' && apiType !== 'ONETOUCH' || semantic === 'NOTOUCH' && apiType !== 'NOTOUCH') throw new Error('Code API Touch/No Touch incohérent.');
  if (isBarrier) {
    if (durationUnit !== 'm' || !/^[+-]\d+(?:\.\d+)?$/.test(String(barrier || '')) || Number(barrier) === 0) throw new Error('Les contrats Synthetic à barrière exigent une durée en minutes et une barrière relative signée.');
    const positive = Number(barrier) > 0;
    const expectedPositive = semantic === 'HIGHER' || semantic === 'ONETOUCH' && dir === 'RISE' || semantic === 'NOTOUCH' && dir === 'FALL';
    if (positive !== expectedPositive) throw new Error('Le signe de la barrière relative ne correspond pas au contrat et à la direction.');
  }
  if (!Number.isFinite(Number(stake)) || Number(stake) <= 0) throw new Error('Mise Synthetic invalide.');
  if (!/^[A-Za-z0-9]{2,20}$/.test(String(currency || ''))) throw new Error('Devise du compte indisponible.');
  if (!Number.isInteger(duration) || duration < 1 || !['t', 'm'].includes(durationUnit)) throw new Error('Durée Synthetic invalide.');
  if (isBarrier && durationUnit !== 'm') throw new Error('Les contrats Synthetic à barrière exigent une durée en minutes.');
  if (!isBarrier && barrier != null) throw new Error('Rise/Fall ne doit pas recevoir de barrière.');
  return {
    proposal: 1, amount: Number(stake), basis: 'stake', contract_type: apiType, currency: String(currency),
    duration, duration_unit: durationUnit, underlying_symbol: String(symbol), ...(isBarrier ? { barrier: String(barrier) } : {}), subscribe: 1
  };
}

export function buildSyntheticRiseFallProposalRequest(options = {}) {
  const direction = String(options.direction || '').toUpperCase();
  const type = options.contractType || (direction === 'RISE' ? 'CALL' : 'PUT');
  return buildSyntheticProposalRequest({ ...options, contractType: type, semanticType: type, family: 'RISE_FALL' });
}

export function extractSyntheticProposal(response) {
  const p = response?.proposal || response?.data?.proposal || response?.result?.proposal;
  const id = p?.id || p?.proposal_id, subscriptionId = response?.subscription?.id || response?.data?.subscription?.id;
  const askPrice = Number(p?.ask_price), payout = Number(p?.payout);
  if (!id || !subscriptionId || !Number.isFinite(askPrice) || !Number.isFinite(payout) || askPrice <= 0 || payout <= 0) return null;
  return { id: String(id), subscriptionId: String(subscriptionId), askPrice, payout,
    spot: Number.isFinite(Number(p.spot)) ? Number(p.spot) : null,
    spotTime: Number.isFinite(Number(p.spot_time)) ? Number(p.spot_time) : null,
    receivedAt: Date.now(), longcode: String(p.longcode || '') };
}
function wilsonLower99(wins, total) {
  if (!Number.isInteger(wins) || !Number.isInteger(total) || total <= 0 || wins < 0 || wins > total) return null;
  const z = 2.576, z2 = z * z, p = wins / total, d = 1 + z2 / total;
  return Math.max(0, (p + z2 / (2 * total) - z * Math.sqrt((p * (1 - p) + z2 / (4 * total)) / total)) / d);
}
export function evaluateSyntheticProposalEconomics(proposal, research, expectedStake, stakeTolerancePct = .01) {
  const reject = reason => ({ approved: false, reason });
  if (!proposal || !Number.isFinite(proposal.askPrice) || !Number.isFinite(proposal.payout) || proposal.askPrice <= 0 || proposal.payout <= proposal.askPrice) return reject('Proposition Synthetic invalide ou sans gain net potentiel.');
  if (!Number.isFinite(expectedStake) || expectedStake <= 0 || !Number.isFinite(stakeTolerancePct) || stakeTolerancePct < 0 || stakeTolerancePct > .05) return reject('Paramètres de mise Synthetic invalides.');
  if (proposal.askPrice > expectedStake || Math.abs(proposal.askPrice - expectedStake) > Math.max(.01, expectedStake * stakeTolerancePct)) return reject('La proposition Synthetic dépasse la mise de référence ou la tolérance.');
  const test = research?.test, total = Number(test?.wins) + Number(test?.losses);
  if (!Number.isFinite(total) || total < 30 || !Number.isFinite(test?.wins)) return reject('Échantillon contractuel Synthetic TEST insuffisant.');
  const lowerProbability = wilsonLower99(test.wins, total), breakEvenProbability = proposal.askPrice / proposal.payout;
  if (lowerProbability === null || lowerProbability <= breakEvenProbability) return reject('La borne Wilson 99 % ne dépasse pas le seuil de rentabilité de la proposition Synthetic.');
  const expectedNetPerStake = lowerProbability * proposal.payout - proposal.askPrice;
  return { approved: true, reason: 'Proposition Synthetic live et seuil économique prudents conformes ; recherche toujours NON VALIDÉE.',
    payoutMultiplier: proposal.payout / proposal.askPrice, lowerProbability, breakEvenProbability, expectedNetPerStake,
    netWinAmount: proposal.payout - proposal.askPrice, netLossAmount: -proposal.askPrice, confidenceLevel: .99,
    payoutSource: 'LIVE_DERIV_PROPOSAL', validityLabel: 'NON VALIDÉ', executionAuthorized: false };
}
