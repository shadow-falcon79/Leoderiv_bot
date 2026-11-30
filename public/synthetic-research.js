/* Chronological Synthetic tick research. No Deriv payout assumptions and no execution hooks. */
import { evaluateSyntheticTickStrategy, SYNTHETIC_STRATEGIES } from './synthetic-strategies.js';

function wilsonLower(wins, total, z = 1.96) {
  if (!Number.isInteger(wins) || !Number.isInteger(total) || total <= 0 || wins < 0 || wins > total) return null;
  const p = wins / total, z2 = z*z, d = 1 + z2/total;
  return Math.max(0, (p + z2/(2*total) - z*Math.sqrt((p*(1-p)+z2/(4*total))/total))/d);
}
function validateTicks(ticks) {
  if (!Array.isArray(ticks) || ticks.length < 100) return { error: 'Historique synthétique inférieur à 100 ticks.' };
  const rows = ticks.map(t => ({ epoch:Number(t?.epoch), quote:Number(t?.quote) }));
  if (rows.some(t => !Number.isFinite(t.epoch) || !Number.isFinite(t.quote) || t.quote <= 0)) return { error:'Tick invalide.' };
  for (let i=1;i<rows.length;i++) if (rows[i].epoch <= rows[i-1].epoch) return { error:'Ticks désordonnés ou horodatages dupliqués.' };
  return { rows };
}
function summarize(rows) {
  const wins=rows.filter(x=>x.win).length, losses=rows.length-wins;
  return { signals:rows.length,wins,losses,winRate:rows.length?wins/rows.length:null,wilsonLower95:wilsonLower(wins,rows.length),netDirectionalUnits:wins-losses };
}
export function runSyntheticTickResearch(ticks,{strategyId,marketKind,horizonTicks=5,trainFraction=.6,minimumTrainSignals=30,minimumTestSignals=30}={}) {
  const invalid=validateTicks(ticks);
  if(invalid.error)return {status:'INSUFFICIENT_DATA',reason:invalid.error,train:summarize([]),test:summarize([]),executionAuthorized:false};
  if(!SYNTHETIC_STRATEGIES.some(s=>s.id===strategyId && s.markets.includes(marketKind)))return {status:'INVALID_CONFIGURATION',reason:'Stratégie incompatible avec le marché synthétique.',train:summarize([]),test:summarize([]),executionAuthorized:false};
  if(!Number.isInteger(horizonTicks)||horizonTicks<1||horizonTicks>100||!Number.isFinite(trainFraction)||trainFraction<.5||trainFraction>.8)return {status:'INVALID_CONFIGURATION',reason:'Horizon ou séparation chronologique invalide.',train:summarize([]),test:summarize([]),executionAuthorized:false};
  const rows=invalid.rows, split=Math.floor(rows.length*trainFraction), decisions=[];
  // At decision i, the strategy sees only ticks [i-79, i]; outcome uses future tick i+horizon.
  for(let i=79;i+horizonTicks<rows.length;i++){
    const window=rows.slice(Math.max(0,i-79),i+1);
    const signal=evaluateSyntheticTickStrategy(strategyId,window,marketKind);
    if(signal.status!=='RESEARCH_CANDIDATE'||!['RISE','FALL'].includes(signal.direction))continue;
    const entry=rows[i].quote, exit=rows[i+horizonTicks].quote;
    decisions.push({index:i,epoch:rows[i].epoch,direction:signal.direction,win:signal.direction==='RISE'?exit>entry:exit<entry,entry,exit});
  }
  const train=decisions.filter(d=>d.index<split), test=decisions.filter(d=>d.index>=split);
  const trainStats=summarize(train),testStats=summarize(test);
  const enough=trainStats.signals>=minimumTrainSignals&&testStats.signals>=minimumTestSignals;
  return {
    status:enough?'RESEARCH_RESULT':'INSUFFICIENT_SAMPLE',
    reason:enough?'Recherche directionnelle chronologique terminée.':'Nombre de décisions insuffisant dans TRAIN ou TEST.',
    strategyId,marketKind,horizonTicks,trainFraction,splitEpoch:rows[split]?.epoch??null,
    train:trainStats,test:testStats,
    diagnostics:{ticks:rows.length,decisions:decisions.length,trainStart:rows[0].epoch,trainEnd:rows[Math.max(0,split-1)]?.epoch??null,testStart:rows[split]?.epoch??null,testEnd:rows.at(-1).epoch,strictChronology:true,usesFutureOutcomeOnlyAfterDecision:true},
    limitations:['Résultats directionnels uniquement, pas un règlement contractuel Deriv.','Aucun payout, prix de proposition, barrière, latence ou coût n’est simulé.','Aucune valeur en USD et aucune autorisation de trading.'],
    executionAuthorized:false
  };
}
