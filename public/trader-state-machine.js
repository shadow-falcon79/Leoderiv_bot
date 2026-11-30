/* Explicit single-step Trader state machine from cahier des charges Part 19.7. */
export const TRADER_STATES = Object.freeze(['IDLE','ARMED','WATCHING','SIGNAL','QUOTING','RISK_CHECK','BUYING','OPEN','SETTLED','UNCERTAIN','BLOCKED','STOPPED']);
const TRANSITIONS = Object.freeze({
  IDLE: ['ARMED','BLOCKED'],
  ARMED: ['WATCHING','STOPPED','BLOCKED'],
  WATCHING: ['SIGNAL','STOPPED','BLOCKED'],
  SIGNAL: ['QUOTING','WATCHING','STOPPED','BLOCKED'],
  QUOTING: ['RISK_CHECK','WATCHING','STOPPED','BLOCKED'],
  RISK_CHECK: ['BUYING','WATCHING','STOPPED','BLOCKED'],
  BUYING: ['OPEN','UNCERTAIN','WATCHING','STOPPED','BLOCKED'],
  OPEN: ['SETTLED','STOPPED','BLOCKED'],
  SETTLED: ['STOPPED','BLOCKED'],
  UNCERTAIN: ['OPEN','WATCHING','BLOCKED','STOPPED'],
  BLOCKED: ['STOPPED'],
  STOPPED: ['ARMED']
});
export function transitionTraderState(current, next) {
  if (!TRADER_STATES.includes(current) || !TRADER_STATES.includes(next)) return { valid:false, state:'BLOCKED', reason:'État Trader inconnu.' };
  if (!TRANSITIONS[current].includes(next)) return { valid:false, state:'BLOCKED', reason:`Transition interdite : ${current} → ${next}.` };
  return { valid:true, state:next, reason:'Transition autorisée.' };
}
export function allowedTraderTransitions(current) { return [...(TRANSITIONS[current] || [])]; }
