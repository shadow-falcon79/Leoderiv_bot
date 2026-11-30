/* Reconcile a timed-out buy using the authenticated Deriv account statement. */
function normalize(value) { return String(value ?? '').toUpperCase().replace(/[^A-Z0-9]/g, ''); }

export function matchUncertainBuyTransaction(transactions, criteria = {}) {
  if (!Array.isArray(transactions)) return { status: 'INVALID_STATEMENT' };
  const stake = Number(criteria.stake);
  const sentAt = Number(criteria.buySentAtSec);
  const now = Number(criteria.nowSec);
  if (!Number.isFinite(stake) || stake <= 0 || !Number.isFinite(sentAt) || !Number.isFinite(now)) return { status: 'INVALID_CRITERIA' };
  const symbolTokens = [normalize(criteria.symbol), normalize(criteria.displayName)].filter(Boolean);
  const semanticDirection = String(criteria.direction).toUpperCase();
  const directionTokens = semanticDirection.startsWith('RISE') ? ['CALL', 'CALLE', 'RISE', 'HIGHER'] : ['PUT', 'PUTE', 'FALL', 'LOWER'];
  if (criteria.contractType) directionTokens.unshift(normalize(criteria.contractType));
  const tolerance = Math.max(0.01, stake * 0.01);
  const baseCandidates = transactions.filter(tx => {
    if (String(tx?.action_type || '').toLowerCase() !== 'buy') return false;
    const amount = Math.abs(Number(tx.amount));
    const transactionTime = Number(tx.transaction_time);
    if (!Number.isFinite(amount) || Math.abs(amount - stake) > tolerance) return false;
    if (!Number.isFinite(transactionTime) || transactionTime < sentAt - 10 || transactionTime > now + 10) return false;
    if (criteria.appId && tx.app_id && String(tx.app_id) !== String(criteria.appId)) return false;
    return true;
  });
  if (!baseCandidates.length) return { status: 'NOT_FOUND' };
  if (baseCandidates.length !== 1) return { status: 'AMBIGUOUS', count: baseCandidates.length };
  const transaction = baseCandidates[0];
  const contractId = transaction.contract_id;
  if (contractId == null || String(contractId) === '') return { status: 'AMBIGUOUS', reason: 'Transaction correspondante sans contract_id.' };
  const descriptor = `${transaction.shortcode || ''} ${transaction.longcode || ''}`;
  if (descriptor.trim()) {
    const normalizedDescriptor = normalize(descriptor);
    const symbolMatches = !symbolTokens.length || symbolTokens.some(token => normalizedDescriptor.includes(token));
    const directionMatches = directionTokens.some(token => normalizedDescriptor.includes(token));
    if (!symbolMatches || !directionMatches) return { status: 'AMBIGUOUS', reason: 'Transaction proche mais description non concordante.' };
  }
  return { status: 'FOUND', transaction };
}
