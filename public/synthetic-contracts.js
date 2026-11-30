/** Synthetic contract metadata adapter. Deriv contracts_for is the source of truth.
 * Keeps the raw API type separate from the settlement family/semantic type.
 */
const LABELS = Object.freeze({
  RISE_FALL: new Set(['CALL', 'PUT']),
  HIGHER_LOWER: new Set(['HIGHER', 'LOWER']),
  TOUCH_NO_TOUCH: new Set(['ONETOUCH', 'NOTOUCH'])
});
const TIME_UNITS = Object.freeze({ s: 1, m: 60, h: 3600, d: 86400 });

export const SYNTHETIC_CONTRACT_WHITELIST_VERSION = '1.3.0';
export const SYNTHETIC_STATIC_WHITELIST = Object.freeze([
  { marketKind: 'VOLATILITY', family: 'RISE_FALL', semanticTypes: ['CALL', 'PUT'], unit: 't', durations: [1, 2, 3, 4, 5, 6, 7, 8, 9, 10], status: 'RESEARCH_ONLY' },
  { marketKind: 'STEP', family: 'RISE_FALL', semanticTypes: ['CALL', 'PUT'], unit: 't', durations: [1, 2, 3, 4, 5, 6, 7, 8, 9, 10], status: 'RESEARCH_ONLY' },
  { marketKind: 'VOLATILITY', family: 'RISE_FALL', semanticTypes: ['CALL', 'PUT'], unit: 'm', durations: [5], status: 'NON_VALIDATED' },
  { marketKind: 'STEP', family: 'RISE_FALL', semanticTypes: ['CALL', 'PUT'], unit: 'm', durations: [5], status: 'NON_VALIDATED' },
  { marketKind: 'VOLATILITY', family: 'HIGHER_LOWER', semanticTypes: ['HIGHER', 'LOWER'], unit: 'm', durations: [1, 5, 10, 15], status: 'DEMO_TEST_REQUIRED' },
  { marketKind: 'STEP', family: 'HIGHER_LOWER', semanticTypes: ['HIGHER', 'LOWER'], unit: 'm', durations: [1, 5, 10, 15], status: 'DEMO_TEST_REQUIRED' },
  { marketKind: 'VOLATILITY', family: 'TOUCH_NO_TOUCH', semanticTypes: ['ONETOUCH', 'NOTOUCH'], unit: 'm', durations: [1, 5, 10, 15], status: 'DEMO_TEST_REQUIRED' },
  { marketKind: 'STEP', family: 'TOUCH_NO_TOUCH', semanticTypes: ['ONETOUCH', 'NOTOUCH'], unit: 'm', durations: [1, 5, 10, 15], status: 'DEMO_TEST_REQUIRED' }
]);

export function syntheticWhitelistRule(marketKind, semanticType, durationUnit) {
  const kind = String(marketKind || '').toUpperCase(), semantic = String(semanticType || '').toUpperCase(), unit = String(durationUnit || '').toLowerCase();
  return SYNTHETIC_STATIC_WHITELIST.find(rule => rule.marketKind === kind && rule.semanticTypes.includes(semantic) && rule.unit === unit) || null;
}
export function syntheticWhitelistAllows(marketKind, semanticType, durationUnit, duration) {
  const rule = syntheticWhitelistRule(marketKind, semanticType, durationUnit);
  return Boolean(rule && Number.isInteger(Number(duration)) && rule.durations.includes(Number(duration)));
}

export function parseSyntheticDuration(value) {
  const match = /^(\d+)([tsmhd])$/i.exec(String(value ?? '').trim());
  if (!match) return null;
  const amount = Number(match[1]);
  const unit = match[2].toLowerCase();
  if (!Number.isSafeInteger(amount) || amount <= 0) return null;
  return { amount, unit, seconds: unit === 't' ? null : amount * TIME_UNITS[unit] };
}

function normalizedLabel(raw) {
  return `${raw?.contract_display || ''} ${raw?.contract_category_display || ''} ${raw?.contract_category || ''}`
    .normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[_-]+/g, ' ');
}

export function resolveSyntheticContract(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const apiType = String(raw.contract_type || '').trim().toUpperCase();
  const label = normalizedLabel(raw);
  let family = null, semanticType = null;
  if (apiType === 'ONETOUCH' || /\b(touch|toucher)\b/.test(label) && !/no touch|notouch/.test(label)) {
    family = 'TOUCH_NO_TOUCH'; semanticType = 'ONETOUCH';
  } else if (apiType === 'NOTOUCH' || /\b(no touch|notouch|sans toucher)\b/.test(label)) {
    family = 'TOUCH_NO_TOUCH'; semanticType = 'NOTOUCH';
  } else if (apiType === 'HIGHER' || /\bhigher\b|\bsuperieur\b/.test(label)) {
    family = 'HIGHER_LOWER'; semanticType = 'HIGHER';
  } else if (apiType === 'LOWER' || /\blower\b|\binferieur\b/.test(label)) {
    family = 'HIGHER_LOWER'; semanticType = 'LOWER';
  } else if (apiType === 'CALL' || apiType === 'PUT') {
    // Le libellé de catégorie Deriv (« Up/Down ») est commun à Rise, Fall, Higher et Lower : il ne doit jamais décider du sens.
    // On lit d'abord le nom du contrat seul ; le type API (CALL = haut, PUT = bas) fait foi pour la direction.
    const own = normalizedLabel({ contract_display: raw.contract_display });
    const generic = label.replace(/\bup\s*\/\s*down\b/g, ' ').replace(/\bhausse\s*\/\s*baisse\b/g, ' ');
    const pick = text => /\bhigher\b|\bsuperieur\b/.test(text) ? ['HIGHER_LOWER', 'HIGHER']
      : /\blower\b|\binferieur\b/.test(text) ? ['HIGHER_LOWER', 'LOWER']
      : /\brise\b|\bup\b|\bhausse\b/.test(text) ? ['RISE_FALL', 'CALL']
      : /\bfall\b|\bdown\b|\bbaisse\b/.test(text) ? ['RISE_FALL', 'PUT'] : null;
    const picked = pick(own) || pick(generic);
    if (!picked) return null; // CALL/PUT seul ne distingue pas Rise/Fall de Higher/Lower.
    [family, semanticType] = picked;
    const upward = semanticType === 'CALL' || semanticType === 'HIGHER';
    if ((apiType === 'CALL') !== upward) return null; // libellé et type API contradictoires : ambigu, refusé.
  }
  if (!family || !LABELS[family].has(semanticType)) return null;
  return {
    apiType,
    semanticType,
    family,
    label: String(raw.contract_display || semanticType),
    minDuration: raw.min_contract_duration ?? null,
    maxDuration: raw.max_contract_duration ?? null,
    raw
  };
}

export function listSyntheticContracts(rawContracts) {
  if (!Array.isArray(rawContracts)) return [];
  const seen = new Set();
  return rawContracts.flatMap(raw => {
    const resolved = resolveSyntheticContract(raw);
    if (!resolved) return [];
    const key = `${resolved.family}:${resolved.semanticType}:${resolved.apiType}`;
    if (seen.has(key)) return [];
    seen.add(key);
    return [resolved];
  });
}

function withinBounds(contract, duration, unit) {
  const min = parseSyntheticDuration(contract.minDuration);
  const max = parseSyntheticDuration(contract.maxDuration);
  if (!min || !max) return false;
  if (min && max && ((min.unit === 't') !== (max.unit === 't'))) return false;
  if (unit === 't') {
    if ((min && min.unit !== 't') || (max && max.unit !== 't')) return false;
    return (!min || duration >= min.amount) && (!max || duration <= max.amount);
  }
  if ((min?.unit === 't') || (max?.unit === 't')) return false;
  const seconds = duration * 60;
  return (!min || seconds >= min.seconds) && (!max || seconds <= max.seconds);
}

export function syntheticContractDurationOptions(contract, presets = null, requestedUnit = null) {
  const resolved = contract?.family ? contract : resolveSyntheticContract(contract);
  if (!resolved) return [];
  const isBarrier = resolved.family !== 'RISE_FALL';
  const choices = presets || (isBarrier ? [1, 2, 3, 5, 10, 15, 30, 60] : [5, 10]);
  const unit = requestedUnit || (isBarrier ? 'm' : 't');
  if (isBarrier && unit !== 'm' || !isBarrier && !['t', 'm'].includes(unit)) return [];
  return [...new Set(choices)].filter(n => Number.isInteger(n) && n > 0 && withinBounds(resolved, n, unit))
    .map(value => ({ value, unit, label: unit === 't' ? `${value} ticks` : `${value} min` }));
}

function median(values) {
  if (!values.length) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
}

export function buildSyntheticRelativeBarrier({ ticks, semanticType, direction, multiple = 2, pipSize = null, maxGapSeconds = 3 } = {}) {
  const type = String(semanticType || '').toUpperCase();
  const dir = String(direction || '').toUpperCase();
  if (!['HIGHER', 'LOWER', 'ONETOUCH', 'NOTOUCH'].includes(type) || !['RISE', 'FALL'].includes(dir)) return null;
  if (!Number.isFinite(multiple) || multiple <= 0 || !Array.isArray(ticks) || ticks.length < 12) return null;
  const tail = ticks.slice(-61).map(row => ({ epoch: Number(row?.epoch), quote: Number(row?.quote) }));
  if (tail.some(x => !Number.isFinite(x.epoch) || !Number.isFinite(x.quote) || x.quote <= 0)) return null;
  const changes = [];
  for (let i = 1; i < tail.length; i++) { const gap = tail[i].epoch - tail[i - 1].epoch; const delta = Math.abs(tail[i].quote - tail[i - 1].quote); if (gap > 0 && gap <= maxGapSeconds && delta > 0) changes.push(delta); }
  const typicalMove = median(changes);
  if (!Number.isFinite(typicalMove) || typicalMove <= 0) return null;
  const digits = Number.isInteger(Number(pipSize)) ? Math.max(0, Math.min(10, Number(pipSize))) : 5;
  const offset = Number((typicalMove * multiple).toFixed(digits));
  if (!Number.isFinite(offset) || offset <= 0) return null;
  let side = 1;
  if (type === 'LOWER') side = -1;
  else if (type === 'ONETOUCH') side = dir === 'RISE' ? 1 : -1;
  else if (type === 'NOTOUCH') side = dir === 'RISE' ? -1 : 1;
  return `${side > 0 ? '+' : '-'}${offset.toFixed(digits)}`;
}

export function syntheticContractDirection(semanticType) {
  const type = String(semanticType || '').toUpperCase();
  if (type === 'CALL' || type === 'HIGHER') return 'RISE';
  if (type === 'PUT' || type === 'LOWER') return 'FALL';
  if (type === 'ONETOUCH' || type === 'NOTOUCH') return 'EITHER';
  return null;
}
