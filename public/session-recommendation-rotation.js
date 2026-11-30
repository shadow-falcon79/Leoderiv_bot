/** Decide whether a fresh Scanner pass should be offered after a completed losing session.
 * This never arms the Trader and never authorizes an order.
 */
export function shouldRerankAfterSession({ sessionNet, endReason, engine, userStopped = false, accountingUncertain = false } = {}) {
  return Number.isFinite(Number(sessionNet))
    && Number(sessionNet) < 0
    && ['SESSION_TRADE_LIMIT', 'SESSION_DURATION_LIMIT'].includes(String(endReason || ''))
    && engine === 'forex'
    && userStopped !== true
    && accountingUncertain !== true;
}
