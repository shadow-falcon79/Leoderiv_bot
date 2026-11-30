import { resolveSyntheticContract } from './synthetic-contracts.js';
/** Cross-engine ranking: combines live walk-forward evidence with persisted, deduplicated history.
 * Historical observations are confirmations of repeated research cycles, never extra trades.
 * This module only recommends; it never authorizes execution.
 */
export function historicalConfigurationKey(row = {}) {
  return [row.engine, row.symbol, row.strategyId, row.contractType, row.duration, row.durationUnit || 'm', row.direction, row.barrierMultiple ?? '']
    .map(value => String(value ?? '')).join('|');
}

function finite(value) { return Number.isFinite(Number(value)); }
function historicalFor(candidate, market, engine, historyByPeriod) {
  const duration = engine === 'synthetic' ? candidate.duration : candidate.durationMinutes;
  const unit = engine === 'synthetic' ? candidate.durationUnit : 'm';
  const row = { engine, symbol: market.symbol, strategyId: candidate.id, contractType: candidate.contractType,
    duration, durationUnit: unit, direction: candidate.direction, barrierMultiple: candidate.barrierMultiple ?? null };
  const key = historicalConfigurationKey(row);
  const periodRows = Object.values(historyByPeriod || {});
  const periods = periodRows.map(period => (period?.configurations || []).find(item => item.key === key)).filter(Boolean);
  if (!periods.length) return null;
  // Same scans can appear in daily/weekly/monthly/yearly views. Use maxima, not sums.
  const latest = [...periods].sort((a,b) => Number(b.lastSeenAt || 0) - Number(a.lastSeenAt || 0))[0];
  const demoById = new Map();
  for (const period of periodRows) for (const group of period?.demoTrades || []) if (group.key === key) {
    for (const trade of group.trades || []) if (trade.contractId) demoById.set(String(trade.contractId), trade);
  }
  const demoRows = [...demoById.values()];
  const periodWinRates = periods.map(item => Number(item.winRate)).filter(value => Number.isFinite(value));
  const periodPositiveRatio = periods.length ? periods.filter(item => Number(item.netUnits) > 0).length / periods.length : 0;
  const periodConsistency = periodWinRates.length ? periodWinRates.reduce((sum,value) => sum + value, 0) / periodWinRates.length : null;
  const demoWins = demoRows.filter(row => Number(row.profit) > 0).length;
  const demoLosses = demoRows.filter(row => Number(row.profit) < 0).length;
  return {
    observations: Math.max(...periods.map(item => Number(item.observations) || 0)),
    sampleSignals: Math.max(...periods.map(item => Number(item.sampleSignals) || 0)),
    wins: latest.wins, losses: latest.losses, netUnits: latest.netUnits, winRate: latest.winRate,
    lastSeenAt: Math.max(...periods.map(item => Number(item.lastSeenAt) || 0)),
    periodCoverage: periods.length, periodConsistency, periodPositiveRatio,
    demoTrades: demoRows.length, demoWins, demoLosses, demoNetProfit: demoRows.reduce((sum,row) => sum + Number(row.profit || 0), 0),
    demoWinRate: demoWins + demoLosses ? demoWins / (demoWins + demoLosses) : null
  };
}

function candidateEvidence(candidate, engine) {
  const wf = candidate.walkForward;
  const test = engine === 'synthetic' ? candidate.research?.test : (candidate.test || candidate.research?.test);
  const aggregate = wf?.aggregate;
  const signals = Number(aggregate?.signals ?? 0);
  const wins = Number(aggregate?.wins ?? 0), losses = Number(aggregate?.losses ?? 0);
  const net = Number(aggregate?.netUnits ?? 0);
  const wilson = Number(aggregate?.wilsonLowerBound ?? aggregate?.wilsonLower99 ?? 0);
  const testSignals = Number(test?.signals ?? 0), testNet = Number(test?.netUnits ?? 0);
  const globalEvidence = candidate.globalResearchEvidence;
  const globalTest = globalEvidence?.test || {};
  const globalSignals = Number(globalTest.signals ?? (Number(globalTest.wins || 0) + Number(globalTest.losses || 0)));
  const globalNet = Number(globalTest.netUnits ?? NaN);
  const globalWinRate = Number(globalTest.winRate ?? (globalSignals > 0 ? Number(globalTest.wins || 0) / globalSignals : NaN));
  const globalValid = globalEvidence?.baseComplete === true && /^[a-f0-9]{64}$/.test(String(globalEvidence?.fingerprint||'')) && ['RESEARCH_RESULT','INCREMENTAL_AGGREGATE'].includes(globalEvidence?.status) && (globalEvidence?.status !== 'INCREMENTAL_AGGREGATE' || globalEvidence?.baseStatus === 'RESEARCH_RESULT')
    && Number.isFinite(globalSignals) && globalSignals >= 30 && Number.isFinite(globalNet) && globalNet > 0
    && Number.isFinite(globalWinRate) && globalWinRate > 0.5;
  const quote = candidate.quote;
  const economics = engine === 'synthetic' ? candidate.economics : null;
  const expected = Number(engine === 'synthetic' ? economics?.expectedNetPerStake : candidate.expectedNetPerStake);
  const ask = Number(quote?.askPrice), payout = Number(quote?.payout);
  const valid = globalValid && wf?.validated === true && Number(wf?.validatedFolds || 0) >= 2 && signals >= 60 && net > 0 && wilson > 0.5
    && testSignals >= 30 && testNet > 0 && finite(ask) && ask > 0 && finite(payout) && payout > ask
    && finite(expected) && expected > 0 && (engine !== 'synthetic' || economics?.approved === true);
  return { valid, signals, wins, losses, net, wilson, testSignals, testNet, globalSignals, globalNet, globalWinRate, expected, ask, payout };
}

function contractAvailable(market, candidate, engine) {
  const type = String(candidate.contractType || '').toUpperCase();
  if (engine === 'synthetic') {
    return (market.contractsFor || []).some(raw => {
      const resolved = resolveSyntheticContract(raw);
      return resolved && resolved.apiType === type && resolved.semanticType === String(candidate.semanticType || '').toUpperCase()
        && resolved.family === candidate.contractFamily;
    });
  }
  return (market.availableDirectionalContracts || []).some(raw => String(raw.contract_type || '').toUpperCase() === type);
}

export function rankGlobalHistoricalConfigurations({ forexMarkets = [], syntheticMarkets = [], historyByPeriod = {}, minHistoryObservations = 2, nowMs = Date.now() } = {}) {
  const ranked = [], rejected = [];
  const add = (market, candidate, candidateIndex, engine) => {
    const evidence = candidateEvidence(candidate, engine);
    const history = historicalFor(candidate, market, engine, historyByPeriod);
    let reason = null;
    if (market.exchange_is_open !== true) reason = 'Marché non confirmé ouvert.';
    else if (!contractAvailable(market, candidate, engine)) reason = 'Contrat absent du catalogue contracts_for.';
    else if (!candidate.globalResearchEvidence?.baseComplete) reason = 'Backtest Global exact absent ou base incomplète pour cette configuration.';
    else if (!evidence.valid) reason = 'Preuves Global TEST, walk-forward, TEST récent ou économie live insuffisantes.';
    else if (!history || history.observations < minHistoryObservations) reason = `Historique insuffisant : ${history?.observations || 0}/${minHistoryObservations} cycles distincts.`;
    else if (history.sampleSignals < 30 || !(Number(history.netUnits) > 0) || !(Number(history.winRate) > 0.5)) reason = 'Dernière preuve historique non positive ou échantillon insuffisant.';
    if (reason) { rejected.push({ engine, symbol: market.symbol, strategyId: candidate.id || null, reason }); return; }
    const ageHours = Math.max(0, (nowMs - Number(history.lastSeenAt || 0)) / 3_600_000);
    const freshness = Math.exp(-ageHours / (24 * 14));
    const consistency = Number(history.periodConsistency ?? history.winRate);
    const historyQuality = Math.max(0, Math.min(1, consistency)) * Math.min(1, Number(history.sampleSignals) / 300) * (0.75 + 0.25 * Number(history.periodPositiveRatio || 0));
    const liveQuality = Math.max(0, Number(candidate.score ?? evidence.expected));
    const globalQuality = Math.max(0, Math.min(1, evidence.globalWinRate)) * Math.min(1, evidence.globalSignals / 300) * (0.75 + 0.25 * (evidence.globalNet > 0 ? 1 : 0));
    const baseScore = liveQuality * 0.45 + evidence.expected * 0.20 + historyQuality * 0.20 * freshness + globalQuality * 0.15;
    // Settled Demo contracts are a separate prospective evidence stream, deduplicated by contract_id.
    const demoQuality = history.demoTrades >= 5 ? Math.max(0, Math.min(1, Number(history.demoWinRate || 0))) : null;
    const score = demoQuality == null ? baseScore : baseScore * 0.90 + demoQuality * 0.10;
    ranked.push({ engine, market, candidate, candidateIndex, history, evidence, score });
  };
  for (const market of forexMarkets) (market.strategyCandidates || []).forEach((candidate, index) => add(market, candidate, index, 'forex'));
  for (const market of syntheticMarkets) (market.syntheticCandidates || []).forEach((candidate, index) => add(market, candidate, index, 'synthetic'));
  ranked.sort((a,b) => b.score - a.score || b.evidence.expected - a.evidence.expected || b.history.sampleSignals - a.history.sampleSignals);
  const ticket = row => row ? Object.freeze({ engine: row.engine, symbol: row.market.symbol, candidateIndex: row.candidateIndex,
    strategyId: row.candidate.id, contractType: row.candidate.contractType, direction: row.candidate.direction,
    duration: row.engine === 'synthetic' ? row.candidate.duration : row.candidate.durationMinutes,
    durationUnit: row.engine === 'synthetic' ? row.candidate.durationUnit : 'm', barrier: row.candidate.barrier ?? null,
    score: row.score, historyObservations: row.history.observations, historySignals: row.history.sampleSignals,
    historyWinRate: row.history.winRate, historyNetUnits: row.history.netUnits, historyPeriodCoverage: row.history.periodCoverage, historyPeriodConsistency: row.history.periodConsistency,
    globalResearchSignals: row.evidence.globalSignals, globalResearchNetUnits: row.evidence.globalNet, globalResearchWinRate: row.evidence.globalWinRate,
    globalResearchFingerprint: row.candidate.globalResearchEvidence?.fingerprint || null,
    demoTrades: row.history.demoTrades, demoWinRate: row.history.demoWinRate, demoNetProfit: row.history.demoNetProfit }) : null;
  return Object.freeze({ status: ranked.length ? 'PRIMARY_SELECTED' : 'NO_ADMISSIBLE_CONFIGURATION', primary: ticket(ranked[0]), reserve: ticket(ranked[1]),
    eligibleCount: ranked.length, rejected, executionAuthorized: false });
}
