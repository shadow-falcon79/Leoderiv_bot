/* Contract-specific Forex research. Uses only closed candles and contract-specific settlement rules. */
import { evaluateForexStrategy } from './forex-strategies.js';

const DIRECTIONS = Object.freeze({ PUT: 'FALL', PUTE: 'FALL', CALL: 'RISE', CALLE: 'RISE', HIGHER: 'RISE', LOWER: 'FALL', ONETOUCH: 'ANY', NOTOUCH: 'ANY' });
const BARRIER_TYPES = new Set(['HIGHER', 'LOWER', 'ONETOUCH', 'NOTOUCH']);

function validSeries(list, step) {
  if (!Array.isArray(list) || list.length < 60) return false;
  let prev = -Infinity;
  return list.every(c => {
    const epoch = Number(c?.epoch), o = Number(c?.open), h = Number(c?.high), l = Number(c?.low), cl = Number(c?.close);
    const gap = epoch - prev;
    const ok = Number.isFinite(epoch) && epoch > prev && (prev === -Infinity || (gap % step === 0 && (gap === step || gap >= 12 * 60 * 60))) && [o,h,l,cl].every(Number.isFinite) && h >= Math.max(o,cl) && l <= Math.min(o,cl) && h >= l;
    prev = epoch; return ok;
  });
}
export function calculateForexAtr14(candles, period = 14) {
  if (!Array.isArray(candles) || candles.length <= period) return null;
  const tr=[];
  for(let i=1;i<candles.length;i++) { const c=candles[i], p=Number(candles[i-1].close); tr.push(Math.max(Number(c.high)-Number(c.low),Math.abs(Number(c.high)-p),Math.abs(Number(c.low)-p))); }
  const a=tr.slice(-period).reduce((s,x)=>s+x,0)/period; return Number.isFinite(a)&&a>0?a:null;
}
function barrierSide(type, direction) {
  if (type === 'HIGHER') return 1;
  if (type === 'ONETOUCH') return direction === 'RISE' ? 1 : -1;
  if (type === 'LOWER') return -1;
  if (type === 'NOTOUCH') return direction === 'RISE' ? -1 : 1;
  return 0;
}
export function settleForexContractOutcome(type, direction, entry, future, offset) {
  const exit = Number(future.at(-1)?.close);
  if (type === 'CALL') return exit > entry ? 'WIN' : 'LOSS';
  if (type === 'PUT') return exit < entry ? 'WIN' : 'LOSS';
  if (type === 'CALLE') return exit >= entry ? 'WIN' : 'LOSS';
  if (type === 'PUTE') return exit <= entry ? 'WIN' : 'LOSS';
  const side = barrierSide(type, direction), barrier = entry + side * offset;
  const epsilon = Math.max(Number.EPSILON * Math.max(1, Math.abs(barrier)) * 8, Math.abs(offset) * 1e-10);
  if (type === 'HIGHER') return exit > barrier + epsilon ? 'WIN' : 'LOSS';
  if (type === 'LOWER') return exit < barrier - epsilon ? 'WIN' : 'LOSS';
  const touched = side > 0 ? future.some(c => Number(c.high) >= barrier) : future.some(c => Number(c.low) <= barrier);
  if (type === 'ONETOUCH') return touched ? 'WIN' : 'LOSS';
  if (type === 'NOTOUCH') return touched ? 'LOSS' : 'WIN';
  return null;
}
function summarize(rows) {
  const wins=rows.filter(x=>x.outcome==='WIN').length, losses=rows.filter(x=>x.outcome==='LOSS').length, flats=rows.filter(x=>x.outcome==='FLAT').length;
  let eq=0, peak=0, dd=0;
  for(const r of rows){eq+=r.outcome==='WIN'?1:r.outcome==='LOSS'?-1:0;peak=Math.max(peak,eq);dd=Math.max(dd,peak-eq);}
  const n=wins+losses;
  return {signals:n,wins,losses,flats,winRate:n?wins/n:null,netUnits:wins-losses,netDirectionalUnits:wins-losses,maxDrawdownUnits:dd,maxDrawdownDirectionalUnits:dd};
}
function wilsonLower(wins,total,z=1.96){if(!total)return 0;const p=wins/total,z2=z*z,d=1+z2/total;return Math.max(0,(p+z2/(2*total)-z*Math.sqrt((p*(1-p)+z2/(4*total))/total))/d);}
function fmtBarrier(offset, side, pipSize=5){
  const digits=Math.max(0,Math.min(10,Number.isInteger(Number(pipSize))?Number(pipSize):5));
  const rounded=Number(offset.toFixed(digits));
  if(!Number.isFinite(rounded)||rounded<=0)return null;
  return `${side>0?'+':'-'}${rounded.toFixed(digits)}`;
}

export function runForexContractBacktest(series, options={}) {
  const {m15,m5,m1}=series||{}; const type=String(options.contractType||'').toUpperCase();
  const strategyId=options.strategyId; const duration=Number(options.durationMinutes); const multiple=Number(options.barrierMultiple||0.5); const directionFilter=String(options.direction||'').toUpperCase();
  if(!['PUT','CALL','PUTE','CALLE','HIGHER','LOWER','ONETOUCH','NOTOUCH'].includes(type)) return {status:'UNSUPPORTED_CONTRACT',reason:'Type de contrat non pris en charge.'};
  if(!Number.isInteger(duration)||duration<1||duration>15) return {status:'INVALID_DURATION'};
  if(BARRIER_TYPES.has(type)&&(!Number.isFinite(multiple)||multiple<=0)) return {status:'INVALID_BARRIER_MULTIPLE'};
  if(!validSeries(m15,900)||!validSeries(m5,300)||!validSeries(m1,60)) return {status:'INSUFFICIENT_DATA',reason:'Bougies M15/M5/M1 insuffisantes ou non consécutives.',train:summarize([]),test:summarize([])};
  const requestedSplit=Number.isFinite(options.testStartEpoch)?m1.findIndex(c=>Number(c.epoch)>=Number(options.testStartEpoch)):-1;
  const split=Number.isFinite(options.testStartEpoch)?Math.max(60,requestedSplit<0?m1.length-1:requestedSplit):Math.floor(m1.length*(Number.isFinite(options.splitRatio)?Math.min(.85,Math.max(.55,options.splitRatio)):.7));
  if(split>=m1.length-1)return {status:'INSUFFICIENT_DATA',reason:'Aucune donnée de test nouvelle après le checkpoint.',train:summarize([]),test:summarize([])};
  const train=[],test=[]; let p5=-1,p15=-1,nextAllowedIndex=59;
  for(let i=59;i+duration<m1.length;i++){
    if(i<nextAllowedIndex)continue;
    const decision=Number(m1[i].epoch)+60;
    while(p5+1<m5.length&&Number(m5[p5+1].epoch)+300<=decision)p5++;
    while(p15+1<m15.length&&Number(m15[p15+1].epoch)+900<=decision)p15++;
    if(p5<59||p15<59)continue;
    const futureWindow=m1.slice(i+1,i+duration+1);
    if(futureWindow.length!==duration||futureWindow.some((c,j)=>Number(c.epoch)!==Number(m1[i].epoch)+(j+1)*60))continue;
    if(i<split&&i+duration>=split)continue;
    const candles={m15:m15.slice(Math.max(0,p15-99),p15+1),m5:m5.slice(Math.max(0,p5-99),p5+1),m1:m1.slice(Math.max(0,i-99),i+1)};
    const signal=evaluateForexStrategy(strategyId,candles,{lastCandlesClosed:true});
    if(signal.status!=='CANDIDATE_SIGNAL')continue;
    const direction=signal.direction;
    if((DIRECTIONS[type]!=='ANY'&&DIRECTIONS[type]!==direction)||(directionFilter&&directionFilter!==direction))continue;
    const entry=Number(m1[i+1].open), future=m1.slice(i+1,i+duration+1);
    const atrValue=calculateForexAtr14(candles.m5,14); if(!Number.isFinite(entry)||!atrValue)continue;
    const rawOffset=BARRIER_TYPES.has(type)?atrValue*multiple:0;
    const barrier=BARRIER_TYPES.has(type)?fmtBarrier(rawOffset,barrierSide(type,direction),options.pipSize):null;
    if(BARRIER_TYPES.has(type)&&!barrier)continue;
    const offset=barrier?Math.abs(Number(barrier)):0;
    const outcome=settleForexContractOutcome(type,direction,entry,future,offset); if(!outcome)continue;
    const row={index:i,epoch:decision,direction,entry,exit:Number(future.at(-1).close),outcome,barrierOffset:offset,barrierMultiple:multiple,barrier};
    (i<split?train:test).push(row);
    nextAllowedIndex=i+duration;
  }
  const trainStats=summarize(train),testStats=summarize(test),minTrain=Number.isInteger(options.minimumTrainSignals)?options.minimumTrainSignals:30,minTest=Number.isInteger(options.minimumTestSignals)?options.minimumTestSignals:30;
  return {status:trainStats.signals>=minTrain&&testStats.signals>=minTest?'RESEARCH_RESULT':'INSUFFICIENT_TEST_SIGNALS',strategyId,contractType:type,direction:directionFilter||DIRECTIONS[type],durationMinutes:duration,barrierMultiple:BARRIER_TYPES.has(type)?multiple:null,train:trainStats,test:{...testStats,netDirectionalUnits:testStats.netUnits,wilsonLowerBound:wilsonLower(testStats.wins,testStats.signals)},testOutcomes:options.includeTestOutcomes?test.map(row=>row.outcome):undefined,split:{trainEndIndex:split-1,testStartIndex:split},methodology:`Règlement ${type}: simulation OHLC dédiée, entrée à l'ouverture M1 suivante, sortie après ${duration} minute(s), sans look-ahead. ${BARRIER_TYPES.has(type)?`Barrière relative = ${multiple} × ATR14 M5, recalculée à chaque entrée.`:'Règlement à l’échéance.'} Spread, payout et latence non simulés.`};
}

export function selectBestForexContractConfiguration(series, availableTypes, options={}) {
  const types=[...new Set((availableTypes||[]).map(x=>String(x).toUpperCase()))].filter(x=>['PUT','CALL','PUTE','CALLE','HIGHER','LOWER','ONETOUCH','NOTOUCH'].includes(x));
  const durations=options.durations||[1,5,15], multiples=options.barrierMultiples||[0.25,0.5,0.75,1];
  const minTrain=Number.isInteger(options.minimumTrainSignals)?options.minimumTrainSignals:30, minTest=Number.isInteger(options.minimumTestSignals)?options.minimumTestSignals:30;
  const candidates=[]; const journal=[]; const allResults=[]; let bestObserved=null;
  for(const type of types){
    const variants=['HIGHER','LOWER','ONETOUCH','NOTOUCH'].includes(type)?multiples:[null];
    const directions=DIRECTIONS[type]==='ANY'?['RISE','FALL']:[DIRECTIONS[type]];
    for(const direction of directions)for(const duration of durations)for(const multiple of variants){
      const result=runForexContractBacktest(series,{...options,contractType:type,direction,durationMinutes:duration,barrierMultiple:multiple,minimumTrainSignals:minTrain,minimumTestSignals:minTest});
      if(!bestObserved || result.train.signals>bestObserved.train.signals || (result.train.signals===bestObserved.train.signals && result.train.netUnits>bestObserved.train.netUnits)) bestObserved={...result,chosenDirection:direction};
      const n=result.train?.signals||0;
      allResults.push({ ...result, chosenDirection: direction });
      let journalStatus='REJECTED_TRAIN_SAMPLE', journalReason=`TRAIN ${n}/${minTrain} décisions.`;
      if(n>=minTrain && result.train.netUnits<=0) { journalStatus='REJECTED_TRAIN_NET'; journalReason=`TRAIN net ${result.train.netUnits} unité(s), doit être positif.`; }
      else if(n>=minTrain && result.train.netUnits>0 && result.test?.signals<minTest) { journalStatus='REJECTED_TEST_SAMPLE'; journalReason=`TEST ${result.test?.signals||0}/${minTest} décisions.`; }
      else if(n>=minTrain && result.train.netUnits>0 && result.test?.signals>=minTest && result.test.netUnits<=0) { journalStatus='REJECTED_TEST_NET'; journalReason=`TEST net ${result.test.netUnits} unité(s), doit être positif.`; }
      else if(n>=minTrain && result.train.netUnits>0 && result.test?.signals>=minTest && result.test.netUnits>0) { journalStatus='SINGLE_SPLIT_PASS'; journalReason='Passe le découpage TRAIN/TEST simple; validation walk-forward encore requise.'; }
      journal.push({contractType:type,durationMinutes:duration,barrierMultiple:multiple,chosenDirection:direction,status:journalStatus,reason:journalReason,trainSignals:n,testSignals:result.test?.signals||0,trainNet:result.train?.netUnits??null,testNet:result.test?.netUnits??null});
      if(result.train.signals<minTrain||result.train.netUnits<=0)continue;
      const trainWilson=wilsonLower(result.train.wins,n);
      const trainingScore=trainWilson*100+(result.train.netUnits/Math.max(1,n))*20-(result.train.maxDrawdownUnits/Math.max(1,n))*10+Math.min(10,n/30);
      candidates.push({...result,trainingScore,score:trainingScore,chosenDirection:direction});
    }
  }
  candidates.sort((a,b)=>b.trainingScore-a.trainingScore);
  const bestTraining=candidates[0]||null;
  const selected=bestTraining&&bestTraining.test.signals>=minTest&&bestTraining.test.netUnits>0?bestTraining:null;
  return {selected,bestTraining,bestObserved,candidates,journal,results:allResults,selectionBasis:'TRAIN_ONLY; un seul meilleur couple contrat/durée/barrière est choisi sur TRAIN puis validé une seule fois sur TEST hors échantillon. bestObserved sert uniquement au diagnostic et ne peut jamais autoriser un trade.'};
}

export function getForexContractDirection(type, strategyDirection) {
  const t=String(type||'').toUpperCase(), d=String(strategyDirection||'').toUpperCase();
  if(t==='CALL'||t==='CALLE'||t==='HIGHER')return d==='RISE';
  if(t==='PUT'||t==='PUTE'||t==='LOWER')return d==='FALL';
  return ['RISE','FALL'].includes(d)&&(t==='ONETOUCH'||t==='NOTOUCH');
}
export function buildForexRelativeBarrier({contractType,direction,atrValue,multiple=0.5,pipSize=5}={}){
  const t=String(contractType||'').toUpperCase(),d=String(direction||'').toUpperCase();
  if(!BARRIER_TYPES.has(t)||!['RISE','FALL'].includes(d)||!Number.isFinite(atrValue)||atrValue<=0||!Number.isFinite(multiple)||multiple<=0)throw new Error('Paramètres de barrière Forex invalides.');
  const side=barrierSide(t,d); return fmtBarrier(atrValue*multiple,side,pipSize);
}
