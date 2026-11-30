/** Synthetic-only ticket validation. Structural validation never authorizes an order. */
import { parseSyntheticDuration, resolveSyntheticContract, syntheticContractDurationOptions, SYNTHETIC_CONTRACT_WHITELIST_VERSION, syntheticWhitelistAllows } from './synthetic-contracts.js';
export const SYNTHETIC_TICKET_WHITELIST_VERSION = SYNTHETIC_CONTRACT_WHITELIST_VERSION;
const MARKET_KINDS = new Set(['VOLATILITY', 'STEP']);
const BARRIER_TYPES = new Set(['HIGHER', 'LOWER', 'ONETOUCH', 'NOTOUCH']);

export function validateSyntheticSessionTicket(ticket = {}) {
  const reject = (code, reason) => ({ valid: false, code, reason, executionAuthorized: false });
  if (ticket.engine !== 'synthetic') return reject('ENGINE_MISMATCH', 'Le ticket doit appartenir au moteur Synthetic.');
  if (ticket.accountType !== 'DÉMO') return reject('DEMO_ACCOUNT_REQUIRED', 'Compte Démo confirmé obligatoire ; compte réel ou non identifié refusé.');
  if (!MARKET_KINDS.has(String(ticket.marketKind || '').toUpperCase())) return reject('MARKET_KIND_NOT_ALLOWED', 'Type de marché Synthetic absent ou non autorisé.');
  if (!/^[A-Za-z0-9_]{2,32}$/.test(String(ticket.symbol || ''))) return reject('SYMBOL_INVALID', 'Symbole Deriv découvert invalide.');
  const now = Number.isFinite(ticket.now) ? ticket.now : Date.now(), issuedAt = Number(ticket.scanIssuedAt), ttlMs = Number(ticket.ticketTtlMs);
  if (!ticket.scanId || !Number.isFinite(issuedAt) || issuedAt <= 0 || issuedAt > now + 5000 || !Number.isFinite(ttlMs) || ttlMs < 1000 || now - issuedAt > ttlMs) return reject('SCAN_EXPIRED', 'Scan absent, futur ou expiré ; relance le Scanner.');
  if (ticket.whitelistVersion !== SYNTHETIC_TICKET_WHITELIST_VERSION) return reject('WHITELIST_VERSION_MISMATCH', 'Version de liste blanche Synthetic différente ; nouveau scan obligatoire.');
  if (ticket.marketOpen !== true) return reject('MARKET_CLOSED', 'Marché fermé ou statut Deriv non confirmé.');
  if (!ticket.strategyId || typeof ticket.strategyId !== 'string') return reject('STRATEGY_REQUIRED', 'Identifiant de stratégie Synthetic obligatoire.');
  const type = String(ticket.contractType || '').trim().toUpperCase();
  const semanticType = String(ticket.semanticType || type).trim().toUpperCase();
  const direction = String(ticket.direction || '').trim().toUpperCase();
  const available = Array.isArray(ticket.contractsForAvailable) ? ticket.contractsForAvailable : [];
  const match = available.map(resolveSyntheticContract).find(item => item && item.apiType === type && item.semanticType === semanticType && (!ticket.contractFamily || item.family === ticket.contractFamily));
  if (!match) return reject('CONTRACT_NOT_IN_DERIV_CATALOG', 'Le type exact et sa famille ne sont pas confirmés par contracts_for pour ce symbole.');
  const touchFamily = semanticType === 'ONETOUCH' || semanticType === 'NOTOUCH';
  if (!(touchFamily ? ['RISE', 'FALL', 'BOTH'] : ['RISE', 'FALL']).includes(direction)) return reject('DIRECTION_INVALID', 'La direction Synthetic est invalide pour cette famille.');
  if ((semanticType === 'CALL' || semanticType === 'HIGHER') && direction !== 'RISE') return reject('DIRECTION_CONTRACT_MISMATCH', 'Rise/Higher exige une direction RISE.');
  if ((semanticType === 'PUT' || semanticType === 'LOWER') && direction !== 'FALL') return reject('DIRECTION_CONTRACT_MISMATCH', 'Fall/Lower exige une direction FALL.');
  if (!['CALL', 'PUT', 'HIGHER', 'LOWER', 'ONETOUCH', 'NOTOUCH'].includes(semanticType)) return reject('OPTION_NOT_ALLOWED', 'Famille Synthetic non autorisée.');
  const unit = String(ticket.durationUnit || '').toLowerCase(), duration = Number(ticket.duration);
  if (!Number.isInteger(duration) || duration < 1) return reject('DURATION_NOT_ALLOWED', 'Durée Synthetic invalide.');
  const barrierContract = BARRIER_TYPES.has(semanticType);
  if (barrierContract && unit !== 'm') return reject('BARRIER_DURATION_UNIT', 'Higher/Lower et Touch/No Touch sont réservés aux durées en minutes.');
  if (!barrierContract && !['t', 'm'].includes(unit)) return reject('DURATION_NOT_ALLOWED', 'Unité Rise/Fall invalide.');
  if (!syntheticWhitelistAllows(ticket.marketKind, semanticType, unit, duration)) return reject('STATIC_WHITELIST_REJECTED', 'Cette combinaison Synthetic marché × famille × durée n’est pas dans la liste blanche statique.')
  const min = parseSyntheticDuration(match.minDuration), max = parseSyntheticDuration(match.maxDuration);
  const requestedSeconds = unit === 't' ? null : duration * ({ s: 1, m: 60, h: 3600, d: 86400 })[unit];
  if (!min || !max) return reject('DURATION_BOUNDS_MISSING', 'Deriv n’a pas fourni les bornes de durée ; aucun choix n’est proposé.');
  if (unit === 't' && (min.unit !== 't' || max.unit !== 't')) return reject('DURATION_UNIT_MISMATCH', 'L’unité ticks ne correspond pas aux bornes contracts_for.');
  if (unit !== 't' && (min.unit === 't' || max.unit === 't')) return reject('DURATION_UNIT_MISMATCH', 'L’unité temps ne correspond pas aux bornes contracts_for.');
  const minValue = unit === 't' ? min.amount : min.seconds, maxValue = unit === 't' ? max.amount : max.seconds;
  const requestedValue = unit === 't' ? duration : requestedSeconds;
  if (requestedValue < minValue) return reject('DURATION_BELOW_DERIV_MIN', 'Durée inférieure au minimum contracts_for.');
  if (requestedValue > maxValue) return reject('DURATION_ABOVE_DERIV_MAX', 'Durée supérieure au maximum contracts_for.');
  const allowedDurations = syntheticContractDurationOptions(match.raw, barrierContract ? [1, 2, 3, 5, 10, 15, 30, 60] : (unit === 't' ? [1, 2, 3, 4, 5, 6, 7, 8, 9, 10] : [5]), unit);
  if (!allowedDurations.some(item => item.value === duration && item.unit === unit)) return reject('DURATION_NOT_ALLOWED', 'Durée absente de la liste autorisée Synthetic.');
  const barrierMultiple = Number(ticket.barrierMultiple);
  if (barrierContract && (!Number.isFinite(barrierMultiple) || barrierMultiple <= 0 || barrierMultiple > 10)) return reject('BARRIER_MULTIPLE_INVALID', 'Multiple de barrière absent ou hors limites.');
  if (barrierContract) {
    const checkBarrier = (rawBarrier, dir) => {
      const barrier = String(rawBarrier || '');
      if (!/^[+-]\d+(?:\.\d+)?$/.test(barrier) || Number(barrier) === 0) return false;
      const positive = Number(barrier) > 0;
      const expectedPositive = semanticType === 'HIGHER' || semanticType === 'ONETOUCH' && dir === 'RISE' || semanticType === 'NOTOUCH' && dir === 'FALL';
      return positive === expectedPositive;
    };
    if (direction === 'BOTH') {
      if (!touchFamily || !ticket.barrier || typeof ticket.barrier !== 'object' || !checkBarrier(ticket.barrier.RISE, 'RISE') || !checkBarrier(ticket.barrier.FALL, 'FALL')) return reject('BARRIER_SIGN_MISMATCH', 'Le ticket BOTH doit contenir les deux barrières relatives cohérentes avec RISE et FALL.');
    } else if (!checkBarrier(ticket.barrier, direction)) return reject('BARRIER_SIGN_MISMATCH', 'Le signe de la barrière ne correspond pas au contrat et à la direction.');
  }
  const stake = Number(ticket.stake), maxStake = Number(ticket.maxStake);
  if (!Number.isFinite(stake) || stake <= 0 || Math.abs(stake * 100 - Math.round(stake * 100)) > 1e-7 || !Number.isFinite(maxStake) || maxStake <= 0 || stake > maxStake) return reject('STAKE_INVALID', 'Mise invalide, supérieure au plafond ou avec plus de deux décimales.');
  if (!/^[A-Za-z0-9]{2,20}$/.test(String(ticket.currency || ''))) return reject('CURRENCY_INVALID', 'Devise du compte Démo invalide.');
  if (ticket.globalResearchBaseComplete !== true || ticket.globalResearchStatus !== 'RESEARCH_RESULT' || !/^[a-f0-9]{64}$/.test(String(ticket.globalResearchFingerprint || ''))) return reject('GLOBAL_RESEARCH_EVIDENCE_REQUIRED', 'Le ticket Synthetic doit être lié à un backtest Global exact, terminé et identifiable.');
  const globalSignals=Number(ticket.globalResearchSignals), globalNet=Number(ticket.globalResearchNetUnits), globalWinRate=Number(ticket.globalResearchWinRate), globalTier=String(ticket.globalResearchTier||'');
  const exploratory=globalTier==='EXPLORATORY_STRONG' && globalSignals>=20 && globalSignals<30 && Number.isFinite(Number(ticket.globalResearchWilsonLower95)) && Number(ticket.globalResearchWilsonLower95)>0.35 && globalNet/globalSignals>0.15;
  const standard=globalSignals>=30 && (!globalTier || ['SCREENING_30_49','SCREENING_50_99','LARGER_SAMPLE_SCREEN'].includes(globalTier));
  if ((!exploratory&&!standard) || !Number.isFinite(globalNet) || globalNet<=0 || !Number.isFinite(globalWinRate) || globalWinRate<=0.5) return reject('GLOBAL_RESEARCH_TEST_FAILED', 'Le TEST Global doit satisfaire le seuil standard (30) ou la voie exploratoire renforcée (20–29, borne Wilson > 35 %, net/signaux > 0,15), avec un net positif.');
  return { valid: true, code: 'SYNTHETIC_TICKET_VALID', reason: 'Ticket lié à une preuve Global exacte ; proposition fraîche, RiskEngine et autorisation Démo restent obligatoires.', executionAuthorized: false, validityLabel: unit === 't' ? 'TEST MÉCANIQUE' : 'NON VALIDÉ', contractFamily: match.family, semanticType, apiType: match.apiType };
}
