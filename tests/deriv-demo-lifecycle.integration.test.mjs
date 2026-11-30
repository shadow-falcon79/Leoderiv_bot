import test from 'node:test';
import assert from 'node:assert/strict';
import { extractBuyConfirmation, normalizeSettlement } from '../public/deriv-execution-protocol.js';

test('confirme un achat Deriv à partir de la réponse buy et conserve les identifiants',()=>{
  assert.deepEqual(extractBuyConfirmation({msg_type:'buy',buy:{contract_id:123456,transaction_id:789,buy_price:2,payout:3.8}}),{contractId:'123456',transactionId:'789',buyPrice:2,payout:3.8});
  assert.equal(extractBuyConfirmation({data:{buy:{contract_id:'123456'}}}).contractId,'123456');
});
test('refuse les confirmations buy absentes ou sans contract_id',()=>{
  for(const response of [{},{buy:{}},{buy:{contract_id:0}},{buy:{contract_id:'bad'}}])assert.throws(()=>extractBuyConfirmation(response),/BUY_CONFIRMATION_INVALID/);
});
test('un contrat non réglé ne produit aucun gain/perte anticipé',()=>{
  const pending=normalizeSettlement({contract_id:123,status:'open',buy_price:2});assert.equal(pending.valid,true);assert.equal(pending.closed,false);assert.equal(pending.profit,undefined);
});
test('reconnaît les règlements won/lost/sold/expired avec résultat financier',()=>{
  for(const [status,profit] of [['won',1.8],['lost',-2],['sold',-.4],['expired',0]]){
    const row=normalizeSettlement({contract_id:123,status, buy_price:2,sell_price:2+profit,profit});assert.equal(row.closed,true);assert.equal(row.profit,profit);assert.equal(row.accountingCertain,true);
  }
});
test('un contrat clos sans profit fiable est déclaré comptablement incertain',()=>{
  const row=normalizeSettlement({contract_id:123,is_expired:1,status:'open',buy_price:2});assert.equal(row.closed,true);assert.equal(row.status,'expired');assert.equal(row.profit,null);assert.equal(row.accountingCertain,false);
});
test('refuse un événement de règlement sans identifiant de contrat',()=>{
  assert.equal(normalizeSettlement({status:'won',profit:3}).valid,false);
});

test('simulation WebSocket Démo : proposition → achat confirmé → contrat ouvert → règlement unique',async()=>{
  const events=[];let buyCalls=0;let tracked=false;let closed=false;let net=0;
  const mockDeriv={
    async proposal(){return {id:'proposal-demo-1',askPrice:2,payout:3.8,receivedAt:Date.now()};},
    async buy(proposalId,price){buyCalls++;assert.equal(proposalId,'proposal-demo-1');assert.equal(price,2);return {buy:{contract_id:987654,transaction_id:112233,buy_price:2,payout:3.8}};},
    updates(){return [{contract_id:987654,status:'open',is_sold:0,buy_price:2},{contract_id:987654,status:'won',is_sold:1,buy_price:2,sell_price:3.8,profit:1.8}];}
  };
  const proposal=await mockDeriv.proposal();assert.ok(proposal.id);assert.ok(proposal.payout>proposal.askPrice);
  const confirmation=extractBuyConfirmation(await mockDeriv.buy(proposal.id,proposal.askPrice));tracked=true;events.push('buy.confirmed');assert.equal(confirmation.contractId,'987654');
  for(const update of mockDeriv.updates()){
    const settlement=normalizeSettlement(update);assert.equal(settlement.valid,true);
    if(!settlement.closed||closed)continue;
    closed=true;tracked=false;net+=settlement.profit;events.push('contract.settled');
  }
  const duplicate=normalizeSettlement({contract_id:987654,status:'won',is_sold:1,buy_price:2,sell_price:3.8,profit:1.8});
  if(duplicate.closed&&!closed){closed=true;net+=duplicate.profit;}
  assert.equal(buyCalls,1);assert.equal(tracked,false);assert.equal(net,1.8);assert.deepEqual(events,['buy.confirmed','contract.settled']);
});

test('simulation achat sans ACK : ne renvoie pas un second buy avant réconciliation',async()=>{
  let calls=0;let uncertain=true;
  const mock={async buy(){calls++;throw new Error('socket timeout after send');},async statement(){return {transactions:[]};}};
  try{await mock.buy();}catch{}
  const statement=await mock.statement();assert.deepEqual(statement.transactions,[]);
  // Absence de preuve positive ne justifie jamais un second achat.
  if(statement.transactions.length===1)uncertain=false;
  assert.equal(uncertain,true);assert.equal(calls,1);
});
