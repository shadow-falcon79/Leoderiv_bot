/* Aggregations preserve configuration and validity labels; mechanical tests never enter strategy stats. */
const finite=x=>x!==null&&x!==undefined&&x!==''&&Number.isFinite(Number(x));
export function aggregateJournal(entries=[]) {
  const trades=new Map(), sessions=new Map(), scans=[], settlements=new Map(), seenEventIds=new Set();
  for(const event of entries){
    if(event?.eventId && seenEventIds.has(String(event.eventId))) continue;
    if(event?.eventId) seenEventIds.add(String(event.eventId));
    const p=event?.payload||{};
    if(event.type==='scanner.completed'){scans.push(event);continue;}
    if(event.type==='trader.event'){
      const sid=p.sessionId||'SESSION_UNKNOWN'; const s=sessions.get(sid)||{sessionId:sid,events:0,signals:0,rejections:0,proposals:0,buys:0,settlements:0,transitions:0};
      s.events++; if(String(p.event||'').startsWith('signal.')){if(p.event==='signal.detected')s.signals++;if(p.event==='signal.rejected')s.rejections++;}
      if(String(p.event||'').startsWith('proposal.'))s.proposals++;
      if(String(p.event||'')==='buy.confirmed')s.buys++;
      if(String(p.event||'')==='contract.settled')s.settlements++;
      if(String(p.event||'')==='state.transition')s.transitions++;
      if(String(p.event||'')==='contract.settled' && p.contractId!=null){
        const id=String(p.contractId), at=Number(event.at||p.settledAt||p.closedAt||0), prior=settlements.get(id);
        if(p.accountingCertain===true && p.profit!=null && Number.isFinite(Number(p.profit)) && at>0 && (!prior||at>=prior.at)) settlements.set(id,{at,profit:Number(p.profit),accountingCertain:true,status:String(p.status||'SETTLED'),currency:p.currency||null});
        else if(!prior) settlements.set(id,{at,profit:null,accountingCertain:false,status:String(p.status||'UNKNOWN'),currency:p.currency||null});
      }
      sessions.set(sid,s);
    }
    if(event.type==='trade.opened'||event.type==='trade.closed'){
      const id=String(p.contractId||'');if(!id)continue;
      const row=trades.get(id)||{contractId:id};Object.assign(row,p);
      row.configurationKey=[row.engine||'UNKNOWN',row.symbol||'UNKNOWN',row.strategyId||'UNKNOWN',row.contractType||'UNKNOWN',row.durationMinutes??row.duration??'',row.durationUnit||'m',row.direction||'UNKNOWN',row.barrierMultiple??''].join('|');
      trades.set(id,row);
    }
  }
  for(const [id,settlement] of settlements){
    const trade=trades.get(id); if(!trade) continue;
    trade.settlementAt=settlement.at; trade.settled=true; trade.accountingCertain=settlement.accountingCertain;
    trade.settlementStatus=settlement.status; trade.settlementProfit=settlement.profit; trade.settlementCurrency=settlement.currency;
    if(settlement.accountingCertain) trade.profit=settlement.profit; else trade.profit=null;
  }
  const byConfiguration=new Map();
  for(const t of trades.values()){
    const label=t.validityLabel||'NON CLASSÉ';
    const groupKey=`${t.configurationKey||'CONFIG_UNKNOWN'}|${label}`;
    const g=byConfiguration.get(groupKey)||{configurationKey:t.configurationKey||'CONFIG_UNKNOWN',validityLabel:label,trades:0,closed:0,wins:0,losses:0,netProfit:0,latencySignalToProposalMs:[],latencyProposalToBuyMs:[],latencyProposalRequestMs:[],latencyBuyAckMs:[],settledTrades:0,accountingCertainTrades:0};
    g.trades++; if(t.closedAt||t.status==='CLOSED'||t.status==='WON'||t.status==='LOST'){g.closed++;}
    if(t.settled===true){g.settledTrades++;if(t.accountingCertain===true&&finite(t.settlementProfit)){g.accountingCertainTrades++;if(Number(t.settlementProfit)>0)g.wins++;else if(Number(t.settlementProfit)<0)g.losses++;g.netProfit+=Number(t.settlementProfit);}}
    if(finite(t.latencySignalToProposalMs))g.latencySignalToProposalMs.push(Number(t.latencySignalToProposalMs));
    if(finite(t.latencyProposalToBuyMs))g.latencyProposalToBuyMs.push(Number(t.latencyProposalToBuyMs));
    if(finite(t.latencyProposalRequestMs))g.latencyProposalRequestMs.push(Number(t.latencyProposalRequestMs));
    if(finite(t.latencyBuyAckMs))g.latencyBuyAckMs.push(Number(t.latencyBuyAckMs));
    byConfiguration.set(groupKey,g);
  }
  const summarizeLatency=a=>{if(!a.length)return null;const sorted=[...a].sort((x,y)=>x-y),q=p=>sorted[Math.max(0,Math.ceil(sorted.length*p)-1)];return{count:sorted.length,averageMs:sorted.reduce((x,y)=>x+y,0)/sorted.length,minMs:sorted[0],p50Ms:q(.50),p95Ms:q(.95),p99Ms:q(.99),maxMs:sorted.at(-1)};};
  const configurations=[...byConfiguration.values()].map(g=>({...g,winRate:g.wins+g.losses?g.wins/(g.wins+g.losses):null,latencySignalToProposal:summarizeLatency(g.latencySignalToProposalMs),latencyProposalToBuy:summarizeLatency(g.latencyProposalToBuyMs),latencyProposalRequest:summarizeLatency(g.latencyProposalRequestMs),latencyBuyAck:summarizeLatency(g.latencyBuyAckMs),performanceEligible:g.validityLabel!=='TEST MÉCANIQUE'}));
  const scanLatencyByEngine=new Map();
  for(const event of scans){const p=event.payload||{},duration=Number(p.completedAt)-Number(p.issuedAt);if(!Number.isFinite(duration)||duration<0)continue;const key=String(p.engine||'UNKNOWN'),values=scanLatencyByEngine.get(key)||[];values.push(duration);scanLatencyByEngine.set(key,values);}
  return {scans:scans.length,scanLatencyByEngine:[...scanLatencyByEngine].map(([engine,values])=>({engine,latency:summarizeLatency(values)})),sessions:[...sessions.values()],trades:[...trades.values()],configurations,mechanicalTests:configurations.filter(x=>x.validityLabel==='TEST MÉCANIQUE').length};
}
