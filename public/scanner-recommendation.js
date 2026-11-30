/* Conservative Scanner recommendation layer. Suggestions only: never authorizes an order. */
const ALLOWED_FAMILIES = new Set(['RISE_FALL','HIGHER_LOWER','TOUCH_NO_TOUCH']);
const finite = value => Number.isFinite(Number(value));

export function evaluateScannerConfiguration(candidate, nowMs = Date.now()) {
  const reject = reason => ({ eligible: false, recommended: false, reason, score: null });
  if (!candidate || typeof candidate !== 'object') return reject('Configuration absente.');
  if (!candidate.symbol || !candidate.engine || !candidate.contractType || !candidate.strategyId) return reject('Marché, moteur, contrat ou stratégie manquant.');
  if (!ALLOWED_FAMILIES.has(candidate.contractFamily)) return reject('Famille de contrat non autorisée.');
  if (candidate.marketOpen !== true) return reject('Marché fermé ou statut non confirmé.');
  if (candidate.dataQuality !== 'GOOD') return reject('Qualité des données insuffisante.');
  if (candidate.walkForwardValidated !== true) return reject('Validation walk-forward indépendante absente.');
  if (!finite(candidate.testSignals) || Number(candidate.testSignals) < 100) return reject('Échantillon TEST inférieur à 100 décisions : non concluant.');
  if (!finite(candidate.lowerWinProbability) || Number(candidate.lowerWinProbability) <= 0 || Number(candidate.lowerWinProbability) >= 1) return reject('Borne basse de probabilité invalide.');
  const quote = candidate.liveProposal;
  if (!quote || !finite(quote.askPrice) || !finite(quote.payout) || !finite(quote.timestampMs)) return reject('Proposition Deriv live incomplète.');
  const age = nowMs - Number(quote.timestampMs);
  if (age < 0 || age > 5000) return reject('Proposition Deriv trop ancienne (plus de 5 secondes).');
  if (Number(quote.askPrice) <= 0 || Number(quote.payout) <= Number(quote.askPrice)) return reject('Proposition sans gain net potentiel.');
  const breakEven = Number(quote.askPrice) / Number(quote.payout);
  const expectedNet = Number(candidate.lowerWinProbability) * Number(quote.payout) - Number(quote.askPrice);
  if (Number(candidate.lowerWinProbability) <= breakEven) return reject('Borne basse de probabilité inférieure ou égale au seuil de rentabilité live.');
  if (expectedNet <= 0) return reject('Espérance prudente non positive après payout live.');
  const freshness = Math.max(0, 1 - age / 5000);
  const sampleFactor = Math.min(1, Number(candidate.testSignals) / 500);
  const qualityFactor = candidate.regimeConfidence === 'HIGH' ? 1 : candidate.regimeConfidence === 'MEDIUM' ? 0.7 : 0.4;
  const score = expectedNet / Number(quote.askPrice) * freshness * sampleFactor * qualityFactor;
  return {
    eligible: true, recommended: true, reason: 'Configuration admissible pour suggestion humaine ; aucun ordre autorisé.',
    score, breakEvenProbability: breakEven, conservativeExpectedNet: expectedNet,
    quoteAgeMs: age, testSignals: Number(candidate.testSignals),
    recommendation: {
      symbol: candidate.symbol, engine: candidate.engine, contractType: candidate.contractType,
      contractFamily: candidate.contractFamily, duration: candidate.duration,
      durationUnit: candidate.durationUnit, barrier: candidate.barrier ?? null,
      strategyId: candidate.strategyId
    }
  };
}

export function chooseScannerRecommendation(candidates = [], nowMs = Date.now()) {
  const evaluated = candidates.map(candidate => ({ candidate, evaluation: evaluateScannerConfiguration(candidate, nowMs) }));
  const eligible = evaluated.filter(item => item.evaluation.eligible)
    .sort((a,b) => b.evaluation.score - a.evaluation.score);
  return {
    status: eligible.length ? 'HUMAN_REVIEW_REQUIRED' : 'NO_RECOMMENDATION',
    selected: eligible[0] ? { ...eligible[0].evaluation.recommendation, score: eligible[0].evaluation.score,
      conservativeExpectedNet: eligible[0].evaluation.conservativeExpectedNet } : null,
    evaluated: evaluated.map(item => ({
      symbol: item.candidate?.symbol || null, eligible: item.evaluation.eligible,
      reason: item.evaluation.reason, score: item.evaluation.score
    })),
    executionAuthorized: false
  };
}
