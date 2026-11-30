/* Synthetic contract-specific tick research. No execution authority and no assumed USD payout. */
import { evaluateSyntheticTickStrategy, SYNTHETIC_STRATEGIES } from './synthetic-strategies.js';
import { buildSyntheticRelativeBarrier } from './synthetic-contracts.js';

const RISE_FALL = new Set(['CALL', 'PUT']);
const BARRIER_TYPES = new Set(['HIGHER', 'LOWER', 'ONETOUCH', 'NOTOUCH']);

function wilsonLower(wins, total, z = 2.576) {
  if (!Number.isInteger(wins) || !Number.isInteger(total) || total <= 0 || wins < 0 || wins > total) return null;
  const p = wins / total, z2 = z * z, d = 1 + z2 / total;
  return Math.max(0, (p + z2 / (2 * total) - z * Math.sqrt((p * (1 - p) + z2 / (4 * total)) / total)) / d);
}
function summarize(rows) {
  const wins = rows.filter(x => x.outcome === 'WIN').length, losses = rows.filter(x => x.outcome === 'LOSS').length;
  let equity = 0, peak = 0, drawdown = 0;
  for (const row of rows) { equity += row.outcome === 'WIN' ? 1 : -1; peak = Math.max(peak, equity); drawdown = Math.max(drawdown, peak - equity); }
  return { signals: rows.length, wins, losses, winRate: rows.length ? wins / rows.length : null, wilsonLower99: wilsonLower(wins, rows.length), netUnits: wins - losses, maxDrawdownUnits: drawdown };
}
function findExpiryIndex(rows, start, durationMinutes, toleranceSeconds) {
  const target = Number(rows[start]?.epoch) + durationMinutes * 60;
  let lo = start + 1, hi = rows.length - 1, answer = -1;
  while (lo <= hi) { const mid = (lo + hi) >> 1; if (rows[mid].epoch >= target) { answer = mid; hi = mid - 1; } else lo = mid + 1; }
  if (answer < 0 || rows[answer].epoch - target > toleranceSeconds) return -1;
  return answer;
}
function barrierSide(type, direction) {
  if (type === 'HIGHER') return 1;
  if (type === 'LOWER') return -1;
  if (type === 'ONETOUCH') return direction === 'RISE' ? 1 : -1;
  if (type === 'NOTOUCH') return direction === 'RISE' ? -1 : 1;
  return 0;
}
export function settleSyntheticRiseFall(contractType, entry, exit) {
  const type = String(contractType || '').toUpperCase(), start = Number(entry), end = Number(exit);
  if (!Number.isFinite(start) || !Number.isFinite(end) || start <= 0 || end <= 0) return null;
  if (type === 'CALL') return end > start ? 'WIN' : 'LOSS';
  if (type === 'PUT') return end < start ? 'WIN' : 'LOSS';
  return null;
}
export function settleSyntheticBarrierContract(semanticType, direction, entry, future, barrier) {
  const type = String(semanticType || '').toUpperCase(), start = Number(entry), level = Number(barrier);
  if (!BARRIER_TYPES.has(type) || !['RISE', 'FALL'].includes(String(direction).toUpperCase()) || !Number.isFinite(start) || !Number.isFinite(level) || !Array.isArray(future) || !future.length) return null;
  const exit = Number(future.at(-1)?.quote);
  if (!Number.isFinite(exit)) return null;
  if (type === 'HIGHER') return exit > level ? 'WIN' : 'LOSS';
  if (type === 'LOWER') return exit < level ? 'WIN' : 'LOSS';
  const side = barrierSide(type, String(direction).toUpperCase());
  const touched = side > 0 ? future.some(row => Number(row.quote) >= level) : future.some(row => Number(row.quote) <= level);
  return type === 'ONETOUCH' ? (touched ? 'WIN' : 'LOSS') : (touched ? 'LOSS' : 'WIN');
}
function normalizeInput(ticks) {
  if (!Array.isArray(ticks) || ticks.length < 100) return null;
  const rows = ticks.map(t => ({ epoch: Number(t?.epoch), quote: Number(t?.quote) }));
  if (rows.some(t => !Number.isFinite(t.epoch) || !Number.isFinite(t.quote) || t.quote <= 0)) return null;
  for (let i = 1; i < rows.length; i++) if (rows[i].epoch <= rows[i - 1].epoch) return null;
  return rows;
}

export function runSyntheticContractResearch(ticks, options = {}) {
  const { strategyId, marketKind, contractType, semanticType = contractType, durationUnit = 't', pipSize = 5, directionFilter = null,
    trainFraction = 0.6, minimumTrainSignals = 30, minimumTestSignals = 30, maxExpirySlippageSeconds = 3, maxTickGapSeconds = 3 } = options;
  const type = String(semanticType || '').toUpperCase(), apiType = String(contractType || '').toUpperCase();
  const reject = (status, reason) => ({ status, reason, train: summarize([]), test: summarize([]), executionAuthorized: false, validityLabel: 'NON VALIDÉ' });
  const rows = normalizeInput(ticks);
  if (!rows) return reject('INSUFFICIENT_DATA', 'Historique insuffisant, invalide ou ticks non strictement chronologiques.');
  if (!SYNTHETIC_STRATEGIES.some(s => s.id === strategyId && s.markets.includes(marketKind))) return reject('INVALID_CONFIGURATION', 'Stratégie ou marché Synthetic incompatible.');
  const isBarrier = BARRIER_TYPES.has(type);
  if (!(RISE_FALL.has(type) || isBarrier) || !apiType) return reject('INVALID_CONFIGURATION', 'Famille ou code de contrat Synthetic non pris en charge.');
  const duration = Number(options.duration ?? options.horizonTicks);
  if (!Number.isInteger(duration) || duration < 1 || duration > (durationUnit === 't' ? 100 : 1440)) return reject('INVALID_CONFIGURATION', 'Durée Synthetic invalide.');
  if (isBarrier && durationUnit !== 'm') return reject('INVALID_CONFIGURATION', 'Higher/Lower et Touch/No Touch sont réservés aux durées en minutes.');
  if (!isBarrier && !['t', 'm'].includes(durationUnit)) return reject('INVALID_CONFIGURATION', 'Unité Rise/Fall invalide.');
  if (isBarrier && (!Number.isFinite(Number(options.barrierMultiple)) || Number(options.barrierMultiple) <= 0)) return reject('INVALID_CONFIGURATION', 'Multiple de barrière Synthetic invalide.');
  if (!Number.isFinite(trainFraction) || (!Number.isFinite(options.testStartEpoch) && (trainFraction < 0.5 || trainFraction > 0.98))) return reject('INVALID_CONFIGURATION', 'Séparation chronologique invalide.');

  const split = Number.isFinite(options.testStartEpoch) ? Math.max(80, rows.findIndex(row => Number(row.epoch) >= Number(options.testStartEpoch)) < 0 ? rows.length - 1 : rows.findIndex(row => Number(row.epoch) >= Number(options.testStartEpoch))) : Math.floor(rows.length * trainFraction), decisions = [];
  if (split >= rows.length - 1) return reject('INSUFFICIENT_DATA', 'Aucune donnée de test nouvelle après le checkpoint.');
  let nextAllowedIndex = 79, incompleteTouchPaths = 0;
  for (let i = 79; i < rows.length - 1; i++) {
    if (i < nextAllowedIndex) continue;
    const signal = evaluateSyntheticTickStrategy(strategyId, rows.slice(Math.max(0, i - 79), i + 1), marketKind);
    if (signal.status !== 'RESEARCH_CANDIDATE') continue;
    if (directionFilter && signal.direction !== String(directionFilter).toUpperCase()) continue;
    if (type === 'HIGHER' && signal.direction !== 'RISE') continue;
    if (type === 'LOWER' && signal.direction !== 'FALL') continue;

    let endIndex = -1, outcome = null, entry = rows[i].quote, exit = null, barrier = null;
    if (durationUnit === 't') {
      endIndex = i + duration;
      if (endIndex >= rows.length) break;
      if (isBarrier) return reject('INVALID_CONFIGURATION', 'Les contrats Synthetic à barrière ne sont pas autorisés en ticks.');
      exit = rows[endIndex].quote;
      outcome = settleSyntheticRiseFall(type, entry, exit);
    } else {
      endIndex = findExpiryIndex(rows, i, duration, maxExpirySlippageSeconds);
      if (endIndex < 0) continue;
      const future = rows.slice(i + 1, endIndex + 1);
      if (!future.length) continue;
      if (type === 'ONETOUCH' || type === 'NOTOUCH') {
        let continuous = true;
        for (let j = i + 1; j <= endIndex; j++) if (rows[j].epoch - rows[j - 1].epoch > maxTickGapSeconds) { continuous = false; break; }
        if (!continuous) { incompleteTouchPaths++; continue; }
      }
      if (isBarrier) {
        barrier = buildSyntheticRelativeBarrier({ ticks: rows.slice(Math.max(0, i - 60), i + 1), semanticType: type, direction: signal.direction, multiple: Number(options.barrierMultiple), pipSize });
        if (!barrier) continue;
        const signedOffset = Number(barrier);
        const level = entry + signedOffset;
        outcome = settleSyntheticBarrierContract(type, signal.direction, entry, future, level);
        barrier = { relative: barrier, level };
      } else {
        outcome = settleSyntheticRiseFall(type, entry, future.at(-1).quote);
      }
      exit = future.at(-1).quote;
    }
    if (!outcome) continue;
    if (i < split && endIndex >= split) continue;
    decisions.push({ index: i, expiryIndex: endIndex, epoch: rows[i].epoch, direction: signal.direction, entry, exit, barrier, outcome });
    nextAllowedIndex = endIndex + 1;
  }
  const train = summarize(decisions.filter(x => x.index < split));
  const test = summarize(decisions.filter(x => x.index >= split));
  const enough = train.signals >= minimumTrainSignals && test.signals >= minimumTestSignals;
  return {
    status: enough ? 'RESEARCH_RESULT' : 'INSUFFICIENT_SAMPLE',
    reason: enough ? 'Recherche contractuelle Synthetic chronologique terminée.' : 'Nombre de décisions insuffisant dans TRAIN ou TEST.',
    strategyId, marketKind, contractType: apiType, semanticType: type, direction: type === 'HIGHER' ? 'RISE' : type === 'LOWER' ? 'FALL' : 'SIGNAL_SIDE',
    duration, durationUnit, barrierMultiple: isBarrier ? Number(options.barrierMultiple) : null,
    train, test, testOutcomes: options.includeTestOutcomes ? decisions.filter(x => x.index >= split).map(x => x.outcome) : undefined, splitEpoch: rows[split]?.epoch ?? null,
    diagnostics: { tickCount: rows.length, decisionCount: decisions.length, trainSignals: train.signals, testSignals: test.signals, incompleteTouchPaths, nonOverlappingContracts: true, strictChronology: true, trainTestBoundaryProtected: true, expirySettlement: durationUnit === 'm' ? 'FIRST_TICK_AT_OR_AFTER_EXPIRY_WITHIN_TOLERANCE' : 'EXACT_TICK_HORIZON' },
    limitations: [
      isBarrier ? 'Barrières relatives estimées à partir de la médiane des variations absolues passées ; à comparer à la barrière et au règlement Deriv réels.' : 'Règlement Rise/Fall simulé sur les ticks historiques.',
      durationUnit === 'm' ? 'Le tick le plus proche après l’échéance est un proxy historique ; Touch/No Touch excluent les chemins avec interruption supérieure à la tolérance ; seul le règlement Deriv en Démo confirme le spot exact.' : 'Payout, prix d’achat, frais et latence non simulés.',
      'Le prix et le payout live doivent être vérifiés séparément ; aucune valeur USD n’est déduite du backtest.',
      'Cette recherche n’autorise aucun achat Synthetic.'
    ],
    executionAuthorized: false, validityLabel: 'NON VALIDÉ'
  };
}

/** Expanding-window validation with disjoint chronological TEST blocks. Research only. */
export function runSyntheticWalkForwardValidation(ticks, options = {}) {
  const rows = Array.isArray(ticks) ? ticks : [];
  const foldCount = Math.max(3, Math.min(5, Number.isInteger(options.folds) ? options.folds : 3));
  const initialTrainFraction = Number.isFinite(options.initialTrainFraction) ? Math.min(0.75, Math.max(0.45, options.initialTrainFraction)) : 0.55;
  const minimumFoldSignals = Math.max(30, Number.isInteger(options.minimumFoldSignals) ? options.minimumFoldSignals : 30);
  const folds = [];
  for (let index = 0; index < foldCount; index++) {
    const startIndex = Math.floor(rows.length * (initialTrainFraction + (1 - initialTrainFraction) * index / foldCount));
    const endIndex = Math.min(rows.length, Math.floor(rows.length * (initialTrainFraction + (1 - initialTrainFraction) * (index + 1) / foldCount)));
    if (endIndex - startIndex < 30 || endIndex < 100) { folds.push({ fold: index + 1, status: 'INSUFFICIENT_WINDOW', test: summarize([]), reason: 'Fenêtre chronologique trop courte.' }); continue; }
    const prefix = rows.slice(0, endIndex);
    const result = runSyntheticContractResearch(prefix, {
      ...options, folds: undefined, trainFraction: startIndex / endIndex,
      minimumTrainSignals: Math.max(30, Number.isInteger(options.minimumTrainSignals) ? options.minimumTrainSignals : 30),
      minimumTestSignals: minimumFoldSignals
    });
    const passed = result.status === 'RESEARCH_RESULT' && result.test.signals >= minimumFoldSignals && result.test.netUnits > 0;
    folds.push({ fold: index + 1, status: passed ? 'FOLD_VALIDATED' : 'FOLD_NOT_VALIDATED', train: result.train, test: result.test,
      testStartEpoch: rows[startIndex]?.epoch ?? null, testEndEpoch: rows[endIndex - 1]?.epoch ?? null,
      reason: passed ? null : result.reason || 'La fenêtre TEST ne valide pas les critères.', selectedOnPastOnly: true });
  }
  const wins = folds.reduce((sum, fold) => sum + (Number(fold.test?.wins) || 0), 0);
  const losses = folds.reduce((sum, fold) => sum + (Number(fold.test?.losses) || 0), 0);
  const signals = wins + losses, netUnits = wins - losses, wilsonLower99 = wilsonLower(wins, signals);
  const validatedFolds = folds.filter(fold => fold.status === 'FOLD_VALIDATED').length;
  const validated = validatedFolds === foldCount && signals >= foldCount * minimumFoldSignals && netUnits > 0 && wilsonLower99 !== null && wilsonLower99 > 0.5;
  return { status: validated ? 'WALK_FORWARD_VALIDATED' : 'WALK_FORWARD_NOT_VALIDATED', validated, foldCount, validatedFolds,
    aggregate: { signals, wins, losses, netUnits, winRate: signals ? wins / signals : null, wilsonLower99 }, folds,
    methodology: `Walk-forward à fenêtres TEST chronologiques disjointes ; ${minimumFoldSignals} décisions minimum par fenêtre ; aucune sélection sur les fenêtres TEST.`,
    executionAuthorized: false, validityLabel: 'NON VALIDÉ' };
}
