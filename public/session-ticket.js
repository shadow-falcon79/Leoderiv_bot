/** Strict one-session ticket validation. This module never authorizes or sends an order. */
export const SESSION_WHITELIST_VERSION = '1.1.0';
const FOREX_ACTIVE = new Set(['PUT', 'CALL']);
const FOREX_MINUTE_DURATIONS = new Set([1, 3, 5, 15]);
function durationBoundInMinutes(value) {
  if (value == null || String(value).trim() === '') return null;
  if (Number.isFinite(Number(value)) && String(value).trim() !== '') return Number(value);
  const match = /^(\d+)([smhd])$/i.exec(String(value || '').trim());
  if (!match) return null;
  const amount = Number(match[1]), unit = match[2].toLowerCase();
  return unit === 's' ? amount / 60 : unit === 'm' ? amount : unit === 'h' ? amount * 60 : amount * 1440;
}

export function validateSessionTicket(ticket = {}) {
  const reject = (code, reason) => ({ valid: false, code, reason });
  if (ticket.engine !== 'forex') return reject('ENGINE_NOT_ENABLED', 'Le moteur demandé n’est pas autorisé pour cette version d’exécution.');
  if (ticket.accountType !== 'DÉMO') return reject('DEMO_ACCOUNT_REQUIRED', 'Compte Démo confirmé obligatoire ; compte réel ou non identifié refusé.');
  const ttlMs = Number.isFinite(Number(ticket.ticketTtlMs)) && Number(ticket.ticketTtlMs) > 0 ? Number(ticket.ticketTtlMs) : 30 * 60 * 1000;
  const issuedAt = Number(ticket.scanIssuedAt), now = Date.now();
  if (!ticket.scanId || !Number.isFinite(issuedAt) || issuedAt <= 0 || issuedAt > now + 5000 || now - issuedAt > ttlMs) return reject('SCAN_EXPIRED', 'Scan absent, futur ou expiré ; relance le Scanner.')
  if (ticket.whitelistVersion !== SESSION_WHITELIST_VERSION) return reject('WHITELIST_VERSION_MISMATCH', 'Version de liste blanche différente ; nouveau scan obligatoire.');
  if (!ticket.marketOpen) return reject('MARKET_CLOSED', 'Marché fermé ou statut non confirmé.');
  if (!ticket.symbol || !ticket.strategyId) return reject('INCOMPLETE_TICKET', 'Symbole ou stratégie manquant.');
  const contractType = String(ticket.contractType || '').trim().toUpperCase();
  const direction = String(ticket.direction || '').trim().toUpperCase();
  if (!FOREX_ACTIVE.has(contractType)) return reject('OPTION_NOT_ALLOWED', 'Seuls les contrats Rise/Fall strict PUT/CALL sont activés ; autres familles verrouillées.');
  if ((contractType === 'CALL' && direction !== 'RISE') || (contractType === 'PUT' && direction !== 'FALL')) return reject('DIRECTION_CONTRACT_MISMATCH', 'La direction du signal ne correspond pas au code contract_type Deriv.');
  if (ticket.durationUnit !== 'm' || !Number.isInteger(ticket.duration) || !FOREX_MINUTE_DURATIONS.has(ticket.duration)) return reject('DURATION_NOT_ALLOWED', 'Durée Forex invalide : seules 1, 3, 5 ou 15 minutes sont autorisées.');
  const minDuration = durationBoundInMinutes(ticket.minDuration);
  const maxDuration = durationBoundInMinutes(ticket.maxDuration);
  if (minDuration != null && ticket.duration < minDuration) return reject('DURATION_BELOW_DERIV_MIN', 'Durée inférieure au minimum retourné par contracts_for.');
  if (maxDuration != null && ticket.duration > maxDuration) return reject('DURATION_ABOVE_DERIV_MAX', 'Durée supérieure au maximum retourné par contracts_for.')
  if (!Array.isArray(ticket.contractsForTypes) || !ticket.contractsForTypes.map(value => String(value).trim().toUpperCase()).includes(contractType)) return reject('CONTRACT_NOT_IN_DERIV_CATALOG', 'Le contrat choisi n’est pas confirmé par contracts_for.')
  if (!Number.isFinite(Number(ticket.stake)) || Number(ticket.stake) <= 0 || Math.abs(Number(ticket.stake) * 100 - Math.round(Number(ticket.stake) * 100)) > 1e-7 || !Number.isFinite(Number(ticket.maxStake)) || Number(ticket.stake) > Number(ticket.maxStake)) return reject('STAKE_INVALID', 'Mise absente, invalide, avec plus de deux décimales ou supérieure au plafond de risque.');
  if (!/^[A-Za-z0-9]{2,20}$/.test(String(ticket.currency || ''))) return reject('CURRENCY_INVALID', 'Devise du compte Démo invalide.');
  if (ticket.globalResearchBaseComplete !== true || ticket.globalResearchStatus !== 'RESEARCH_RESULT' || !/^[a-f0-9]{64}$/.test(String(ticket.globalResearchFingerprint || ''))) return reject('GLOBAL_RESEARCH_EVIDENCE_REQUIRED', 'Le ticket doit être lié à un backtest Global exact, terminé et identifiable.');
  const globalSignals=Number(ticket.globalResearchSignals), globalNet=Number(ticket.globalResearchNetUnits), globalWinRate=Number(ticket.globalResearchWinRate), globalTier=String(ticket.globalResearchTier||'');
  const exploratory=globalTier==='EXPLORATORY_STRONG' && globalSignals>=20 && globalSignals<30 && Number.isFinite(Number(ticket.globalResearchWilsonLower95)) && Number(ticket.globalResearchWilsonLower95)>0.35 && globalNet/globalSignals>0.15;
  const standard=globalSignals>=30 && (!globalTier || ['SCREENING_30_49','SCREENING_50_99','LARGER_SAMPLE_SCREEN'].includes(globalTier));
  if ((!exploratory&&!standard) || !Number.isFinite(globalNet) || globalNet<=0 || !Number.isFinite(globalWinRate) || globalWinRate<=0.5) return reject('GLOBAL_RESEARCH_TEST_FAILED', 'Le TEST Global doit satisfaire le seuil standard (30) ou la voie exploratoire renforcée (20–29, borne Wilson > 35 %, net/signaux > 0,15), avec un net positif.');
  return { valid: true, code: 'TICKET_VALID', reason: 'Ticket lié à une preuve Global exacte ; proposition Deriv et RiskEngine restent obligatoires.' };
}
