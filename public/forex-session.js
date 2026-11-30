/** Forex live execution gate. Historical research is deliberately independent. */
export function forexLiveExecutionPermission(markets = []) {
  if (!Array.isArray(markets) || markets.length === 0) {
    return { allowed: false, reason: 'Aucun marché Forex sélectionné.' };
  }
  const closed = markets.filter(market => market?.exchange_is_open !== true);
  const suspended = markets.filter(market => market?.is_trading_suspended === true);
  if (closed.length || suspended.length) {
    const names = [...new Set([...closed, ...suspended].map(x => x.display_name || x.symbol || 'Marché inconnu'))];
    return { allowed: false, reason: `Trading Forex interdit : marché fermé ou suspendu (${names.join(', ')}). La recherche historique reste autorisée.` };
  }
  return { allowed: true, reason: 'Marchés Forex déclarés ouverts par Deriv.' };
}

export function weekendResearchMode(engine = 'forex') {
  return engine === 'forex'
    ? { researchAllowed: true, liveTradingAllowed: false, label: 'Recherche historique uniquement' }
    : { researchAllowed: false, liveTradingAllowed: false, label: 'Moteur non disponible dans cette phase' };
}
