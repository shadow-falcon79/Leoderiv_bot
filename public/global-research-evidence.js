/** Match manual scan/ticket configurations to the server Global Research worker's exact backtest output. */
const upper = value => String(value ?? '').trim().toUpperCase();
const duration = value => Number.isFinite(Number(value)) ? Number(value) : null;
const unit = value => String(value || 'm').trim().toLowerCase();
const barrier = value => value == null || value === '' ? '' : Number(value);

export function globalResearchEvidenceKey(row = {}) {
  return [upper(row.engine), String(row.symbol || ''), String(row.strategyId || row.id || ''), upper(row.contractType),
    duration(row.duration ?? row.durationMinutes), unit(row.durationUnit), upper(row.direction), barrier(row.barrierMultiple)].join('|');
}

export function buildGlobalResearchEvidenceIndex(report) {
  const index = new Map();
  const markets = Array.isArray(report?.markets) ? report.markets : [];
  for (const market of markets) {
    if (!market?.baseComplete || !Array.isArray(market.results)) continue;
    for (const result of market.results) {
      if (!result || typeof result !== 'object') continue;
      const engine = result.engine || market.engine;
      const row = { ...result, engine, symbol: result.symbol || market.symbol,
        duration: result.duration ?? result.durationMinutes, durationUnit: result.durationUnit || 'm',
        strategyId: result.strategyId || result.id,
        barrierMultiple: result.barrierMultiple ?? null,
        globalResearchFingerprint: market.researchFingerprint || null,
        globalResearchThroughEpoch: market.processedThroughEpoch ?? result.lastUpdatedEpoch ?? null,
        globalResearchBaseComplete: market.baseComplete === true,
        globalResearchMarketData: market.data || null };
      const key = globalResearchEvidenceKey(row);
      if (!index.has(key)) index.set(key, row);
    }
  }
  return index;
}

export function wilsonLowerBound(wins, signals, z = 1.96) {
  if (!Number.isFinite(wins) || !Number.isFinite(signals) || signals <= 0 || wins < 0 || wins > signals) return null;
  const p = wins / signals, z2 = z * z, denominator = 1 + z2 / signals;
  const center = p + z2 / (2 * signals), margin = z * Math.sqrt((p * (1 - p) + z2 / (4 * signals)) / signals);
  return Math.max(0, (center - margin) / denominator);
}

export function assessGlobalResearchEvidence(evidence, { minimumSignals = 30, exploratoryMinimumSignals = 20, requirePositiveNet = true } = {}) {
  const completedResearch = evidence?.status === 'RESEARCH_RESULT' || (evidence?.status === 'INCREMENTAL_AGGREGATE' && evidence?.baseStatus === 'RESEARCH_RESULT');
  const fingerprint = String(evidence?.globalResearchFingerprint || evidence?.fingerprint || '');
  if (!evidence || !(evidence.globalResearchBaseComplete === true || evidence.baseComplete === true) || !completedResearch || !/^[a-f0-9]{64}$/.test(fingerprint)) return { admissible:false, tier:'INVALID_OR_INCOMPLETE', reason:'Preuve Global absente, incomplète ou fingerprint invalide.' };
  const test = evidence.test || {}, signals = Number(test.signals ?? (Number(test.wins || 0) + Number(test.losses || 0))), netUnits = Number(test.netUnits);
  const wins = Number(test.wins), losses = Number(test.losses);
  if (!Number.isSafeInteger(signals) || signals < exploratoryMinimumSignals || !Number.isFinite(netUnits)) return { admissible:false, tier:'INSUFFICIENT_SAMPLE', reason:`Échantillon TEST inférieur au minimum exploratoire de ${exploratoryMinimumSignals}.`, signals };
  if (Number.isFinite(wins) && Number.isFinite(losses) && (wins < 0 || losses < 0 || wins + losses !== signals || Math.abs(netUnits - (wins - losses)) > 1e-8)) return { admissible:false, tier:'INCONSISTENT_METRICS', reason:'Les métriques TEST ne concordent pas.', signals };
  if (requirePositiveNet && netUnits <= 0) return { admissible:false, tier:'NON_POSITIVE_NET', reason:'Résultat net TEST non positif.', signals, netUnits };
  const lower = Number.isFinite(wins) ? wilsonLowerBound(wins, signals) : null;
  if (signals < minimumSignals) {
    if (lower == null || lower <= 0.35 || netUnits / signals < 0.15) return { admissible:false, tier:'EXPLORATORY_ONLY', reason:'Échantillon inférieur au seuil standard et preuve insuffisamment forte pour l’exception exploratoire.', signals, netUnits, wilsonLower95:lower };
    return { admissible:true, tier:'EXPLORATORY_STRONG', reason:'Admissible à titre exploratoire ; échantillon inférieur au seuil standard, validation renforcée requise.', signals, netUnits, wilsonLower95:lower };
  }
  return { admissible:true, tier:signals < 50 ? 'SCREENING_30_49' : signals < 100 ? 'SCREENING_50_99' : 'LARGER_SAMPLE_SCREEN', reason:'Filtre de présélection uniquement : ne prouve ni rentabilité future ni espérance nette après payout.', signals, netUnits, wilsonLower95:lower };
}

export function isGlobalResearchEvidenceAdmissible(evidence, options = {}) {
  return assessGlobalResearchEvidence(evidence, options).admissible;
}

export function matchGlobalResearchEvidence(index, config, options) {
  const evidence = index?.get(globalResearchEvidenceKey(config)) || null;
  return { evidence, admissible: isGlobalResearchEvidenceAdmissible(evidence, options) };
}


function matchSyntheticCandidate(index, market, candidate, minimumSignals) {
  const config = { engine: 'synthetic', symbol: market.symbol, strategyId: candidate.id || candidate.strategyId,
    contractType: candidate.contractType, duration: candidate.duration, durationUnit: candidate.durationUnit,
    direction: candidate.direction, barrierMultiple: candidate.barrierMultiple ?? null };
  if (candidate.direction === 'BOTH' && candidate.contractFamily === 'TOUCH_NO_TOUCH') {
    const rise = index.get(globalResearchEvidenceKey({ ...config, direction: 'RISE' })) || null;
    const fall = index.get(globalResearchEvidenceKey({ ...config, direction: 'FALL' })) || null;
    const options = { minimumSignals };
    if (!isGlobalResearchEvidenceAdmissible(rise, options) || !isGlobalResearchEvidenceAdmissible(fall, options)) return { evidence: null, admissible: false };
    const combine = (a, b, field) => ({ signals: Number(a?.[field]?.signals || 0) + Number(b?.[field]?.signals || 0),
      wins: Number(a?.[field]?.wins || 0) + Number(b?.[field]?.wins || 0),
      losses: Number(a?.[field]?.losses || 0) + Number(b?.[field]?.losses || 0),
      netUnits: Number(a?.[field]?.netUnits || 0) + Number(b?.[field]?.netUnits || 0) });
    const test = combine(rise, fall, 'test'), train = combine(rise, fall, 'train');
    test.winRate = test.signals ? test.wins / test.signals : null;
    return { evidence: { ...rise, direction: 'BOTH', status: 'RESEARCH_RESULT', test, train,
      globalResearchBaseComplete: true, globalResearchThroughEpoch: Math.min(Number(rise.globalResearchThroughEpoch || 0), Number(fall.globalResearchThroughEpoch || 0)),
      globalResearchFingerprint: rise.globalResearchFingerprint || fall.globalResearchFingerprint,
      directions: { RISE: rise, FALL: fall }, composite: true }, admissible: true };
  }
  return matchGlobalResearchEvidence(index, config, { minimumSignals });
}

export function attachGlobalResearchEvidence({ report, forexMarkets = [], syntheticMarkets = [], minimumSignals = 30 } = {}) {
  const index = buildGlobalResearchEvidenceIndex(report);
  const stats = { matchedForex: 0, rejectedForex: 0, matchedSynthetic: 0, rejectedSynthetic: 0, missingEvidence: 0, rejectedByGlobalTest: 0 };
  for (const market of forexMarkets) {
    const candidates = Array.isArray(market.strategyCandidates) ? market.strategyCandidates : [];
    const matched = [];
    for (const candidate of candidates) {
      const config = { engine: 'forex', symbol: market.symbol, strategyId: candidate.id || candidate.strategyId,
        contractType: candidate.contractType || candidate.chosenContractType, duration: candidate.durationMinutes ?? candidate.duration,
        durationUnit: 'm', direction: candidate.direction || candidate.chosenDirection, barrierMultiple: candidate.barrierMultiple ?? candidate.research?.barrierMultiple ?? null };
      const { evidence, admissible } = matchGlobalResearchEvidence(index, config, { minimumSignals });
      candidate.globalResearchEvidence = evidence ? { source: 'SERVER_GLOBAL_RESEARCH', status: (evidence.status === 'INCREMENTAL_AGGREGATE' && evidence.baseStatus === 'RESEARCH_RESULT') ? 'RESEARCH_RESULT' : evidence.status, workerStatus: evidence.status, baseStatus: evidence.baseStatus || null,
        test: evidence.test || null, train: evidence.train || null, quantitativeAssessment: assessGlobalResearchEvidence(evidence, { minimumSignals }), testPath: evidence.testPath || null,
        incrementalChunks: Number(evidence.incrementalChunks || 0), directions: evidence.directions || null, composite: evidence.composite === true, backtest: evidence, fingerprint: evidence.globalResearchFingerprint,
        throughEpoch: evidence.globalResearchThroughEpoch, baseComplete: evidence.globalResearchBaseComplete,
        marketData: evidence.globalResearchMarketData } : null;
      if (!evidence) { stats.missingEvidence++; continue; }
      if (!admissible) { stats.rejectedByGlobalTest++; continue; }
      matched.push(candidate); stats.matchedForex++;
    }
    stats.rejectedForex += Math.max(0, candidates.length - matched.length);
    market.strategyCandidates = matched;
    market.globalResearchMatchCount = matched.length;
    if (matched.length) {
      market.strategyCandidates.sort((a,b)=>Number(b.score||0)-Number(a.score||0));
      const best = market.strategyCandidates[0];
      market.globalResearchEvidence = best.globalResearchEvidence;
    }
  }
  for (const market of syntheticMarkets) {
    const candidates = Array.isArray(market.syntheticCandidates) ? market.syntheticCandidates : [];
    const matched = [];
    for (const candidate of candidates) {
      const { evidence, admissible } = matchSyntheticCandidate(index, market, candidate, minimumSignals);
      candidate.globalResearchEvidence = evidence ? { source: 'SERVER_GLOBAL_RESEARCH', status: (evidence.status === 'INCREMENTAL_AGGREGATE' && evidence.baseStatus === 'RESEARCH_RESULT') ? 'RESEARCH_RESULT' : evidence.status, workerStatus: evidence.status, baseStatus: evidence.baseStatus || null,
        test: evidence.test || null, train: evidence.train || null, quantitativeAssessment: assessGlobalResearchEvidence(evidence, { minimumSignals }), testPath: evidence.testPath || null,
        incrementalChunks: Number(evidence.incrementalChunks || 0), directions: evidence.directions || null, composite: evidence.composite === true, backtest: evidence, fingerprint: evidence.globalResearchFingerprint,
        throughEpoch: evidence.globalResearchThroughEpoch, baseComplete: evidence.globalResearchBaseComplete,
        marketData: evidence.globalResearchMarketData } : null;
      if (!evidence) { stats.missingEvidence++; continue; }
      if (!admissible) { stats.rejectedByGlobalTest++; continue; }
      matched.push(candidate); stats.matchedSynthetic++;
    }
    stats.rejectedSynthetic += Math.max(0, candidates.length - matched.length);
    market.syntheticCandidates = matched;
    market.globalResearchMatchCount = matched.length;
    market.bestResearch = matched[0] || null;
    for (const group of market.strategyReports || []) for (const row of group.contractReports || []) {
      const config = { engine: 'synthetic', symbol: market.symbol, strategyId: group.strategyId,
        contractType: row.contractType, duration: row.duration, durationUnit: row.durationUnit,
        direction: row.direction, barrierMultiple: row.barrierMultiple ?? null };
      const { evidence } = matchGlobalResearchEvidence(index, config, { minimumSignals });
      row.globalResearchEvidence = evidence ? { source: 'SERVER_GLOBAL_RESEARCH', status: (evidence.status === 'INCREMENTAL_AGGREGATE' && evidence.baseStatus === 'RESEARCH_RESULT') ? 'RESEARCH_RESULT' : evidence.status, workerStatus: evidence.status, baseStatus: evidence.baseStatus || null,
        test: evidence.test || null, train: evidence.train || null, quantitativeAssessment: assessGlobalResearchEvidence(evidence, { minimumSignals }), testPath: evidence.testPath || null,
        incrementalChunks: Number(evidence.incrementalChunks || 0), directions: evidence.directions || null, composite: evidence.composite === true, backtest: evidence, fingerprint: evidence.globalResearchFingerprint,
        throughEpoch: evidence.globalResearchThroughEpoch, baseComplete: evidence.globalResearchBaseComplete,
        marketData: evidence.globalResearchMarketData } : null;
    }
  }
  return { forexMarkets, syntheticMarkets, stats, evidenceCount: index.size,
    cycle: report?.cycle ?? null, completedAt: report?.completedAt ?? null, status: report?.status || 'UNKNOWN',
    executionAuthorized: false };
}
