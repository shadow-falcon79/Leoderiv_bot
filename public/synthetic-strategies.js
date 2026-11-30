/* Synthetic-only tick research. No Forex indicators, no payout assumptions, no execution authority. */
const STRATEGIES = Object.freeze([
  { id:'SYN_TICK_MOMENTUM_V1', name:'Tick Momentum + Persistence', markets:['VOLATILITY'], unit:'ticks', generation:'V1' },
  { id:'SYN_STEP_RUN_STRUCTURE_V1', name:'Step Run Structure', markets:['STEP'], unit:'ticks', generation:'V1' },
  { id:'SYN_TICK_MEAN_REVERSION_V1', name:'Tick Deviation Reversion', markets:['VOLATILITY','STEP'], unit:'ticks', generation:'V1' },
  { id:'SYN_RETURN_AUTOCORRELATION_V2', name:'Return Autocorrelation + Burst Filter', markets:['VOLATILITY'], unit:'ticks', generation:'V2' },
  { id:'SYN_STEP_RUN_IMBALANCE_V2', name:'Step Run Imbalance + Reset Filter', markets:['STEP'], unit:'ticks', generation:'V2' },
  { id:'SYN_VOL_CLUSTER_REVERSION_V2', name:'Volatility-Scaled Deviation Reversion', markets:['VOLATILITY','STEP'], unit:'ticks', generation:'V2' }
]);
export const SYNTHETIC_STRATEGIES=STRATEGIES;
const fail=(strategyId,reason,features={})=>({status:'NO_SIGNAL',strategyId,reason,features});
function normalizeTicks(ticks,min=80){
  if(!Array.isArray(ticks)||ticks.length<min)return null;
  const rows=ticks.map(t=>({epoch:Number(t?.epoch),quote:Number(t?.quote)}));
  if(rows.some(x=>!Number.isFinite(x.epoch)||!Number.isFinite(x.quote)||x.quote<=0))return null;
  for(let i=1;i<rows.length;i++)if(rows[i].epoch<=rows[i-1].epoch)return null;
  return rows;
}
function mean(x){return x.length?x.reduce((a,b)=>a+b,0)/x.length:null;}
function stdev(x){const m=mean(x);return Math.sqrt(mean(x.map(v=>(v-m)**2))||0);}
function quantile(x,q){if(!x.length)return null;const s=[...x].sort((a,b)=>a-b),p=(s.length-1)*q,lo=Math.floor(p),hi=Math.ceil(p);return s[lo]+(s[hi]-s[lo])*(p-lo);}
function runStats(returns){let longest=0,current=0,last=0,up=0,down=0;for(const r of returns){const sign=Math.sign(r);if(sign>0)up++;if(sign<0)down++;if(sign&&sign===last)current++;else current=sign?1:0;longest=Math.max(longest,current);last=sign;}return {up,down,longestRun:longest,imbalance:returns.length?Math.abs(up-down)/returns.length:0};}
function features(rows){const q=rows.map(x=>x.quote),r=q.slice(1).map((v,i)=>v-q[i]),recent=r.slice(-40),prior=r.slice(-40,-20),mu=mean(recent),sd=stdev(recent),abs=recent.map(Math.abs),priorSd=stdev(prior),acNumerator=recent.slice(1).reduce((s,v,i)=>s+(v-mu)*(recent[i]-mu),0),acDenominator=recent.reduce((s,v)=>s+(v-mu)**2,0);const runs=runStats(recent);return {returns:r,recent,meanRecent:mu,sdRecent:sd,sdPrior:priorSd,lag1Autocorrelation:acDenominator>0?acNumerator/acDenominator:null,medianAbsReturn:quantile(abs,.5),p95AbsReturn:quantile(abs,.95),burstRatio:priorSd>0?sd/priorSd:null,...runs};}
export function evaluateSyntheticTickStrategy(strategyId,ticks,marketKind){
  const rows=normalizeTicks(ticks);if(!rows)return fail(strategyId,'Historique tick invalide ou inférieur à 80 observations.');
  if(!['VOLATILITY','STEP'].includes(marketKind))return fail(strategyId,'Type de marché synthétique inconnu.');
  const definition=STRATEGIES.find(x=>x.id===strategyId);if(!definition||!definition.markets.includes(marketKind))return fail(strategyId,'Stratégie incompatible avec ce type de synthétique.');
  const values=rows.map(x=>x.quote),f=features(rows),recent=f.recent;
  if(!(f.sdRecent>0))return fail(strategyId,'Dispersion des variations nulle.',f);
  if(strategyId==='SYN_TICK_MOMENTUM_V1'){
    const prior=mean(f.returns.slice(-40,-20)),direction=f.meanRecent>0?'RISE':'FALL',persistence=Math.max(f.up,f.down)/recent.length;
    if(Math.abs(f.meanRecent)>Math.abs(prior||0)*1.25&&persistence>=.7)return {status:'RESEARCH_CANDIDATE',strategyId,direction,features:{...f,persistence},reason:'Persistance et accélération locales détectées ; validation hors échantillon requise.'};
  }
  if(strategyId==='SYN_STEP_RUN_STRUCTURE_V1'){
    if(marketKind!=='STEP')return fail(strategyId,'Réservé au Step Index.',f);
    const direction=f.up>f.down?'RISE':'FALL',dominant=Math.max(f.up,f.down);
    if(dominant>=30&&f.longestRun>=5&&f.imbalance>=.5)return {status:'RESEARCH_CANDIDATE',strategyId,direction,features:f,reason:'Séquence de pas déséquilibrée détectée ; stabilité et règlement à valider.'};
  }
  if(strategyId==='SYN_TICK_MEAN_REVERSION_V1'){
    const center=mean(values.slice(-40)),dispersion=stdev(values.slice(-40)),z=(values.at(-1)-center)/dispersion;
    if(dispersion>0&&Math.abs(z)>=1.8)return {status:'RESEARCH_CANDIDATE',strategyId,direction:z>0?'FALL':'RISE',features:{...f,zScore:z,center,dispersion},reason:'Écart de prix local détecté ; hypothèse de retour à la moyenne non garantie.'};
  }
  if(strategyId==='SYN_RETURN_AUTOCORRELATION_V2'){
    const ac=f.lag1Autocorrelation,persistence=Math.max(f.up,f.down)/recent.length,burst=f.burstRatio;
    const direction=f.meanRecent>0?'RISE':'FALL';
    if(Number.isFinite(ac)&&ac>=.18&&persistence>=.62&&burst>=.65&&burst<=1.8)return {status:'RESEARCH_CANDIDATE',strategyId,direction,features:{...f,persistence},reason:'Autocorrélation positive des rendements et persistance détectées sans burst extrême.'};
  }
  if(strategyId==='SYN_STEP_RUN_IMBALANCE_V2'){
    if(marketKind!=='STEP')return fail(strategyId,'Réservé au Step Index.',f);
    const direction=f.up>f.down?'RISE':'FALL',dominant=Math.max(f.up,f.down),recentRuns=f.longestRun;
    const lastMove=Math.sign(f.recent.at(-1)),runEndAgainst=lastMove=== (direction==='RISE'?1:-1);
    if(dominant>=27&&recentRuns>=4&&f.imbalance>=.35&&runEndAgainst&&f.burstRatio>=.5&&f.burstRatio<=1.6)return {status:'RESEARCH_CANDIDATE',strategyId,direction,features:f,reason:'Déséquilibre directionnel et séquence de pas cohérents, avec filtre de dispersion.'};
  }
  if(strategyId==='SYN_VOL_CLUSTER_REVERSION_V2'){
    const center=mean(recent),z=(f.meanRecent)/(f.sdRecent/Math.sqrt(recent.length));
    const volatilityRatio=f.burstRatio,extreme=Math.abs(z)>=1.65&&Math.abs(z)<=3.5;
    if(extreme&&volatilityRatio>=.7&&volatilityRatio<=1.5)return {status:'RESEARCH_CANDIDATE',strategyId,direction:z>0?'FALL':'RISE',features:{...f,meanReturnZ:z,volatilityRatio},reason:'Déséquilibre moyen des rendements standardisé et volatilité non explosive.'};
  }
  return fail(strategyId,'Conditions quantitatives propres à cette stratégie non réunies.',f);
}
