/* Forex-only regime diagnostics. Descriptive features; never an execution authorization. */
const finite = values => values.every(Number.isFinite);

function trueRanges(candles) {
  const out=[];
  for(let i=1;i<candles.length;i++){
    const c=candles[i], pc=Number(candles[i-1].close);
    out.push(Math.max(Number(c.high)-Number(c.low),Math.abs(Number(c.high)-pc),Math.abs(Number(c.low)-pc)));
  }
  return out;
}
function mean(xs){return xs.length?xs.reduce((a,b)=>a+b,0)/xs.length:null;}
function median(xs){if(!xs.length)return null;const s=[...xs].sort((a,b)=>a-b);const m=Math.floor(s.length/2);return s.length%2?s[m]:(s[m-1]+s[m])/2;}
function efficiency(closes,period){
  if(closes.length<=period)return null;
  const sample=closes.slice(-period-1), path=sample.slice(1).reduce((s,x,i)=>s+Math.abs(x-sample[i]),0);
  return path>0?Math.abs(sample.at(-1)-sample[0])/path:0;
}
function adx(candles,period=14){
  if(candles.length<period*2+2)return null;
  const trs=[],pdm=[],mdm=[];
  for(let i=1;i<candles.length;i++){
    const c=candles[i],p=candles[i-1],up=Number(c.high)-Number(p.high),down=Number(p.low)-Number(c.low);
    trs.push(Math.max(Number(c.high)-Number(c.low),Math.abs(Number(c.high)-Number(p.close)),Math.abs(Number(c.low)-Number(p.close))));
    pdm.push(up>down&&up>0?up:0); mdm.push(down>up&&down>0?down:0);
  }
  let tr=trs.slice(0,period).reduce((a,b)=>a+b,0), plus=pdm.slice(0,period).reduce((a,b)=>a+b,0), minus=mdm.slice(0,period).reduce((a,b)=>a+b,0);const dx=[];
  for(let i=period;i<trs.length;i++){
    if(i>period){tr=tr-tr/period+trs[i];plus=plus-plus/period+pdm[i];minus=minus-minus/period+mdm[i];}
    const p=tr?100*plus/tr:0,m=tr?100*minus/tr:0;dx.push(p+m?100*Math.abs(p-m)/(p+m):0);
  }
  if(dx.length<period)return null;
  let value=mean(dx.slice(0,period));for(let i=period;i<dx.length;i++)value=(value*(period-1)+dx[i])/period;
  return value;
}

export function analyzeForexRegime(candles,{atrPeriod=14,baselineWindow=100,efficiencyPeriod=20}={}){
  if(!Array.isArray(candles)||candles.length<Math.max(baselineWindow+1,atrPeriod*2+2,efficiencyPeriod+1))return {status:'INSUFFICIENT_DATA',regime:'CONFUSED',reason:'Historique OHLC insuffisant pour les diagnostics de régime.'};
  let prev=-Infinity;
  for(const c of candles){const epoch=Number(c?.epoch),o=Number(c?.open),h=Number(c?.high),l=Number(c?.low),cl=Number(c?.close);if(!finite([epoch,o,h,l,cl])||epoch<=prev||h<Math.max(o,cl)||l>Math.min(o,cl)||h<l)return {status:'INVALID_DATA',regime:'CONFUSED',reason:'OHLC invalide ou chronologie non strictement croissante.'};prev=epoch;}
  const ranges=trueRanges(candles),current=mean(ranges.slice(-atrPeriod)),baseline=median(ranges.slice(-baselineWindow)),atrRatio=baseline>0?current/baseline:null;
  const closes=candles.map(c=>Number(c.close)),er=efficiency(closes,efficiencyPeriod),adxValue=adx(candles,atrPeriod);
  const recent=candles.slice(-efficiencyPeriod),net=closes.at(-1)-closes.at(-efficiencyPeriod-1),slopeAtr=current>0?net/(current*Math.sqrt(efficiencyPeriod)):null;
  let regime='CONFUSED';if(Number.isFinite(adxValue)&&Number.isFinite(er)){if(adxValue>=22&&er>=0.28)regime='TREND';else if(adxValue<18&&er<=0.22)regime='RANGE';}
  const suitability={trendPullback:regime==='TREND'?'FAVORABLE_CONTEXT':regime==='RANGE'?'UNFAVORABLE_CONTEXT':'UNCERTAIN_CONTEXT',breakout:regime==='RANGE'?'LOW_BREAKOUT_CONTEXT':regime==='TREND'?'TREND_CONTEXT':'UNCERTAIN_CONTEXT',meanReversion:regime==='RANGE'?'FAVORABLE_CONTEXT':regime==='TREND'?'UNFAVORABLE_CONTEXT':'UNCERTAIN_CONTEXT'};
  return {status:'OK',regime,features:{atr14:current,atrBaselineMedian:baseline,atrRatio,efficiencyRatio:er,adx14:adxValue,normalizedSlope:slopeAtr,observations:candles.length},suitability,thresholds:{trendAdxMin:22,trendEfficiencyMin:0.28,rangeAdxMax:18,rangeEfficiencyMax:0.22},interpretation:'Diagnostic descriptif calculé sur bougies clôturées ; ne constitue ni une prévision ni une autorisation de trade.'};
}
