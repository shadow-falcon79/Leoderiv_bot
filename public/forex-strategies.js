/*
 * leoGoldX — Forex strategy research library.
 * Candidate signal evaluator: order authorization is handled by separate proposal and risk gates; profitability is not established.
 * Input candles must be chronological, complete OHLC candles from a trusted data source.
 */

export const FOREX_STRATEGIES = Object.freeze([
  {
    id: 'FX_MTF_EMA_PULLBACK_RSI_ATR_V1',
    name: 'MTF Trend Pullback + RSI + ATR',
    status: 'RESEARCH_ONLY',
    marketScope: 'Forex majors first; each symbol must be verified independently',
    analysisTimeframes: ['M15', 'M5', 'M1'],
    contractDuration: 'Sélectionnée séparément par backtest parmi 1, 5 et 15 minutes',
    contractScope: ['RISE', 'FALL', 'RISE_OR_EQUAL', 'FALL_OR_EQUAL'],
    description: 'M15 définit la tendance, M5 valide le pullback vers EMA20 avec RSI/ATR, puis M1 confirme la reprise par cassure du plus haut/plus bas précédent. La durée du contrat est testée séparément.',
    entryRules: [
      'Au moins 60 bougies OHLC clôturées, valides et synchronisées sur M15, M5 et M1.',
      'RISE : M15 EMA20 > EMA50 et clôture au-dessus d’EMA50 ; M5 pullback près d’EMA20 dans ±0,25 ATR14, clôture au-dessus d’EMA20 et RSI14 entre 50 et 65 ; M1 clôture haussière au-dessus du plus haut de la bougie M1 précédente.',
      'FALL : M15 EMA20 < EMA50 et clôture sous EMA50 ; M5 pullback près d’EMA20 dans ±0,25 ATR14, clôture sous EMA20 et RSI14 entre 35 et 50 ; M1 clôture baissière sous le plus bas de la bougie M1 précédente.'
    ],
    rejectionRules: [
      'Une bougie M15, M5 ou M1 est non clôturée, manquante ou désordonnée.',
      'Tendance M15 EMA20/EMA50 absente ou incohérente.',
      'Pullback M5 absent ou RSI hors zone.',
      'Déclencheur M1 sans cassure confirmée.',
      'ATR nul, prix incohérent ou données trop anciennes.'
    ]
  },
  {
    id: 'FX_M5_BREAKOUT_ATR_V1', name: 'Breakout M5 + ATR', status: 'RESEARCH_ONLY',
    marketScope: 'Univers Forex configuré ; évaluation indépendante par symbole',
    analysisTimeframes: ['M5', 'M1'], contractScope: ['RISE', 'FALL', 'RISE_OR_EQUAL', 'FALL_OR_EQUAL'],
    description: 'Recherche une clôture M5 au-delà du plus haut/bas des 20 bougies précédentes, avec expansion de range et confirmation M1.',
    entryRules: ['20 bougies M5 antérieures disponibles', 'Range de la bougie de cassure >= 1,2 ATR14', 'Clôture dans le quart externe de la bougie', 'Confirmation M1 dans le même sens'],
    rejectionRules: ['Cassure non confirmée', 'Volatilité insuffisante', 'Données clôturées ou synchronisées manquantes']
  },
  {
    id: 'FX_MEAN_REVERSION_BB_RSI_V1', name: 'Mean Reversion Bollinger + RSI', status: 'RESEARCH_ONLY',
    marketScope: 'Univers Forex configuré ; évaluation indépendante par symbole',
    analysisTimeframes: ['M5', 'M1'], contractScope: ['RISE', 'FALL', 'RISE_OR_EQUAL', 'FALL_OR_EQUAL'],
    description: 'Recherche une réintégration des bandes Bollinger après extension, confirmée par RSI et clôture M1.',
    entryRules: ['Bollinger 20 périodes, 2 écarts-types', 'Clôture M5 précédente hors bande puis retour dans les bandes', 'RSI14 extrême puis réintégration', 'Confirmation M1 dans le sens du retour'],
    rejectionRules: ['Absence de réintégration', 'RSI non confirmé', 'Marché en impulsion persistante']
  }
]);

const noSignal = (reason, diagnostics = {}) => ({ status: 'NO_SIGNAL', reason, diagnostics });

function validCandles(candles) {
  if (!Array.isArray(candles) || candles.length < 60) return 'Il faut au moins 60 bougies OHLC.';
  let previous = -Infinity;
  for (const candle of candles) {
    const values = ['open', 'high', 'low', 'close'].map(key => Number(candle?.[key]));
    const epoch = Number(candle?.epoch);
    if (!Number.isFinite(epoch) || epoch <= previous) return 'Horodatages absents, dupliqués ou non croissants.';
    previous = epoch;
    if (values.some(value => !Number.isFinite(value)) || values[1] < Math.max(values[0], values[3]) || values[2] > Math.min(values[0], values[3]) || values[2] > values[1]) {
      return 'Bougie OHLC invalide ou incomplète.';
    }
  }
  return null;
}

function ema(values, period) {
  if (values.length < period) return null;
  const multiplier = 2 / (period + 1);
  let result = values.slice(0, period).reduce((sum, value) => sum + value, 0) / period;
  for (let i = period; i < values.length; i++) result = (values[i] - result) * multiplier + result;
  return result;
}

function rsi(values, period = 14) {
  if (values.length <= period) return null;
  let gains = 0, losses = 0;
  for (let i = 1; i <= period; i++) {
    const change = values[i] - values[i - 1];
    if (change > 0) gains += change; else losses -= change;
  }
  let averageGain = gains / period, averageLoss = losses / period;
  for (let i = period + 1; i < values.length; i++) {
    const change = values[i] - values[i - 1];
    averageGain = (averageGain * (period - 1) + Math.max(change, 0)) / period;
    averageLoss = (averageLoss * (period - 1) + Math.max(-change, 0)) / period;
  }
  if (averageLoss === 0) return averageGain === 0 ? 50 : 100;
  return 100 - (100 / (1 + averageGain / averageLoss));
}

function atr(candles, period = 14) {
  if (candles.length <= period) return null;
  const ranges = [];
  for (let i = 1; i < candles.length; i++) {
    const current = candles[i], previousClose = Number(candles[i - 1].close);
    ranges.push(Math.max(Number(current.high) - Number(current.low), Math.abs(Number(current.high) - previousClose), Math.abs(Number(current.low) - previousClose)));
  }
  const sample = ranges.slice(-period);
  return sample.reduce((sum, value) => sum + value, 0) / period;
}

export function evaluateForexMultiTimeframe({ m15, m5, m1 } = {}, options = {}) {
  if (options.lastCandlesClosed !== true) return noSignal('Les dernières bougies M15, M5 et M1 doivent être clôturées.');
  for (const [name, candles] of [['M15', m15], ['M5', m5], ['M1', m1]]) {
    const invalid = validCandles(candles);
    if (invalid) return noSignal(`${name} : ${invalid}`);
  }
  const c15 = m15.map(c => Number(c.close));
  const c5 = m5.map(c => Number(c.close));
  const ema20_15 = ema(c15, 20), ema50_15 = ema(c15, 50);
  const ema20_5 = ema(c5, 20), rsi14_5 = rsi(c5, 14), atr14_5 = atr(m5, 14);
  if (![ema20_15, ema50_15, ema20_5, rsi14_5, atr14_5].every(Number.isFinite) || atr14_5 <= 0) return noSignal('Indicateurs multi-timeframes indisponibles ou ATR nul.');
  const last15 = m15.at(-1), previous15 = m15.at(-2), last5 = m5.at(-1), previous5 = m5.at(-2), last1 = m1.at(-1), previous1 = m1.at(-2);
  if (Number(last15.epoch) - Number(previous15.epoch) !== 900 || Number(last5.epoch) - Number(previous5.epoch) !== 300 || Number(last1.epoch) - Number(previous1.epoch) !== 60) return noSignal('Dernières bougies M15/M5/M1 non consécutives ; reprise après une nouvelle série de bougies complètes.');
  const close15 = Number(last15.epoch) + 900, close5 = Number(last5.epoch) + 300, close1 = Number(last1.epoch) + 60;
  if (close15 > close5 || close5 > close1) return noSignal('Horodatages M15/M5/M1 incohérents : une timeframe plus lente est plus récente que le déclencheur M1.');
  const zone = atr14_5 * 0.25;
  const longPullback = Number(last5.low) >= ema20_5 - zone && Number(last5.low) <= ema20_5 + zone && Number(last5.close) > ema20_5 && rsi14_5 >= 50 && rsi14_5 <= 65;
  const shortPullback = Number(last5.high) >= ema20_5 - zone && Number(last5.high) <= ema20_5 + zone && Number(last5.close) < ema20_5 && rsi14_5 >= 35 && rsi14_5 <= 50;
  const longTrigger = Number(last1.close) > Number(last1.open) && Number(last1.close) > Number(previous1.high);
  const shortTrigger = Number(last1.close) < Number(last1.open) && Number(last1.close) < Number(previous1.low);
  const common = {
    ema20M15: ema20_15, ema50M15: ema50_15, ema20M5: ema20_5,
    rsi14M5: rsi14_5, atr14M5: atr14_5,
    candleEpochM15: Number(last15.epoch), candleEpochM5: Number(last5.epoch), candleEpochM1: Number(last1.epoch),
    candleEpoch: Number(last1.epoch)
  };
  if (ema20_15 > ema50_15 && Number(last15.close) > ema50_15 && longPullback && longTrigger) {
    return { status: 'CANDIDATE_SIGNAL', strategyId: FOREX_STRATEGIES[0].id, direction: 'RISE', reason: 'Tendance M15 haussière, pullback M5 et cassure de confirmation M1 concordants.', diagnostics: common, analysisTimeframes: ['M15', 'M5', 'M1'], requiresProposalValidation: true, requiresRiskApproval: true };
  }
  if (ema20_15 < ema50_15 && Number(last15.close) < ema50_15 && shortPullback && shortTrigger) {
    return { status: 'CANDIDATE_SIGNAL', strategyId: FOREX_STRATEGIES[0].id, direction: 'FALL', reason: 'Tendance M15 baissière, pullback M5 et cassure de confirmation M1 concordants.', diagnostics: common, analysisTimeframes: ['M15', 'M5', 'M1'], requiresProposalValidation: true, requiresRiskApproval: true };
  }
  return noSignal('Les conditions M15 + M5 + M1 ne sont pas toutes réunies.', common);
}


function bollinger(values, period = 20, deviations = 2) {
  if (values.length < period) return null;
  const sample = values.slice(-period);
  const mean = sample.reduce((a, b) => a + b, 0) / period;
  const variance = sample.reduce((a, b) => a + (b - mean) ** 2, 0) / period;
  const sd = Math.sqrt(variance);
  return { middle: mean, upper: mean + deviations * sd, lower: mean - deviations * sd };
}

export function evaluateForexStrategy(strategyId, series = {}, options = {}) {
  if (strategyId === FOREX_STRATEGIES[0].id) return evaluateForexMultiTimeframe(series, options);
  if (options.lastCandlesClosed !== true) return noSignal('Les dernières bougies doivent être clôturées.');
  const { m5, m1 } = series;
  for (const [name, candles] of [['M5', m5], ['M1', m1]]) {
    const invalid = validCandles(candles);
    if (invalid) return noSignal(`${name} : ${invalid}`);
  }
  const closes = m5.map(c => Number(c.close));
  const last = m5.at(-1), previous = m5.at(-2), trigger = m1.at(-1), priorTrigger = m1.at(-2);
  if (Number(trigger.epoch) + 60 > Number(last.epoch) + 300 || Number(trigger.epoch) + 60 <= Number(last.epoch)) {
    return noSignal('Bougies M5/M1 non synchronisées.');
  }
  const atrValue = atr(m5, 14);
  if (!Number.isFinite(atrValue) || atrValue <= 0) return noSignal('ATR M5 indisponible.');
  const confirmUp = Number(trigger.close) > Number(trigger.open) && Number(trigger.close) > Number(priorTrigger.high);
  const confirmDown = Number(trigger.close) < Number(trigger.open) && Number(trigger.close) < Number(priorTrigger.low);
  const common = { atr14M5: atrValue, candleEpochM5: Number(last.epoch), candleEpochM1: Number(trigger.epoch), candleEpoch: Number(trigger.epoch) };

  if (strategyId === 'FX_M5_BREAKOUT_ATR_V1') {
    const prior = m5.slice(-21, -1);
    if (prior.length !== 20) return noSignal('Historique insuffisant pour le breakout.');
    const high = Math.max(...prior.map(c => Number(c.high))), low = Math.min(...prior.map(c => Number(c.low)));
    const range = Number(last.high) - Number(last.low);
    const closePosition = range > 0 ? (Number(last.close) - Number(last.low)) / range : 0.5;
    const up = Number(last.close) > high && range >= 1.2 * atrValue && closePosition >= 0.75 && confirmUp;
    const down = Number(last.close) < low && range >= 1.2 * atrValue && closePosition <= 0.25 && confirmDown;
    if (up || down) return { status: 'CANDIDATE_SIGNAL', strategyId, direction: up ? 'RISE' : 'FALL', reason: 'Cassure M5, expansion ATR et confirmation M1 concordantes.', diagnostics: { ...common, breakoutHigh: high, breakoutLow: low, candleRange: range } };
    return noSignal('Cassure M5 + expansion ATR + confirmation M1 non réunies.', common);
  }

  if (strategyId === 'FX_MEAN_REVERSION_BB_RSI_V1') {
    if (m5.length < 22) return noSignal('Historique insuffisant pour Bollinger.');
    const priorBands = bollinger(closes.slice(0, -1));
    const currentBands = bollinger(closes);
    const rsiValue = rsi(closes, 14);
    if (!priorBands || !currentBands || !Number.isFinite(rsiValue)) return noSignal('Bollinger/RSI indisponibles.');
    const priorClose = Number(previous.close), close = Number(last.close);
    const long = priorClose < priorBands.lower && close > currentBands.lower && rsiValue >= 30 && rsiValue <= 45 && confirmUp;
    const short = priorClose > priorBands.upper && close < currentBands.upper && rsiValue >= 55 && rsiValue <= 70 && confirmDown;
    if (long || short) return { status: 'CANDIDATE_SIGNAL', strategyId, direction: long ? 'RISE' : 'FALL', reason: 'Réintégration Bollinger, RSI et confirmation M1 concordants.', diagnostics: { ...common, rsi14M5: rsiValue, bollingerUpper: currentBands.upper, bollingerLower: currentBands.lower } };
    return noSignal('Réintégration Bollinger + RSI + confirmation M1 non réunies.', { ...common, rsi14M5: rsiValue });
  }
  return noSignal(`Stratégie inconnue : ${strategyId}`);
}

export function evaluateForexStrategyLibrary(series = {}, options = {}) {
  return FOREX_STRATEGIES.map(strategy => ({ strategy, result: evaluateForexStrategy(strategy.id, series, options) }));
}

export function listForexStrategies() {
  return FOREX_STRATEGIES.map(strategy => ({ ...strategy, entryRules: [...strategy.entryRules], rejectionRules: [...strategy.rejectionRules] }));
}
