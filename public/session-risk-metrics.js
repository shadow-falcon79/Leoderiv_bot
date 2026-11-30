/** Session-local peak-to-trough drawdown, independent from the daily loss ledger. */
export function calculateSessionRiskMetrics(sessionNet, previousPeakNet = 0) {
  const net = Number(sessionNet), priorPeak = Number(previousPeakNet);
  if (!Number.isFinite(net) || !Number.isFinite(priorPeak)) return { valid: false, peakNet: null, drawdown: null };
  const peakNet = Math.max(0, priorPeak, net);
  return { valid: true, peakNet, drawdown: Math.max(0, peakNet - net) };
}
