/** Session limits required by cahier des charges Part 19. */
export const DEFAULT_MAX_TRADES_PER_SESSION = 1;
export const DEFAULT_MAX_SESSION_DURATION_MINUTES = null;

export function evaluateTraderSessionGuard(context = {}) {
  const reject = (code, reason) => ({ stopped: true, code, reason });
  const startedAt = Number(context.startedAt), now = Number(context.now);
  if (!Number.isFinite(startedAt) || !Number.isFinite(now) || now < startedAt) return reject('SESSION_CLOCK_INVALID', 'Horloge de session invalide.');
  if (context.uncertain === true) return reject('ACCOUNTING_UNCERTAIN', 'Comptabilité incertaine : arrêt obligatoire.');
  if (context.marketOpen !== true) return reject('MARKET_NOT_OPEN', 'Marché fermé, suspendu ou statut inconnu.');
  const maxTrades = Number(context.maxTrades);
  if (!Number.isInteger(maxTrades) || maxTrades < 1) return reject('SESSION_TRADE_LIMIT_INVALID', 'Limite de trades par session invalide.');
  if (Number(context.trades) >= maxTrades) return reject('SESSION_TRADE_LIMIT', `Limite de ${maxTrades} trade(s) par session atteinte.`);
  const maxDurationMs = context.maxDurationMs == null || context.maxDurationMs === '' ? null : Number(context.maxDurationMs);
  if (maxDurationMs != null && (!Number.isFinite(maxDurationMs) || maxDurationMs <= 0)) return reject('SESSION_DURATION_INVALID', 'Durée maximale de session invalide.');
  if (maxDurationMs != null && now - startedAt >= maxDurationMs) return reject('SESSION_DURATION_LIMIT', 'Durée maximale de session dépassée.');
  if (context.maxLoss != null && context.maxLoss !== '' && (!Number.isFinite(Number(context.loss)) || !Number.isFinite(Number(context.maxLoss)) || Number(context.maxLoss) <= 0)) return reject('RISK_LIMITS_INVALID', 'Limite de perte quotidienne invalide.');
  if (context.maxDrawdown != null && context.maxDrawdown !== '' && (!Number.isFinite(Number(context.drawdown)) || !Number.isFinite(Number(context.maxDrawdown)) || Number(context.maxDrawdown) <= 0)) return reject('RISK_LIMITS_INVALID', 'Limite de drawdown de session invalide.');
  if (context.maxLoss != null && context.maxLoss !== '' && Number(context.loss) >= Number(context.maxLoss)) return reject('DAILY_LOSS_LIMIT', 'Perte maximale quotidienne atteinte.');
  if (context.maxDrawdown != null && context.maxDrawdown !== '' && Number(context.drawdown) >= Number(context.maxDrawdown)) return reject('SESSION_DRAWDOWN_LIMIT', 'Drawdown maximal de session atteint.');
  return { stopped: false, code: 'SESSION_OK', reason: 'Limites de session respectées.' };
}
