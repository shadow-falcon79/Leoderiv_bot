/* Professional research diagnostics: data quality, walk-forward validation and decision journal. */
import { selectBestForexContractConfiguration } from './forex-contract-backtest.js';

const TIMEFRAMES = Object.freeze({ m1: 60, m5: 300, m15: 900 });
const ALLOWED_CONTRACTS = new Set(['PUT','CALL','PUTE','CALLE','HIGHER','LOWER','ONETOUCH','NOTOUCH']);

function validOhlc(c) {
  const epoch = Number(c?.epoch), open = Number(c?.open), high = Number(c?.high), low = Number(c?.low), close = Number(c?.close);
  return Number.isFinite(epoch) && [open,high,low,close].every(Number.isFinite) && high >= Math.max(open,close) && low <= Math.min(open,close) && high >= low;
}

export function analyzeForexCandleQuality(candles, granularity, diagnostics = {}) {
  const source = Array.isArray(candles) ? candles : [];
  const byEpoch = new Map();
  let invalidCandles = Number(diagnostics.invalidCandles) || 0;
  let duplicateCandles = Number(diagnostics.duplicateCandles) || 0;
  for (const candle of source) {
    if (!validOhlc(candle)) { invalidCandles++; continue; }
    const epoch = Number(candle.epoch);
    if (byEpoch.has(epoch)) { duplicateCandles++; continue; }
    byEpoch.set(epoch, candle);
  }
  const ordered = [...byEpoch.values()].sort((a,b)=>Number(a.epoch)-Number(b.epoch));
  let missingCandles = 0, intradayGaps = 0, sessionClosures = 0, irregularGaps = 0;
  for (let i=1;i<ordered.length;i++) {
    const delta = Number(ordered[i].epoch)-Number(ordered[i-1].epoch);
    if (delta <= granularity) continue;
    if (delta >= 12*60*60) { sessionClosures++; continue; }
    const intervals = delta/granularity;
    const missing = Math.max(0, Math.round(intervals)-1);
    missingCandles += missing;
    intradayGaps++;
    if (Math.abs(intervals-Math.round(intervals)) > 1e-6) irregularGaps++;
  }
  const validCandles = ordered.length;
  const expectedCandles = validCandles + missingCandles;
  const firstEpoch = ordered[0] ? Number(ordered[0].epoch) : null;
  const lastEpoch = ordered.at(-1) ? Number(ordered.at(-1).epoch) : null;
  return {
    granularitySeconds: granularity,
    receivedCandles: Number.isFinite(Number(diagnostics.rawReceived)) ? Number(diagnostics.rawReceived) : source.length,
    validCandles, invalidCandles, duplicateCandles,
    unclosedCandles: Number(diagnostics.unclosedCandles) || 0,
    missingCandles, expectedCandles,
    missingRate: expectedCandles ? missingCandles/expectedCandles : null,
    completenessRate: expectedCandles ? validCandles/expectedCandles : null,
    intradayGaps, irregularGaps, excludedSessionClosures: sessionClosures,
    firstEpoch, lastEpoch,
    coveredFrom: firstEpoch === null ? null : new Date(firstEpoch*1000).toISOString(),
    coveredTo: lastEpoch === null ? null : new Date((lastEpoch+granularity)*1000).toISOString(),
    coverageHours: firstEpoch === null || lastEpoch === null ? 0 : (lastEpoch+granularity-firstEpoch)/3600,
    pagesFetched: Number(diagnostics.pagesFetched) || 0,
    paginationStopReason: diagnostics.stopReason || 'UNKNOWN'
  };
}

export function buildForexDataQualityReport(series, diagnosticsByTimeframe = {}) {
  const result = {};
  for (const [key, step] of Object.entries(TIMEFRAMES)) result[key] = analyzeForexCandleQuality(series?.[key], step, diagnosticsByTimeframe[key] || {});
  const missingRates = Object.values(result).map(x=>x.missingRate).filter(Number.isFinite);
  return {
    timeframes: result,
    overallMissingRate: missingRates.length ? missingRates.reduce((a,b)=>a+b,0)/missingRates.length : null,
    qualityStatus: Object.values(result).some(x=>x.validCandles<60) ? 'INSUFFICIENT_OR_INVALID' : Object.values(result).some(x=>x.invalidCandles>0 || x.duplicateCandles>0 || (x.missingRate??0)>0.01) ? 'DEGRADED' : 'GOOD',
    note: 'Les interruptions de session >= 12 h sont exclues du calcul des bougies manquantes; elles ne sont pas considérées comme des trous de cotation.'
  };
}

function aggregateFoldStats(folds) {
  const rows = folds.filter(f=>f.test && Number.isFinite(f.test.wins) && Number.isFinite(f.test.losses));
  const wins=rows.reduce((s,f)=>s+f.test.wins,0), losses=rows.reduce((s,f)=>s+f.test.losses,0), flats=rows.reduce((s,f)=>s+(f.test.flats||0),0);
  const signals=wins+losses;
  let equity=0, peak=0, maxDrawdown=0;
  for(const fold of rows) {
    equity += Number(fold.test.netUnits)||0;
    peak=Math.max(peak,equity);
    maxDrawdown=Math.max(maxDrawdown,peak-equity,Number(fold.test.maxDrawdownUnits)||0);
  }
  const p=signals?wins/signals:0, z=2.576, z2=z*z, den=1+z2/signals;
  const lower=signals?Math.max(0,(p+z2/(2*signals)-z*Math.sqrt((p*(1-p)+z2/(4*signals))/signals))/den):null;
  return {folds:rows.length,signals,wins,losses,flats,winRate:signals?wins/signals:null,netUnits:wins-losses,netUnitsPerDecision:signals?(wins-losses)/signals:null,maxDrawdownUnits:maxDrawdown,wilsonLowerBound:lower,confidenceLevel:0.99};
}

/** Expanding-window walk-forward. Each fold chooses only on its past prefix and tests on the next untouched block. */
export const MINIMUM_WALK_FORWARD_FOLD_SIGNALS = 30;
export function runForexWalkForwardValidation(series, availableTypes, options = {}) {
  const m1=series?.m1||[], m5=series?.m5||[], m15=series?.m15||[];
  const foldCount=Math.max(3,Math.min(5,Number.isInteger(options.folds)?options.folds:3));
  const initialTrainFraction=Number.isFinite(options.initialTrainFraction)?Math.min(.75,Math.max(.45,options.initialTrainFraction)):.55;
  const remaining=1-initialTrainFraction, block=remaining/foldCount;
  const folds=[];
  const minimumFoldSignals=Math.max(MINIMUM_WALK_FORWARD_FOLD_SIGNALS,Number.isInteger(options.minimumFoldSignals)?options.minimumFoldSignals:MINIMUM_WALK_FORWARD_FOLD_SIGNALS);
  for(let i=0;i<foldCount;i++) {
    const startIndex=Math.floor(m1.length*(initialTrainFraction+i*block));
    const endIndex=Math.min(m1.length,Math.floor(m1.length*(initialTrainFraction+(i+1)*block)));
    if(endIndex-startIndex<30 || endIndex<120) {
      folds.push({fold:i+1,status:'INSUFFICIENT_WINDOW',test:{signals:0,wins:0,losses:0,flats:0,netUnits:0},reason:'Fenêtre chronologique trop courte.'});
      continue;
    }
    const prefixM1=m1.slice(0,endIndex), endEpoch=Number(prefixM1.at(-1)?.epoch);
    const prefixM5=m5.filter(c=>Number(c.epoch)+300<=endEpoch+60);
    const prefixM15=m15.filter(c=>Number(c.epoch)+900<=endEpoch+60);
    const splitRatio=startIndex/endIndex;
    const selection=selectBestForexContractConfiguration({m1:prefixM1,m5:prefixM5,m15:prefixM15},availableTypes,{
      ...options, folds:undefined, splitRatio,
      minimumTrainSignals:Number.isInteger(options.minimumTrainSignals)?options.minimumTrainSignals:30,
      minimumTestSignals:minimumFoldSignals,
      durations:options.durations||[1,5,15],
      barrierMultiples:options.barrierMultiples||[0.5,1]
    });
    const chosen=selection.selected;
    const diagnostic=chosen||selection.bestTraining||selection.bestObserved;
    folds.push({
      fold:i+1, trainStartEpoch:Number(m1[0]?.epoch)||null,
      testStartEpoch:Number(m1[startIndex]?.epoch)||null,
      testEndEpoch:Number(m1[endIndex-1]?.epoch)||null,
      status:chosen?'FOLD_VALIDATED':'FOLD_NOT_VALIDATED',
      contractType:diagnostic?.contractType||null,durationMinutes:diagnostic?.durationMinutes||null,
      direction:diagnostic?.chosenDirection||diagnostic?.direction||null,
      train:diagnostic?.train||null,test:diagnostic?.test||{signals:0,wins:0,losses:0,flats:0,netUnits:0},
      reason:chosen?null:!diagnostic?'Aucune configuration exploitable dans cette fenêtre.':diagnostic.train?.signals<30?'Échantillon TRAIN insuffisant.':diagnostic.test?.signals<minimumFoldSignals?`Échantillon TEST de fenêtre insuffisant (${minimumFoldSignals} décisions minimum).` :'La performance de la fenêtre ne valide pas les critères.',
      selectedOnPastOnly:true
    });
  }
  const aggregate=aggregateFoldStats(folds);
  const validatedFolds=folds.filter(f=>f.status==='FOLD_VALIDATED').length;
  const signatures=folds.filter(f=>f.status==='FOLD_VALIDATED').map(f=>`${f.contractType}|${f.durationMinutes}|${f.direction}`);
  const counts=new Map(); for(const signature of signatures) counts.set(signature,(counts.get(signature)||0)+1);
  const consensus=[...counts.entries()].sort((a,b)=>b[1]-a[1])[0]||null;
  const consensusRequired=Math.ceil(foldCount*0.67);
  const stableConfiguration=Boolean(consensus&&consensus[1]>=consensusRequired);
  const minimumValidatedFolds=foldCount; // every configured fold must pass; caller cannot weaken this gate.
  const validated=validatedFolds>=minimumValidatedFolds && stableConfiguration && aggregate.signals>=30 && aggregate.netUnits>0 && aggregate.wilsonLowerBound!==null && aggregate.wilsonLowerBound>0.5;
  return {status:validated?'WALK_FORWARD_VALIDATED':'WALK_FORWARD_NOT_VALIDATED',validated,foldCount,validatedFolds,stableConfiguration,consensusConfiguration:consensus?{signature:consensus[0],folds:consensus[1]}:null,aggregate,folds,methodology:`Validation walk-forward à fenêtre croissante : chaque configuration est sélectionnée uniquement sur les données antérieures à sa fenêtre TEST; les fenêtres TEST successives ne sont pas utilisées pour choisir la configuration du même fold. Chaque fenêtre TEST exige au moins ${minimumFoldSignals} décisions. Seuil directionnel 50 % utilisé uniquement comme proxy 1:1, sans payout historique.`};
}

export function rankForexStrategyResearch(rows = []) {
  const hasEvidence = row => {
    const aggregate = row.walkForward?.aggregate;
    return Number.isFinite(aggregate?.signals) && aggregate.signals > 0 &&
      Number.isFinite(aggregate?.netUnits);
  };
  const ranked = rows.filter(hasEvidence).sort((a,b)=>{
    const aa=a.walkForward.aggregate, bb=b.walkForward.aggregate;
    if(aa.netUnits!==bb.netUnits)return bb.netUnits-aa.netUnits;
    const al=Number.isFinite(aa.wilsonLowerBound)?aa.wilsonLowerBound:-Infinity, bl=Number.isFinite(bb.wilsonLowerBound)?bb.wilsonLowerBound:-Infinity;
    if(al!==bl)return bl-al;
    const ad=Number.isFinite(aa.maxDrawdownUnits)?aa.maxDrawdownUnits:Infinity, bd=Number.isFinite(bb.maxDrawdownUnits)?bb.maxDrawdownUnits:Infinity; return ad-bd;
  });
  const rankByRow = new Map(ranked.map((row,index)=>[row,index+1]));
  const annotate = row => {
    const provisionalRank=rankByRow.get(row) ?? null;
    return {
      ...row,
      provisionalRank,
      rankBasis: provisionalRank===null ? 'NOT_RANKED_NO_TEST_EVIDENCE' :
        row.walkForward?.validated ? 'VALIDATED_WALK_FORWARD' : 'PROVISIONAL_INSUFFICIENT_EVIDENCE'
    };
  };
  return [...ranked.map(annotate), ...rows.filter(row=>!hasEvidence(row)).map(annotate)];
}

export function summarizeContractDecisionJournal(selection, availableTypes = [], defaultReason = 'Aucune simulation exploitable pour ce contrat.') {
  const available=new Set((availableTypes||[]).map(x=>String(x).toUpperCase()).filter(x=>ALLOWED_CONTRACTS.has(x)));
  const journal=Array.isArray(selection?.journal)?selection.journal:[];
  return [...ALLOWED_CONTRACTS].map(type=>{
    if(!available.has(type)) return {contractType:type,available:false,status:'NOT_AVAILABLE',reason:'Type absent de la réponse contracts_for pour ce symbole.'};
    const candidates=journal.filter(x=>x.contractType===type);
    if(!candidates.length)return {contractType:type,available:true,status:'NOT_EVALUATED',reason:defaultReason};
    candidates.sort((a,b)=>{
      const an=Number.isFinite(a.trainNet)?a.trainNet:-Infinity, bn=Number.isFinite(b.trainNet)?b.trainNet:-Infinity;
      if(an!==bn)return bn-an;
      return (Number(a.trainSignals)||0)-(Number(b.trainSignals)||0);
    });
    const best=candidates[0];
    return {contractType:type,available:true,status:best.status,reason:best.reason,trainSignals:best.trainSignals,testSignals:best.testSignals,trainNet:best.trainNet,testNet:best.testNet,durationMinutes:best.durationMinutes,barrierMultiple:best.barrierMultiple,configurationsTested:candidates.length};
  });
}
