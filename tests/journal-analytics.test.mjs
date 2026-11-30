import test from 'node:test';import assert from 'node:assert/strict';import {aggregateJournal} from '../public/journal-analytics.js';
test('agrège les événements par session et configuration sans mélanger TEST MÉCANIQUE',()=>{const entries=[{type:'trader.event',payload:{sessionId:'s1',event:'signal.detected'}},{type:'trader.event',payload:{sessionId:'s1',event:'signal.rejected'}},{type:'trade.opened',payload:{contractId:'1',symbol:'R_50',contractType:'CALL',duration:5,durationUnit:'t',validityLabel:'TEST MÉCANIQUE',latencySignalToProposalMs:100}},{type:'trade.closed',payload:{contractId:'1',profit:1,status:'WON'}}];const r=aggregateJournal(entries);assert.equal(r.sessions[0].signals,1);assert.equal(r.sessions[0].rejections,1);assert.equal(r.configurations.length,1);assert.equal(r.configurations[0].performanceEligible,false);assert.equal(r.mechanicalTests,1);});


test('calcule les percentiles p50/p95/p99 et les durées de scan par moteur',()=>{
  const entries=[
    {type:'scanner.completed',payload:{engine:'forex',issuedAt:100,completedAt:300}},
    {type:'trade.opened',payload:{contractId:'2',symbol:'EURUSD',contractType:'CALL',durationMinutes:5,validityLabel:'NON VALIDÉ',latencyProposalRequestMs:100,latencyBuyAckMs:50}},
    {type:'trade.opened',payload:{contractId:'3',symbol:'EURUSD',contractType:'CALL',durationMinutes:5,validityLabel:'NON VALIDÉ',latencyProposalRequestMs:300,latencyBuyAckMs:150}},
    {type:'trade.opened',payload:{contractId:'4',symbol:'EURUSD',contractType:'CALL',durationMinutes:5,validityLabel:'NON VALIDÉ',latencyProposalRequestMs:500,latencyBuyAckMs:250}}
  ];
  const result=aggregateJournal(entries),group=result.configurations[0];
  assert.equal(group.latencyProposalRequest.p50Ms,300);
  assert.equal(group.latencyProposalRequest.p95Ms,500);
  assert.equal(group.latencyBuyAck.p99Ms,250);
  assert.equal(result.scanLatencyByEngine[0].latency.p50Ms,200);
});

test('les latences nulles ne sont pas interprétées comme zéro milliseconde',()=>{const r=aggregateJournal([{type:'trade.opened',payload:{contractId:'n',latencyBuyAckMs:null,latencyProposalRequestMs:undefined}}]);assert.equal(r.configurations[0].latencyBuyAck,null);assert.equal(r.configurations[0].latencyProposalRequest,null);});

test('les statistiques financières du journal utilisent uniquement le règlement certain et unique',()=>{
  const entries=[
    {eventId:'open-401-event',type:'trade.opened',at:100,payload:{contractId:'401',symbol:'R_50',contractType:'CALL',duration:5,durationUnit:'t',stake:2,validityLabel:'VALIDÉ'}},
    {eventId:'close-401-event',type:'trade.closed',at:200,payload:{contractId:'401',status:'WON',profit:1.8,closedAt:200}},
    {eventId:'settle-401-event',type:'trader.event',at:200,payload:{event:'contract.settled',contractId:'401',status:'WON',profit:1.8,accountingCertain:true}},
    {eventId:'settle-401-duplicate',type:'trader.event',at:200,payload:{event:'contract.settled',contractId:'401',status:'WON',profit:1.8,accountingCertain:true}},
    {eventId:'open-402-event',type:'trade.opened',at:300,payload:{contractId:'402',symbol:'R_50',contractType:'CALL',duration:5,durationUnit:'t',stake:2,validityLabel:'VALIDÉ'}},
    {eventId:'settle-402-uncertain',type:'trader.event',at:400,payload:{event:'contract.settled',contractId:'402',status:'LOST',profit:-2,accountingCertain:false}}
  ];
  const result=aggregateJournal(entries),group=result.configurations[0];
  assert.equal(group.trades,2);assert.equal(group.closed,1);assert.equal(group.settledTrades,2);assert.equal(group.accountingCertainTrades,1);
  assert.equal(group.wins,1);assert.equal(group.losses,0);assert.equal(group.netProfit,1.8);
});
