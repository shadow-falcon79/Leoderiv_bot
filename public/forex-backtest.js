/* Multi-timeframe backtest. Signals use only closed M15/M5/M1 candles at the decision time. */
import { evaluateForexStrategy } from './forex-strategies.js';

function summarize(trades) {
  const wins = trades.filter(t => t.outcome === 'WIN').length;
  const losses = trades.filter(t => t.outcome === 'LOSS').length;
  const flats = trades.filter(t => t.outcome === 'FLAT').length;
  let equity = 0, peak = 0, maxDrawdown = 0, streak = 0, maxLossStreak = 0;
  for (const trade of trades) {
    const delta = trade.outcome === 'WIN' ? 1 : trade.outcome === 'LOSS' ? -1 : 0;
    equity += delta; peak = Math.max(peak, equity); maxDrawdown = Math.max(maxDrawdown, peak - equity);
    streak = delta < 0 ? streak + 1 : 0; maxLossStreak = Math.max(maxLossStreak, streak);
  }
  const decided = wins + losses;
  const byDirection = {};
  for (const direction of ['RISE', 'FALL']) {
    const subset = trades.filter(t => t.direction === direction && t.outcome !== 'FLAT');
    const directionWins = subset.filter(t => t.outcome === 'WIN').length;
    const directionLosses = subset.length - directionWins;
    byDirection[direction] = { signals: subset.length, wins: directionWins, losses: directionLosses, winRate: subset.length ? directionWins / subset.length : null, netDirectionalUnits: directionWins - directionLosses };
  }
  const byContract = {};
  for (const [contractType, direction, allowEquals] of [['CALL', 'RISE', false], ['PUT', 'FALL', false], ['CALLE', 'RISE', true], ['PUTE', 'FALL', true]]) {
    const subset = trades.filter(t => t.direction === direction);
    const contractWins = subset.filter(t => t.outcome === 'WIN' || (allowEquals && t.outcome === 'FLAT')).length;
    const contractLosses = subset.length - contractWins;
    byContract[contractType] = { signals: subset.length, wins: contractWins, losses: contractLosses, flats: subset.filter(t => t.outcome === 'FLAT').length, winRate: subset.length ? contractWins / subset.length : null, netUnits: contractWins - contractLosses };
  }
  return { signals: trades.length, wins, losses, flats, winRate: decided ? wins / decided : null, netDirectionalUnits: wins - losses, maxLossStreak, maxDrawdownDirectionalUnits: maxDrawdown, byDirection, byContract };
}

function validSeries(list, step) {
  if (!Array.isArray(list) || list.length < 60) return false;
  let previous = -Infinity;
  return list.every(c => {
    const epoch = Number(c?.epoch), open = Number(c?.open), high = Number(c?.high), low = Number(c?.low), close = Number(c?.close);
    const valid = Number.isFinite(epoch) && epoch > previous && (previous === -Infinity || epoch - previous >= step) && [open, high, low, close].every(Number.isFinite) && high >= Math.max(open, close) && low <= Math.min(open, close) && high >= low;
    previous = epoch;
    return valid;
  });
}

export function runForexMultiTimeframeBacktest({ m15, m5, m1 } = {}, options = {}) {
  const strategyId = options.strategyId || 'FX_MTF_EMA_PULLBACK_RSI_ATR_V1';
  const durationMinutes = Number.isInteger(options.durationMinutes) && options.durationMinutes > 0 ? options.durationMinutes : 1;
  const splitRatio = Number.isFinite(options.splitRatio) ? Math.min(0.85, Math.max(0.55, options.splitRatio)) : 0.7;
  if (!validSeries(m15, 900) || !validSeries(m5, 300) || !validSeries(m1, 60)) {
    return { status: 'INSUFFICIENT_DATA', reason: 'Il faut au moins 60 bougies valides par timeframe (M15, M5, M1).', train: summarize([]), test: summarize([]), durationMinutes };
  }
  const splitIndex = Math.floor(m1.length * splitRatio);
  const train = [], test = [];
  let p5 = -1, p15 = -1, nextAllowedIndex = 59;
  for (let i = 59; i + durationMinutes < m1.length; i++) {
    if (i < nextAllowedIndex) continue;
    const decisionTime = Number(m1[i].epoch) + 60;
    while (p5 + 1 < m5.length && Number(m5[p5 + 1].epoch) + 300 <= decisionTime) p5++;
    while (p15 + 1 < m15.length && Number(m15[p15 + 1].epoch) + 900 <= decisionTime) p15++;
    if (p5 < 59 || p15 < 59) continue;
    if (Number(m1[i + 1]?.epoch) !== Number(m1[i].epoch) + 60 || Number(m1[i + durationMinutes]?.epoch) !== Number(m1[i].epoch) + durationMinutes * 60) continue;
    if (i < splitIndex && i + durationMinutes >= splitIndex) continue;
    const signal = evaluateForexStrategy(strategyId, {
      m15: m15.slice(Math.max(0, p15 - 99), p15 + 1),
      m5: m5.slice(Math.max(0, p5 - 99), p5 + 1),
      m1: m1.slice(Math.max(0, i - 99), i + 1)
    }, { lastCandlesClosed: true });
    if (signal.status !== 'CANDIDATE_SIGNAL') continue;
    const entry = Number(m1[i + 1]?.open);
    const exit = Number(m1[i + durationMinutes]?.close);
    if (!Number.isFinite(entry) || !Number.isFinite(exit)) continue;
    const delta = exit - entry;
    const outcome = Math.abs(delta) < Number.EPSILON ? 'FLAT' : (signal.direction === 'RISE' ? delta > 0 : delta < 0) ? 'WIN' : 'LOSS';
    const trade = { index: i, epoch: decisionTime, direction: signal.direction, entry, exit, outcome };
    (i < splitIndex ? train : test).push(trade);
    nextAllowedIndex = i + durationMinutes;
  }
  const trainStats = summarize(train), testStats = summarize(test);
  const minimumTestSignals = Number.isInteger(options.minimumTestSignals) ? options.minimumTestSignals : 30;
  return {
    status: testStats.wins + testStats.losses >= minimumTestSignals ? 'RESEARCH_RESULT' : 'INSUFFICIENT_TEST_SIGNALS',
    train: trainStats, test: testStats,
    split: { trainEndIndex: splitIndex - 1, testStartIndex: splitIndex, ratio: splitRatio },
    durationMinutes, strategyId,
    methodology: `Backtest multi-timeframes sans look-ahead : décision après clôture M1, dernières bougies M5/M15 déjà clôturées, entrée théorique à l’ouverture de M1 suivant et sortie après ${durationMinutes} minute(s). Résultat directionnel uniquement ; payout, spread, latence et exécution réelle non simulés.`
  };
}

export function selectBestForexDurationFromResults(results, minimumTrainSignals = 30, minimumTestSignals = 30) {
  const trainEligible = results.filter(result => {
    const train = result?.train;
    return train && train.wins + train.losses >= minimumTrainSignals && train.netDirectionalUnits > 0;
  });
  trainEligible.sort((a, b) => {
    const score = result => result.train.netDirectionalUnits / Math.max(1, result.train.wins + result.train.losses) - result.train.maxDrawdownDirectionalUnits * 0.002;
    return score(b) - score(a);
  });
  const bestTrainingDuration = trainEligible[0] || null;
  const selected = bestTrainingDuration && isForexResearchCandidate(bestTrainingDuration, minimumTestSignals) ? bestTrainingDuration : null;
  return { selected, bestTrainingDuration, results, selectionBasis: 'TRAIN_ONLY; final acceptance requires positive out-of-sample TEST' };
}

export function selectBestForexDuration(series, durations = [1, 3, 5, 15], options = {}) {
  const results = durations.map(durationMinutes => runForexMultiTimeframeBacktest(series, { ...options, durationMinutes }));
  const minimumTrainSignals = Number.isInteger(options.minimumTrainSignals) ? options.minimumTrainSignals : 30;
  const minimumTestSignals = Number.isInteger(options.minimumTestSignals) ? options.minimumTestSignals : 30;
  return selectBestForexDurationFromResults(results, minimumTrainSignals, minimumTestSignals);
}

export function isForexResearchCandidate(result, minimumSignals = 30) {
  const test = result?.test;
  return result?.status === 'RESEARCH_RESULT' && Number.isFinite(test?.wins) && Number.isFinite(test?.losses) && test.wins + test.losses >= minimumSignals && Number.isFinite(test?.netDirectionalUnits) && test.netDirectionalUnits > 0;
}
