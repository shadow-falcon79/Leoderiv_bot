/** Builds a user-facing Forex ticket only from the scan, static whitelist and live Deriv catalogue. */
export const USER_TICKET_WHITELIST = Object.freeze({ contracts: ['CALL','PUT'], durationUnit: 'm', durations: [1,5,15] });
export function buildUserTicketOptions(market) {
  if (!market || market.exchange_is_open !== true || !Array.isArray(market.strategyCandidates) || !Array.isArray(market.availableDirectionalContracts)) return [];
  const derivTypes=new Set(market.availableDirectionalContracts.map(x=>String(x?.contract_type||'').toUpperCase()));
  return market.strategyCandidates.flatMap((candidate,index)=>{
    const type=String(candidate?.contractType||'').toUpperCase(), duration=Number(candidate?.durationMinutes);
    if (!USER_TICKET_WHITELIST.contracts.includes(type)||!derivTypes.has(type)||!USER_TICKET_WHITELIST.durations.includes(duration)) return [];
    return [{index,contractType:type,durationMinutes:duration,name:String(candidate.name||candidate.id||'Stratégie'),direction:String(candidate.direction||'')}];
  });
}
export function resolveUserTicketCandidate(market,index) {
  const i=Number(index); if(!Number.isInteger(i)||i<0||!Array.isArray(market?.strategyCandidates)) return null;
  return buildUserTicketOptions(market).find(x=>x.index===i)||null;
}
