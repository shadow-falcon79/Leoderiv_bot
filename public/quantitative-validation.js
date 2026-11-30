/* leoGoldX quantitative validation primitives. Research/guardrails only; never grants execution permission. */
const finite = Number.isFinite;
const mean = xs => xs.length ? xs.reduce((a,b)=>a+b,0)/xs.length : null;
const variance = xs => { const m=mean(xs); return m==null?null:mean(xs.map(x=>(x-m)**2)); };
const stdev = xs => { const v=variance(xs); return v==null?null:Math.sqrt(v); };

function validCandles(rows) {
  if (!Array.isArray(rows) || rows.length < 30) return false;
  let prior=-Infinity;
  for (const row of rows) {
    const epoch=Number(row?.epoch), o=Number(row?.open), h=Number(row?.high), l=Number(row?.low), c=Number(row?.close);
    if (![epoch,o,h,l,c].every(finite) || epoch<=prior || h<Math.max(o,c) || l>Math.min(o,c) || l>h) return false;
    prior=epoch;
  }
  return true;
}

/** Detects a possible distribution/regime break by comparing non-overlapping return and range windows. */
export function detectRegimeChange(candles,{window=30,meanZThreshold=2.25,volatilityRatioThreshold=1.8}={}) {
  if (!validCandles(candles) || candles.length < window*2+1) return {status:'INSUFFICIENT_DATA',changed:false,reason:'Deux fenêtres complètes sont nécessaires.'};
  const rows=candles.slice(-(window*2+1));
  const returns=rows.slice(1).map((r,i)=>(Number(r.close)-Number(rows[i].close))/Number(rows[i].close));
  const ranges=rows.slice(1).map((r,i)=>(Number(r.high)-Number(r.low))/Number(rows[i].close));
  const priorR=returns.slice(0,window), recentR=returns.slice(window), priorV=ranges.slice(0,window), recentV=ranges.slice(window);
  const priorMean=mean(priorR), recentMean=mean(recentR), priorSd=stdev(priorR), recentSd=stdev(recentR);
  const meanZ=priorSd>0?(recentMean-priorMean)/(priorSd/Math.sqrt(window)):0;
  const volatilityRatio=mean(priorV)>0?mean(recentV)/mean(priorV):null;
  const directionFlip=Math.sign(priorMean)!==0&&Math.sign(recentMean)!==0&&Math.sign(priorMean)!==Math.sign(recentMean);
  const changed=Math.abs(meanZ)>=meanZThreshold || (finite(volatilityRatio)&&volatilityRatio>=volatilityRatioThreshold) || (directionFlip&&Math.abs(meanZ)>=1.5);
  return {status:'OK',changed,reason:changed?'Rupture statistique possible : réduire la confiance et recalibrer.':'Pas de rupture détectée par ces seuils.',features:{priorMean,recentMean,priorVolatility:priorSd,recentVolatility:recentSd,meanZ,volatilityRatio,directionFlip,window}};
}

/** Outcomes must be settled, deduplicated contracts; profit is net of stake and payout costs. */
export function calculateTradePerformance(outcomes=[]) {
  const seen=new Set(), rows=[];
  for (const row of outcomes) {
    if (row?.settled!==true || row?.accountingCertain===false || row?.contractId==null) continue;
    const id=String(row.contractId); if(seen.has(id)) continue; seen.add(id);
    const stake=Number(row.stake), profit=Number(row.profit);
    if(!finite(stake)||stake<=0||!finite(profit)) continue;
    rows.push({contractId:id,stake,profit,units:profit/stake});
  }
  let equity=0,peak=0,maxDrawdown=0;
  for(const row of rows){equity+=row.units;peak=Math.max(peak,equity);maxDrawdown=Math.max(maxDrawdown,peak-equity);}
  const wins=rows.filter(x=>x.units>0), losses=rows.filter(x=>x.units<0), units=rows.map(x=>x.units);
  const grossWin=wins.reduce((s,x)=>s+x.units,0),grossLoss=Math.abs(losses.reduce((s,x)=>s+x.units,0));
  const avg=mean(units),sd=stdev(units);
  const winRate=rows.length?wins.length/rows.length:null;
  // Wilson 95% lower confidence bound for the observed win proportion.
  let wilsonLower=null;
  if(rows.length){const z=1.96,n=rows.length,p=winRate,den=1+z*z/n;wilsonLower=(p+z*z/(2*n)-z*Math.sqrt((p*(1-p)+z*z/(4*n))/n))/den;}
  return {sample:rows.length,wins:wins.length,losses:losses.length,winRate,netUnits:units.reduce((s,x)=>s+x,0),expectancyPerStake:avg,profitFactor:grossLoss>0?grossWin/grossLoss:(grossWin>0?Infinity:null),averageWin:wins.length?grossWin/wins.length:null,averageLoss:losses.length?grossLoss/losses.length:null,maxDrawdownUnits:maxDrawdown,sharpeLike:sd>0&&avg!=null?avg/sd:null,wilsonLower95:wilsonLower,contractIds:[...seen]};
}

/** Strict walk-forward gate: folds must be genuinely out-of-sample and non-overlapping by caller contract. */
export function assessWalkForwardRobustness(folds=[],{minimumFolds=3,minimumTradesPerFold=20,minimumPositiveFoldRatio=.67,minimumTotalExpectancy=0}={}) {
  const valid=folds.filter(f=>f?.outOfSample===true&&Number.isInteger(f?.signals)&&f.signals>=minimumTradesPerFold&&finite(Number(f?.netUnits))&&finite(Number(f?.expectancyPerStake)));
  const positive=valid.filter(f=>Number(f.netUnits)>0),totalSignals=valid.reduce((s,f)=>s+f.signals,0),totalNet=valid.reduce((s,f)=>s+Number(f.netUnits),0);
  const ratio=valid.length?positive.length/valid.length:0;
  const expectancy=totalSignals?totalNet/totalSignals:null;
  const passed=valid.length>=minimumFolds&&ratio>=minimumPositiveFoldRatio&&expectancy>minimumTotalExpectancy;
  return {passed,validatedFolds:valid.length,positiveFolds:positive.length,positiveFoldRatio:ratio,totalSignals,totalNet,expectancyPerStake:expectancy,reason:passed?'Robustesse walk-forward minimale satisfaite.':'Validation refusée : folds, taille d’échantillon ou rentabilité hors échantillon insuffisants.'};
}

/** Strategy-specific hard invalidation checks applied immediately before proposal/buy. */
export function evaluateStrategyInvalidation({engine='forex',strategyId,signal,regime='UNKNOWN',regimeChanged=false,signalAgeMs=0,maxSignalAgeMs=30000,features={}}={}) {
  const reject=(code,reason)=>({valid:false,code,reason});
  if(!strategyId||!signal||!['CANDIDATE_SIGNAL','RESEARCH_CANDIDATE'].includes(signal.status))return reject('SIGNAL_INVALID','Signal absent ou non admissible.');
  if(!finite(signalAgeMs)||signalAgeMs<0||signalAgeMs>maxSignalAgeMs)return reject('SIGNAL_STALE','Signal trop ancien.');
  if(regimeChanged)return reject('REGIME_SHIFT','Changement de régime détecté depuis la validation.');
  if(engine==='forex'){
    if(regime==='CONFUSED'||regime==='UNKNOWN')return reject('REGIME_UNCERTAIN','Régime de marché non classifiable : aucune entrée autorisée.');
    if(strategyId==='FX_MTF_EMA_PULLBACK_RSI_ATR_V1'&&regime==='RANGE')return reject('REGIME_MISMATCH','Pullback de tendance invalidé par un régime de range.');
    if(strategyId==='FX_MEAN_REVERSION_BB_RSI_V1'&&regime==='TREND')return reject('REGIME_MISMATCH','Retour à la moyenne invalidé par une tendance persistante.');
    const ratio=Number(features.atrRatio);
    if(strategyId==='FX_M5_BREAKOUT_ATR_V1'&&finite(ratio)&&(ratio>3||ratio<.35))return reject('VOLATILITY_EXTREME','Volatilité hors plage de recherche du breakout.');
  } else if(engine==='synthetic') {
    const burst=Number(features.burstRatio);
    if(finite(burst)&&(burst>2.5||burst<.25))return reject('SYNTHETIC_BURST','Dispersion Synthetic hors plage calibrée.');
  } else return reject('ENGINE_UNKNOWN','Moteur inconnu.');
  return {valid:true,code:'VALIDATION_CONTEXT_OK',reason:'Aucune invalidation dure détectée ; les contrôles de proposition et de risque restent obligatoires.'};
}

export function evaluateProspectiveEvidence(trades=[],{minimumSettled=30,minimumExpectancy=0}={}) {
  const metrics=calculateTradePerformance(trades);
  const eligible=metrics.sample>=minimumSettled&&metrics.expectancyPerStake>minimumExpectancy;
  return {eligible,metrics,reason:eligible?'Évidence prospective minimale satisfaite.':'Échantillon prospectif réglé ou espérance insuffisants.'};
}
