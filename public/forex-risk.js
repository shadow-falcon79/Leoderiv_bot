/* leoGoldX Forex risk gate. It never sends orders; it only validates authorization. */
export const DEFAULT_FOREX_RISK_POLICY = Object.freeze({
  enabled: true,
  executionEnabled: false,
  demoOnly: true,
  maxConcurrentPositions: 1,
  maxTradesPerDay: null,
  maxLossPerDay: null,
  maxSessionDrawdown: null,
  maxStake: null,
  cooldownAfterLossMinutes: 30,
  martingaleEnabled: false
});

export function evaluateForexRisk(context = {}, policy = DEFAULT_FOREX_RISK_POLICY) {
  const reject = reason => ({ approved: false, reason });
  if (!policy || policy.enabled !== true) return reject('RiskEngine désactivé.');
  if (policy.executionEnabled !== true) return reject('Exécution verrouillée : validation et autorisation manquantes.');
  if (policy.demoOnly !== false && context.accountType !== 'DÉMO') return reject('Compte réel interdit par la politique de sécurité.');
  if (policy.martingaleEnabled === true) return reject('Martingale interdite.');
  if (!Number.isFinite(policy.maxStake) || policy.maxStake <= 0) return reject('Définis une mise valide avant l’autorisation.');
  if (!Number.isFinite(context.stake) || context.stake <= 0 || context.stake > policy.maxStake) return reject('Mise absente ou supérieure à la limite autorisée.');
  for (const [key, label] of [['maxLossPerDay','perte quotidienne'],['maxSessionDrawdown','drawdown de session']]) { const limit = policy[key]; if (limit != null && (!Number.isFinite(limit) || limit <= 0 || limit < context.stake)) return reject(`Limite de ${label} invalide : elle doit couvrir au minimum une perte complète de la mise.`); }
  if (policy.maxTradesPerDay != null && (!Number.isInteger(policy.maxTradesPerDay) || policy.maxTradesPerDay < 1)) return reject('Limite quotidienne de trades invalide.');
  if (!Number.isFinite(context.openPositions) || context.openPositions >= policy.maxConcurrentPositions) return reject('Limite de positions simultanées atteinte ou inconnue.');
  if (policy.maxTradesPerDay != null && (!Number.isFinite(context.tradesToday) || context.tradesToday >= policy.maxTradesPerDay)) return reject('Limite quotidienne de transactions atteinte ou inconnue.');
  if (policy.maxLossPerDay != null && (!Number.isFinite(context.lossToday) || context.lossToday >= policy.maxLossPerDay)) return reject('Limite de perte quotidienne atteinte ou inconnue.');
  if (policy.maxSessionDrawdown != null && (!Number.isFinite(context.sessionDrawdown) || context.sessionDrawdown >= policy.maxSessionDrawdown)) return reject('Limite de drawdown de session atteinte ou inconnue.');
  if (context.accountingCertain !== true) return reject('Résultat ou comptabilité de session incertain ; vérification requise.');
  if (context.cooldownActive === true) return reject('Période de pause après perte encore active.');
  if (context.marketOpen !== true || context.signalFresh !== true || context.proposalValid !== true) return reject('Marché, signal ou proposition Deriv non validé.');
  return { approved: true, reason: 'Contrôles de risque satisfaits.', stake: context.stake };
}
