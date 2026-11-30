/** Defensive normalization of Deriv buy acknowledgements and terminal contract updates. */
export function extractBuyConfirmation(response) {
  const buy = response?.buy || response?.data?.buy || response?.result?.buy;
  const rawId = buy?.contract_id;
  const contractId = rawId == null ? '' : String(rawId);
  if (!/^\d{1,24}$/.test(contractId) || Number(contractId) <= 0) throw new Error('BUY_CONFIRMATION_INVALID');
  return Object.freeze({ contractId, transactionId: buy?.transaction_id == null ? null : String(buy.transaction_id),
    buyPrice: Number.isFinite(Number(buy?.buy_price)) ? Number(buy.buy_price) : null,
    payout: Number.isFinite(Number(buy?.payout)) ? Number(buy.payout) : null });
}

export function normalizeSettlement(contract = {}) {
  const contractId = contract?.contract_id == null ? '' : String(contract.contract_id);
  if (!/^\d{1,24}$/.test(contractId) || Number(contractId) <= 0) return { valid: false, closed: false, reason: 'CONTRACT_ID_INVALID' };
  const status = String(contract.status || '').toLowerCase();
  const closed = [true, 1, '1'].includes(contract.is_sold) || [true, 1, '1'].includes(contract.is_expired)
    || ['won', 'lost', 'sold', 'expired'].includes(status);
  if (!closed) return { valid: true, closed: false, contractId, status: status || 'open' };
  const buyPrice = Number(contract.buy_price), sellPrice = Number(contract.sell_price);
  const rawProfit = contract.profit ?? (Number.isFinite(sellPrice) && Number.isFinite(buyPrice) ? sellPrice - buyPrice : null);
  const profit = rawProfit == null ? null : Number(rawProfit);
  const terminalStatus = ['won', 'lost', 'sold', 'expired'].includes(status) ? status : [true, 1, '1'].includes(contract.is_expired) ? 'expired' : [true, 1, '1'].includes(contract.is_sold) ? 'sold' : (status || 'closed');
  return { valid: true, closed: true, contractId, status: terminalStatus,
    buyPrice: Number.isFinite(buyPrice) ? buyPrice : null, sellPrice: Number.isFinite(sellPrice) ? sellPrice : null,
    profit: Number.isFinite(profit) ? profit : null, accountingCertain: Number.isFinite(profit),
    transactionId: contract.transaction_id == null ? null : String(contract.transaction_id) };
}
