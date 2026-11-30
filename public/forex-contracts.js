/* Catalogue Deriv Forex : availability must be confirmed per symbol by contracts_for. */
export const FOREX_CONTRACT_CATALOG = Object.freeze([
  { type: 'PUT', family: 'RISE_FALL', label: 'Fall', prediction: 'Le prix termine en dessous du spot de référence.', status: 'DIRECTIONAL_BASE' },
  { type: 'CALL', family: 'RISE_FALL', label: 'Rise', prediction: 'Le prix termine au-dessus du spot de référence.', status: 'DIRECTIONAL_BASE' },
  { type: 'PUTE', family: 'RISE_FALL', label: 'Fall or Equal', prediction: 'Le prix termine en dessous ou égal au spot de référence.', status: 'LOCKED_ALLOW_EQUALS_V1' },
  { type: 'CALLE', family: 'RISE_FALL', label: 'Rise or Equal', prediction: 'Le prix termine au-dessus ou égal au spot de référence.', status: 'LOCKED_ALLOW_EQUALS_V1' },
  { type: 'HIGHER', family: 'HIGHER_LOWER', label: 'Higher', prediction: 'Le prix termine strictement au-dessus de la barrière relative.', status: 'LOCKED_DEMO_VALIDATION' },
  { type: 'LOWER', family: 'HIGHER_LOWER', label: 'Lower', prediction: 'Le prix termine strictement en dessous de la barrière relative.', status: 'LOCKED_DEMO_VALIDATION' },
  { type: 'ONETOUCH', family: 'TOUCH_NO_TOUCH', label: 'Touch', prediction: 'Le prix touche la barrière pendant la durée.', status: 'LOCKED_DEMO_VALIDATION' },
  { type: 'NOTOUCH', family: 'TOUCH_NO_TOUCH', label: 'No Touch', prediction: 'Le prix ne touche pas la barrière pendant la durée.', status: 'LOCKED_DEMO_VALIDATION' }
]);

export function normalizeAvailableForexContracts(rawContracts) {
  if (!Array.isArray(rawContracts)) return [];
  const byType = new Map(FOREX_CONTRACT_CATALOG.map(item => [item.type, item]));
  const seen = new Set();
  return rawContracts.flatMap(raw => {
    const type = String(raw?.contract_type || '').toUpperCase();
    const definition = byType.get(type);
    if (!type || !definition || seen.has(type)) return [];
    seen.add(type);
    return [{ ...definition, source: raw }];
  });
}

export function getForexContractDefinition(type) {
  return FOREX_CONTRACT_CATALOG.find(item => item.type === String(type || '').toUpperCase()) || null;
}

export function isForexContractExecutionEligible(type) {
  return ['CALL', 'PUT'].includes(String(type || '').toUpperCase());
}

export function getDerivRiseFallContractType(direction, allowEquals = false) {
  const key = `${String(direction || '').toUpperCase()}${allowEquals ? '_OR_EQUAL' : ''}`;
  return ({ RISE: 'CALL', FALL: 'PUT', RISE_OR_EQUAL: 'CALLE', FALL_OR_EQUAL: 'PUTE' })[key] || null;
}
