/** Select exactly one primary quantitative recommendation and retain one private reserve.
 * Inputs are configurations already admitted by the engine's walk-forward, live quote and risk gates.
 * This module never authorizes execution.
 */
function candidateIsStillAdmissible(market, candidate) {
  if (!market || market.exchange_is_open !== true || !candidate) return false;
  if (!Number.isFinite(Number(candidate.score)) || Number(candidate.score) <= 0) return false;
  if (!Number.isFinite(Number(candidate.expectedNetPerStake)) || Number(candidate.expectedNetPerStake) <= 0) return false;
  if (candidate.walkForward?.validated !== true) return false;
  if (!Number.isFinite(Number(candidate.walkForward.aggregate?.signals)) || Number(candidate.walkForward.aggregate.signals) < Number(candidate.walkForward.foldCount || 3) * 30 || !Number.isFinite(Number(candidate.walkForward.aggregate?.netUnits)) || Number(candidate.walkForward.aggregate.netUnits) <= 0 || !Number.isFinite(Number(candidate.walkForward.aggregate?.wilsonLowerBound)) || Number(candidate.walkForward.aggregate.wilsonLowerBound) <= 0.5) return false;
  const contractType = String(candidate.contractType || '').trim().toUpperCase();
  const direction = String(candidate.direction || '').trim().toUpperCase();
  const duration = Number(candidate.durationMinutes);
  if (!['PUT','CALL'].includes(contractType) || (contractType === 'CALL' && direction !== 'RISE') || (contractType === 'PUT' && direction !== 'FALL')) return false;
  if (!Number.isInteger(duration) || ![1,5,15].includes(duration)) return false;
  if (!Number.isFinite(Number(candidate.test?.signals)) || Number(candidate.test.signals) < 30 || !Number.isFinite(Number(candidate.test?.netUnits)) || Number(candidate.test.netUnits) <= 0) return false;
  if (!candidate.quote || !Number.isFinite(Number(candidate.quote.askPrice)) || Number(candidate.quote.askPrice) <= 0 || !Number.isFinite(Number(candidate.quote.payout)) || Number(candidate.quote.payout) <= Number(candidate.quote.askPrice)) return false;
  const available = (market.availableDirectionalContracts || []).some(x => String(x.contract_type || '').toUpperCase() === contractType);
  return available;
}

export function scannerConfigurationKey(ticket = {}) {
  return [ticket.symbol, ticket.strategyId, ticket.contractType, ticket.duration, ticket.durationUnit || 'm'].map(value => String(value ?? '')).join('|');
}

export function rankScannerConfigurations(markets = [], { excludedConfigKeys = [] } = {}) {
  const excluded = new Set(excludedConfigKeys);
  const ranked = [];
  for (const market of markets) {
    for (const [candidateIndex, candidate] of (market?.strategyCandidates || []).entries()) {
      if (!candidateIsStillAdmissible(market, candidate)) continue;
      const ticket = { symbol: market.symbol, strategyId: candidate.id, contractType: candidate.contractType, duration: Number(candidate.durationMinutes), durationUnit: 'm' };
      if (excluded.has(scannerConfigurationKey(ticket))) continue;
      ranked.push({ market, candidate, candidateIndex });
    }
  }
  ranked.sort((a, b) => Number(b.candidate.score) - Number(a.candidate.score)
    || Number(b.candidate.expectedNetPerStake) - Number(a.candidate.expectedNetPerStake)
    || Number(b.candidate.test?.signals || 0) - Number(a.candidate.test?.signals || 0));
  const toTicket = row => row ? Object.freeze({
    symbol: row.market.symbol,
    engine: 'forex',
    candidateIndex: row.candidateIndex,
    strategyId: row.candidate.id,
    contractType: row.candidate.contractType,
    direction: row.candidate.direction,
    duration: Number(row.candidate.durationMinutes),
    durationUnit: 'm',
    score: Number(row.candidate.score),
    expectedNetPerStake: Number(row.candidate.expectedNetPerStake)
  }) : null;
  return Object.freeze({
    status: ranked.length ? 'PRIMARY_SELECTED' : 'NO_ADMISSIBLE_CONFIGURATION',
    primary: toTicket(ranked[0]),
    reserve: toTicket(ranked[1]),
    eligibleCount: ranked.length,
    executionAuthorized: false
  });
}
