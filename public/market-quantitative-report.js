/* Descriptive market diagnostics for Scanner reports. No directional prediction or execution authority. */
const finite = x => Number.isFinite(Number(x));
const median = values => { const a=[...values].sort((x,y)=>x-y); if(!a.length)return null; const m=Math.floor(a.length/2); return a.length%2?a[m]:(a[m-1]+a[m])/2; };

export function normalizeOhlcRows(input) {
  if (!Array.isArray(input)) return [];
  return input.map(x=>({epoch:Number(x?.epoch),open:Number(x?.open),high:Number(x?.high),low:Number(x?.low),close:Number(x?.close)}))
    .filter(x=>finite(x.epoch)&&[x.open,x.high,x.low,x.close].every(finite)&&x.low>0&&x.high>=Math.max(x.open,x.close)&&x.low<=Math.min(x.open,x.close))
    .sort((a,b)=>a.epoch-b.epoch);
}
function trueRanges(rows) {
  return rows.slice(1).map((x,i)=>Math.max(x.high-x.low,Math.abs(x.high-rows[i].close),Math.abs(x.low-rows[i].close)));
}
function atrSeries(rows, period=14) {
  const tr=trueRanges(rows), out=[];
  for(let i=period-1;i<tr.length;i++) out.push(tr.slice(i-period+1,i+1).reduce((a,b)=>a+b,0)/period);
  return out;
}
function linearSlope(values) {
  const n=values.length, mx=(n-1)/2, my=values.reduce((a,b)=>a+b,0)/n;
  let num=0,den=0; for(let i=0;i<n;i++){num+=(i-mx)*(values[i]-my);den+=(i-mx)**2;} return den?num/den:0;
}
export function analyzeOhlcMarket(input,{atrPeriod=14,baselineWindow=100}={}) {
  const raw=Array.isArray(input)?input:[],rows=normalizeOhlcRows(raw),gaps=[];
  for(let i=1;i<rows.length;i++) gaps.push(rows[i].epoch-rows[i-1].epoch);
  const epochs=raw.map(x=>Number(x?.epoch)).filter(Number.isFinite),unique=new Set(epochs);
  const strictlyOrdered=epochs.every((epoch,i)=>i===0||epoch>epochs[i-1]);
  const duplicates=epochs.length-unique.size,coverageRatio=raw.length?rows.length/raw.length:0;
  const quality={received:raw.length,valid:rows.length,invalid:Math.max(0,raw.length-rows.length),duplicates,strictlyOrdered,coverageRatio,medianGapSeconds:median(gaps),status:rows.length<atrPeriod+30?'INSUFFICIENT':(!strictlyOrdered||duplicates||coverageRatio<0.98)?'DEGRADED':'GOOD'};
  if(rows.length<atrPeriod+5) return {status:'INSUFFICIENT_DATA',quality,atr:null,regime:{label:'INDETERMINATE',confidence:'LOW'},volatilityState:'UNKNOWN'};
  const atrs=atrSeries(rows,atrPeriod), currentAtr=atrs.at(-1), baseline=atrs.slice(-baselineWindow-1,-1), normalAtr=median(baseline);
  const ratio=normalAtr>0?currentAtr/normalAtr:null;
  const closes=rows.slice(-30).map(x=>x.close), slope=linearSlope(closes), mean=closes.reduce((a,b)=>a+b,0)/closes.length;
  const path=closes.slice(1).reduce((s,x,i)=>s+Math.abs(x-closes[i]),0), displacement=Math.abs(closes.at(-1)-closes[0]);
  const efficiency=path>0?displacement/path:0, normalizedSlope=mean?Math.abs(slope)*closes.length/mean:0;
  let regime='CONFUSED',confidence='LOW';
  if(efficiency>=0.42&&normalizedSlope>=0.00008){regime='TREND';confidence=efficiency>=0.62?'HIGH':'MEDIUM';}
  else if(efficiency<=0.22){regime='RANGE';confidence=efficiency<=0.12?'HIGH':'MEDIUM';}
  let volatilityState='NORMAL';
  if(ratio===null)volatilityState='BASELINE_INSUFFICIENT';
  else if(ratio>=1.8)volatilityState='ELEVATED';
  else if(ratio<=0.55)volatilityState='COMPRESSED';
  return {status:'OK',quality,atr:{period:atrPeriod,current:currentAtr,normalMedian:normalAtr,ratio},volatilityState,regime:{label:regime,confidence,efficiencyRatio:efficiency,normalizedSlope}};
}

export function analyzeSyntheticTickMarket(input,{window=100}={}) {
  const rows=Array.isArray(input)?input.map(x=>({epoch:Number(x?.epoch),quote:Number(x?.quote)})):[];
  const valid=rows.filter(x=>finite(x.epoch)&&finite(x.quote)&&x.quote>0);
  let ordered=true; for(let i=1;i<valid.length;i++) if(valid[i].epoch<=valid[i-1].epoch) ordered=false;
  const quality={received:rows.length,valid:valid.length,invalid:rows.length-valid.length,strictlyOrdered:ordered,coverageRatio:rows.length?valid.length/rows.length:0};
  if(valid.length<40||!ordered)return {status:'INSUFFICIENT_DATA',quality,regime:{label:'INDETERMINATE',confidence:'LOW'},volatilityState:'PREDEFINED_BY_MARKET'};
  const changes=valid.slice(1).map((x,i)=>Math.abs(x.quote-valid[i].quote));
  const recent=changes.slice(-Math.min(window,changes.length));
  const mean=recent.reduce((a,b)=>a+b,0)/recent.length;
  const sd=Math.sqrt(recent.reduce((a,b)=>a+(b-mean)**2,0)/recent.length);
  const values=valid.slice(-30).map(x=>x.quote), path=values.slice(1).reduce((s,x,i)=>s+Math.abs(x-values[i]),0), displacement=Math.abs(values.at(-1)-values[0]);
  const efficiency=path?displacement/path:0;
  const regime=efficiency>=0.42?'TREND':efficiency<=0.22?'RANGE':'CONFUSED';
  return {status:'OK',quality,regime:{label:regime,confidence:efficiency>=0.62||efficiency<=0.12?'HIGH':efficiency>=0.42||efficiency<=0.22?'MEDIUM':'LOW',efficiencyRatio:efficiency},tickVolatility:{meanAbsoluteChange:mean,standardDeviation:sd,observations:recent.length},volatilityState:'PREDEFINED_BY_MARKET'};
}

export function calculatePayoutEconomics({stake,payout,winProbability=null}={}) {
  const s=Number(stake),p=Number(payout),prob=winProbability===null?null:Number(winProbability);
  if(!Number.isFinite(s)||!Number.isFinite(p)||s<=0||p<=s|| (prob!==null&&(!Number.isFinite(prob)||prob<0||prob>1))) return {valid:false,reason:'PAYOUT_OR_STAKE_INVALID',breakEvenProbability:null,netProfitIfWin:null,netLossIfLose:null,expectedNet:null};
  const be=s/p, winNet=p-s;
  return {valid:true,stake:s,payout:p,breakEvenProbability:be,netProfitIfWin:winNet,netLossIfLose:s,expectedNet:prob===null?null:prob*p-s,winProbability:prob};
}
