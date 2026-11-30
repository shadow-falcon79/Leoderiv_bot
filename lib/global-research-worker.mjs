import { readFile, writeFile, rename, mkdir, open } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { createHash } from 'node:crypto';
import { FOREX_STRATEGIES } from '../public/forex-strategies.js';
import { runForexContractBacktest } from '../public/forex-contract-backtest.js';
import { normalizeAvailableForexContracts } from '../public/forex-contracts.js';
import { SYNTHETIC_STRATEGIES, evaluateSyntheticTickStrategy } from '../public/synthetic-strategies.js';
import { runSyntheticContractResearch } from '../public/synthetic-contract-research.js';
import { listSyntheticContracts, syntheticContractDurationOptions, syntheticWhitelistAllows } from '../public/synthetic-contracts.js';
import { extractActiveSymbols, normalizeSymbols, extractContracts } from '../public/deriv-market.js';

const WS_URL = 'wss://api.derivws.com/trading/v1/options/ws/public';
const FX = [{symbol:'frxEURUSD',name:'EUR/USD'},{symbol:'frxUSDJPY',name:'USD/JPY'},{symbol:'frxGBPUSD',name:'GBP/USD'}];
const SYN_NAMES = [{name:'Volatility 50',kind:'VOLATILITY',match:/volatility\s*50/i},{name:'Volatility 100',kind:'VOLATILITY',match:/volatility\s*100/i},{name:'Step Index',kind:'STEP',match:/step\s*index/i}];

export class GlobalResearchWorker {
  constructor({stateFile, refreshMs=60_000, sessionLeaseMs=15_000, logger=console}={}) {
    this.stateFile=stateFile; this.historyDir=join(dirname(stateFile),'global-research-history'); this.refreshMs=refreshMs; this.sessionLeaseMs=sessionLeaseMs; this.logger=logger; this.running=false; this.busy=false; this.timer=null; this.leaseTimer=null; this.socket=null; this.pending=new Map(); this.reqId=0; this.persistSeq=0; this.retryAttempt=0;
    this.state={schema:2,enabled:false,status:'paused',startedAt:null,lastCycleAt:null,lastSuccessAt:null,nextRunAt:null,cycle:0,completedMarkets:[],currentMarket:null,lastError:null,updatedAt:null,lastClientHeartbeatAt:null,partialReport:null,historyStreams:{}};
  }
  async init(){ await mkdir(dirname(this.stateFile),{recursive:true}); try { const saved=JSON.parse(await readFile(this.stateFile,'utf8')); if(saved?.schema===1||saved?.schema===2)this.state={...this.state,...saved,schema:2,historyStreams:saved.historyStreams||{}}; } catch {} this.running=false; this.state.enabled=false; this.state.status='paused'; this.state.nextRunAt=null; this.state.lastError=null; await this.persist(); return this.state; }
  async persist(){this.state.updatedAt=new Date().toISOString();const snapshot=JSON.stringify(this.state,null,2);const tmp=`${this.stateFile}.${process.pid}.${++this.persistSeq}.tmp`;await writeFile(tmp,snapshot);await rename(tmp,this.stateFile);}
  researchFingerprint(engine,symbol,streams,contracts){const identity={engine,symbol,algorithmVersion:'incremental-outcome-ledger-v3-exact-matrix-current-day-closed-data',contracts};return createHash('sha256').update(JSON.stringify(identity)).digest('hex');}
  researchCachePath(engine,symbol,chunkKey='base'){const suffix=createHash('sha256').update(String(chunkKey)).digest('hex').slice(0,12);return join(this.historyDir,`research_${engine}_${symbol.replace(/[^A-Za-z0-9_]/g,'_')}_${suffix}.json`);}
  researchSummaryPath(engine,symbol){return join(this.historyDir,`summary_${engine}_${symbol.replace(/[^A-Za-z0-9_]/g,'_')}.json`);}
  async loadResearchSummary(engine,symbol,fingerprint){try{const saved=JSON.parse(await readFile(this.researchSummaryPath(engine,symbol),'utf8'));if(saved?.fingerprint===fingerprint)return saved;}catch{}return {schema:1,engine,symbol,fingerprint,baseComplete:false,processedThroughEpoch:null,results:[],updatedAt:null};}
  async saveResearchSummary(summary){await mkdir(this.historyDir,{recursive:true});summary.updatedAt=new Date().toISOString();const path=this.researchSummaryPath(summary.engine,summary.symbol),tmp=`${path}.${process.pid}.${++this.persistSeq}.tmp`;await writeFile(tmp,JSON.stringify(summary));await rename(tmp,path);}
  async finalizeAppliedChunk(engine,symbol,fingerprint,summary){if(!summary.lastChunkKey)return;const progress=await this.loadResearchProgress(engine,symbol,fingerprint,summary.lastChunkKey);if(progress.nextIndex===progress.total&&!progress.complete){progress.complete=true;progress.reportBase={engine,symbol,chunkKey:summary.lastChunkKey,processedThroughEpoch:summary.processedThroughEpoch};await this.saveResearchProgress(progress);}}
  summarizeOutcomePath(outcomes=[]){let equity=0,peak=0,minPrefix=0,maxPrefix=0,maxDrawdown=0,wins=0,losses=0;for(const outcome of outcomes){if(outcome==='WIN'){equity++;wins++;}else if(outcome==='LOSS'){equity--;losses++;}peak=Math.max(peak,equity);minPrefix=Math.min(minPrefix,equity);maxPrefix=Math.max(maxPrefix,equity);maxDrawdown=Math.max(maxDrawdown,peak-equity);}return {signals:wins+losses,wins,losses,netUnits:wins-losses,winRate:wins+losses?wins/(wins+losses):null,minPrefix,maxPrefix,maxDrawdown};}
  mergeResearchResult(base,delta,throughEpoch){if(!base)return {...delta,testPath:this.summarizeOutcomePath(delta.testOutcomes||[]),testOutcomes:undefined,lastUpdatedEpoch:throughEpoch,incrementalChunks:0};const a=base.testPath||this.summarizeOutcomePath(base.testOutcomes||[]),b=this.summarizeOutcomePath(delta.testOutcomes||[]);const total=a.netUnits+b.netUnits,peak=Math.max(a.maxPrefix,a.netUnits+b.maxPrefix),min=Math.min(a.minPrefix,a.netUnits+b.minPrefix),combinedDrawdown=Math.max(a.maxDrawdown,b.maxDrawdown,a.maxPrefix-(a.netUnits+b.minPrefix),0);const wins=a.wins+b.wins,losses=a.losses+b.losses;return {...base,test:{...(base.test||{}),signals:wins+losses,wins,losses,winRate:wins+losses?wins/(wins+losses):null,netUnits:total,netDirectionalUnits:total,maxDrawdownUnits:combinedDrawdown,wilsonLowerBound:null},testPath:{signals:wins+losses,wins,losses,netUnits:total,minPrefix:min,maxPrefix:peak,maxDrawdown:combinedDrawdown},testOutcomes:undefined,lastUpdatedEpoch:throughEpoch,incrementalChunks:(Number(base.incrementalChunks)||0)+1,status:'INCREMENTAL_AGGREGATE',baseStatus:base.baseStatus||base.status};}

  async loadResearchProgress(engine,symbol,fingerprint,chunkKey='base'){const base=this.researchCachePath(engine,symbol,chunkKey),statePath=base+'.state.json',rowsPath=base+'.jsonl';let saved=null,raw='';try{saved=JSON.parse(await readFile(statePath,'utf8'));}catch{}const matching=saved?.fingerprint===fingerprint&&saved?.chunkKey===chunkKey;if(matching){try{raw=await readFile(rowsPath,'utf8');}catch{}}const results=[];for(const line of raw.split('\n')){if(!line)continue;try{const row=JSON.parse(line);if(row.fingerprint===fingerprint&&row.chunkKey===chunkKey&&Number.isSafeInteger(row.index)&&row.index>=0)results[row.index]=row.result;}catch{}}let nextIndex=0;while(results[nextIndex]!==undefined)nextIndex++;const progress={schema:2,engine,symbol,fingerprint,chunkKey,nextIndex,results,complete:Boolean(matching&&saved.complete&&nextIndex===Number(saved.total)),total:Number(matching&&saved.total)||0,reportBase:matching?saved.reportBase:null,compact:!matching};if(progress.complete&&progress.reportBase)progress.report={...progress.reportBase,results};return progress;}
  async saveResearchProgress(progress,resultIndex=null){await mkdir(this.historyDir,{recursive:true});const base=this.researchCachePath(progress.engine,progress.symbol,progress.chunkKey||'base'),rowsPath=base+'.jsonl';if(progress.compact){const handle=await open(rowsPath,'w',0o600);try{if(resultIndex!==null)await handle.writeFile(`${JSON.stringify({fingerprint:progress.fingerprint,chunkKey:progress.chunkKey||'base',index:resultIndex,result:progress.results[resultIndex]})}\n`,'utf8');await handle.sync();}finally{await handle.close();}progress.compact=false;}else if(resultIndex!==null){const handle=await open(rowsPath,'a',0o600);try{await handle.writeFile(`${JSON.stringify({fingerprint:progress.fingerprint,chunkKey:progress.chunkKey||'base',index:resultIndex,result:progress.results[resultIndex]})}\n`,'utf8');await handle.sync();}finally{await handle.close();}}const statePath=base+'.state.json',tmp=`${statePath}.${process.pid}.${++this.persistSeq}.tmp`;const reportBase=progress.report?Object.fromEntries(Object.entries(progress.report).filter(([key])=>key!=='results')):progress.reportBase;const state={schema:2,engine:progress.engine,symbol:progress.symbol,fingerprint:progress.fingerprint,chunkKey:progress.chunkKey||'base',nextIndex:progress.nextIndex,total:progress.total,complete:progress.complete,reportBase,updatedAt:new Date().toISOString()};await writeFile(tmp,JSON.stringify(state));await rename(tmp,statePath);progress.reportBase=reportBase;}

  async yieldResearch(){await new Promise(resolve=>setImmediate(resolve));if(!this.running)throw new Error('RESEARCH_SESSION_STOPPED');}
  status(){return {...this.state,busy:this.busy,running:this.running,serverWorker:true,accountRequired:false,executionAuthorized:false};}
  async start(){if(this.running){await this.heartbeat();return this.status();}this.running=true;this.state.enabled=true;this.state.status='resuming';this.state.startedAt=new Date().toISOString();this.state.lastClientHeartbeatAt=Date.now();await this.persist();this.startLeaseWatch();this.schedule(0);return this.status();}
  async heartbeat(){if(!this.running)return this.status();this.state.lastClientHeartbeatAt=Date.now();return this.status();}
  startLeaseWatch(){if(this.leaseTimer)clearInterval(this.leaseTimer);this.leaseTimer=setInterval(()=>{const last=Number(this.state.lastClientHeartbeatAt||0);if(this.running&&last&&Date.now()-last>this.sessionLeaseMs)this.stop().catch(e=>this.logger.error('[GlobalWorker] lease stop',e.message));},Math.max(1000,Math.floor(this.sessionLeaseMs/3)));this.leaseTimer.unref?.();}
  async stop(){this.running=false;this.state.enabled=false;if(this.timer)clearTimeout(this.timer);this.timer=null;if(this.leaseTimer)clearInterval(this.leaseTimer);this.leaseTimer=null;try{this.socket?.close();}catch{}for(const p of this.pending.values()){clearTimeout(p.timer);p.reject(new Error('Session recherche arrêtée'));}this.pending.clear();this.state.status='paused';this.state.nextRunAt=null;await this.persist();return this.status();}
  schedule(delay=this.refreshMs){if(!this.running)return; if(this.timer)clearTimeout(this.timer);this.state.nextRunAt=new Date(Date.now()+delay).toISOString();this.persist().catch(()=>{});this.timer=setTimeout(()=>this.runCycle().catch(e=>this.logger.error('[GlobalWorker]',e.message)),Math.max(0,delay));this.timer.unref?.();}
  async connect(){if(typeof WebSocket==='undefined')throw new Error('Cette version de Node ne fournit pas WebSocket natif. Installe Node.js LTS récent dans Termux.');const ws=new WebSocket(WS_URL);this.socket=ws;await new Promise((resolve,reject)=>{const timer=setTimeout(()=>reject(new Error('Timeout connexion WebSocket Deriv public')),15000);ws.addEventListener('open',()=>{clearTimeout(timer);resolve();},{once:true});ws.addEventListener('error',()=>{clearTimeout(timer);reject(new Error('Connexion WebSocket publique Deriv impossible'));},{once:true});});ws.addEventListener('message',event=>{let data;try{data=JSON.parse(String(event.data));}catch{return;}const id=data.req_id;if(id&&this.pending.has(id)){const p=this.pending.get(id);this.pending.delete(id);clearTimeout(p.timer);if(data.error)p.reject(new Error(data.error.message||'Erreur Deriv'));else p.resolve(data);}});ws.addEventListener('close',()=>{for(const p of this.pending.values()){clearTimeout(p.timer);p.reject(new Error('WebSocket fermé'));}this.pending.clear();});}
  request(payload,timeout=30000){if(!this.socket||this.socket.readyState!==WebSocket.OPEN)return Promise.reject(new Error('WebSocket non connecté'));const id=++this.reqId;return new Promise((resolve,reject)=>{const timer=setTimeout(()=>{this.pending.delete(id);reject(new Error(`Timeout requête Deriv ${Object.keys(payload)[0]}`));},timeout);this.pending.set(id,{resolve,reject,timer});this.socket.send(JSON.stringify({...payload,req_id:id}));});}
  researchTaskKey(engine, item) {
    const duration = engine === 'forex' ? item.durationMinutes : item.duration;
    const unit = engine === 'forex' ? 'm' : item.durationUnit;
    const barrier = item.barrierMultiple == null ? '' : Number(item.barrierMultiple);
    return [item.strategyId, String(item.contractType).toUpperCase(), String(item.direction).toUpperCase(), duration, unit, barrier, item.semanticType || ''].join('|');
  }
  isValidResearchResult(engine,symbol,item){
    const validStats=stats=>{
      if(!stats||!Number.isSafeInteger(stats.signals)||stats.signals<0||!Number.isSafeInteger(stats.wins)||stats.wins<0||!Number.isSafeInteger(stats.losses)||stats.losses<0||stats.wins+stats.losses!==stats.signals||!Number.isFinite(Number(stats.netUnits))||Math.abs(Number(stats.netUnits)-(stats.wins-stats.losses))>1e-8)return false;
      if(stats.signals>0&&stats.winRate!=null&&(!Number.isFinite(Number(stats.winRate))||Math.abs(Number(stats.winRate)-stats.wins/stats.signals)>1e-6))return false;
      if(stats.signals===0&&stats.winRate!=null&&Number.isFinite(Number(stats.winRate)))return false;
      return true;
    };
    const hasConfiguration=Boolean(item&&typeof item.strategyId==='string'&&item.strategyId&&typeof item.contractType==='string'&&item.contractType&&typeof item.direction==='string'&&item.direction&&(engine==='forex'?Number.isInteger(item.durationMinutes)&&item.durationMinutes>0:Number.isInteger(item.duration)&&item.duration>0&&['t','m'].includes(item.durationUnit)));
    const validStatus=['RESEARCH_RESULT','INCREMENTAL_AGGREGATE','INSUFFICIENT_TEST_SIGNALS','INSUFFICIENT_SAMPLE'].includes(item?.status);
    return Boolean(item&&typeof item==='object'&&item.engine===engine&&item.symbol===symbol&&hasConfiguration&&validStats(item.train)&&validStats(item.test)&&validStatus);
  }
  isValidResearchResultSet(engine,symbol,results,expected){
    const tasks=Array.isArray(expected)?expected:null,expectedCount=tasks?tasks.length:expected;
    if(!Array.isArray(results)||!Number.isInteger(expectedCount)||expectedCount<=0||results.length!==expectedCount||!Array.from({length:results.length},(_,index)=>this.isValidResearchResult(engine,symbol,results[index])).every(Boolean))return false;
    const actualKeys=results.map(item=>this.researchTaskKey(engine,item));
    if(new Set(actualKeys).size!==actualKeys.length)return false;
    if(tasks){const expectedKeys=tasks.map(item=>this.researchTaskKey(engine,item));if(new Set(expectedKeys).size!==expectedKeys.length)return false;const expectedSet=new Set(expectedKeys);if(actualKeys.some(key=>!expectedSet.has(key))||expectedSet.size!==actualKeys.length)return false;}
    return true;
  }
  async resetResearchProgress(progress,total){
    progress.nextIndex=0;progress.results=[];progress.complete=false;progress.total=total;progress.compact=true;progress.report=null;progress.reportBase=null;
    await this.saveResearchProgress(progress);
  }
  isCompleteMarketRow(row){
    return Boolean(row&&row.baseComplete===true&&['forex','synthetic'].includes(row.engine)&&String(row.symbol||'')&&/^[a-f0-9]{64}$/.test(String(row.researchFingerprint||''))&&this.isValidResearchResultSet(row.engine,row.symbol,row.results,row.expectedTasks||row.expectedResults));
  }
  upsertMarketRow(report,row){
    const index=report.markets.findIndex(item=>String(item?.symbol||'')===String(row?.symbol||''));
    if(index>=0)report.markets[index]=row;else report.markets.push(row);
    report.markets.sort((a,b)=>String(a.symbol).localeCompare(String(b.symbol)));
  }
  addMarketWarning(report,label,message){
    const prefix=`${label}:`;
    report.warnings=(report.warnings||[]).filter(item=>!String(item).startsWith(prefix));
    report.warnings.push(`${prefix} ${message}`);
  }
  async runCycle(){
    if(!this.running||this.busy)return;
    this.busy=true;this.state.status='running';this.state.lastCycleAt=new Date().toISOString();this.state.lastError=null;await this.persist();
    let report=this.state.partialReport&&this.state.partialReport.cycle===this.state.cycle+1?this.state.partialReport:{cycle:this.state.cycle+1,startedAt:this.state.lastCycleAt,markets:[],warnings:[]};
    report.markets=Array.isArray(report.markets)?report.markets:[];report.warnings=Array.isArray(report.warnings)?report.warnings:[];
    try{
      await this.connect();
      const active=await this.request({active_symbols:'full'},25000);
      const symbols=normalizeSymbols(extractActiveSymbols(active));
      for(const market of FX){
        if(!this.running)break;
        if(this.state.completedMarkets.includes(market.symbol))continue;
        this.state.currentMarket=market.symbol;await this.persist();
        try{
          const row=await this.researchForex(market);this.upsertMarketRow(report,row);
          if(this.isCompleteMarketRow(row)){this.state.completedMarkets=[...new Set([...this.state.completedMarkets,market.symbol])];report.warnings=report.warnings.filter(item=>!String(item).startsWith(`${market.symbol}:`));}
          else this.addMarketWarning(report,market.symbol,row.reason||row.status||'résultats initiaux incomplets');
          this.state.partialReport={...report,markets:[...report.markets],updatedAt:new Date().toISOString()};await this.persist();
        }catch(error){if(!this.running)throw error;this.addMarketWarning(report,market.symbol,error.message);this.state.partialReport={...report,markets:[...report.markets],updatedAt:new Date().toISOString()};await this.persist();}
      }
      for(const target of SYN_NAMES){
        if(!this.running)break;
        const item=symbols.find(row=>target.match.test(String(row.display_name||row.underlying_symbol_name||row.name||'')));
        if(!item?.symbol){this.addMarketWarning(report,target.name,'symbole non trouvé via active_symbols');continue;}
        if(this.state.completedMarkets.includes(item.symbol))continue;
        this.state.currentMarket=item.symbol;await this.persist();
        try{
          const row=await this.researchSynthetic({symbol:item.symbol,name:target.name,kind:target.kind});this.upsertMarketRow(report,row);
          if(this.isCompleteMarketRow(row)){this.state.completedMarkets=[...new Set([...this.state.completedMarkets,item.symbol])];report.warnings=report.warnings.filter(value=>!String(value).startsWith(`${target.name}:`)&&!String(value).startsWith(`${item.symbol}:`));}
          else this.addMarketWarning(report,target.name,row.reason||row.status||'résultats initiaux incomplets');
          this.state.partialReport={...report,markets:[...report.markets],updatedAt:new Date().toISOString()};await this.persist();
        }catch(error){if(!this.running)throw error;this.addMarketWarning(report,target.name,error.message);this.state.partialReport={...report,markets:[...report.markets],updatedAt:new Date().toISOString()};await this.persist();}
      }
      if(!this.running){report.status='STOPPED';report.updatedAt=new Date().toISOString();this.state.status='stopped';this.state.lastReport=report;this.state.partialReport=report;await this.persist();return;}
      const completeRows=report.markets.filter(row=>this.isCompleteMarketRow(row));
      const allSixComplete=report.markets.length===6&&completeRows.length===6&&new Set(report.markets.map(row=>row.symbol)).size===6&&completeRows.filter(row=>row.engine==='forex').length===3&&completeRows.filter(row=>row.engine==='synthetic').length===3;
      report.completedAt=new Date().toISOString();report.status=allSixComplete?'COMPLETED':'PARTIAL';
      this.state.currentMarket=null;this.state.currentResearchTask=null;this.state.lastReport=report;
      if(allSixComplete){
        this.state.cycle=report.cycle;this.state.lastSuccessAt=report.completedAt;this.state.status='ready';this.state.completedMarkets=[];this.state.partialReport=null;this.retryAttempt=0;
        // A completed Global cycle yields the research lock to the manual scanner.
        this.running=false;this.state.enabled=false;this.state.nextRunAt=null;
        if(this.leaseTimer)clearInterval(this.leaseTimer);this.leaseTimer=null;
      }else{
        this.state.status='partial';this.state.partialReport={...report,updatedAt:new Date().toISOString()};
        this.state.lastError=report.warnings.at(-1)||'Données initiales incomplètes : reprise ciblée au prochain cycle.';
      }
      await this.persist();
    }catch(error){
      report.updatedAt=new Date().toISOString();
      if(!this.running){report.status='STOPPED';this.state.status='stopped';}
      else{this.state.status='error';this.state.lastError=error.message;report.status='ERROR';report.error=error.message;this.state.partialReport={...report,updatedAt:new Date().toISOString()};}
      this.state.lastReport=report;await this.persist();
    }finally{
      try{this.socket?.close();}catch{}this.socket=null;this.busy=false;
      if(this.running){const failed=this.state.status==='error'||this.state.status==='ERROR'||this.state.status==='partial';const delay=failed?Math.min(60_000,1500*(2**Math.min(6,this.retryAttempt++))):this.refreshMs;this.schedule(delay);}
    }
  }
  async candles(symbol,granularity,count){const r=await this.request({ticks_history:symbol,end:'latest',style:'candles',granularity,count},60000);return Array.isArray(r.candles)?r.candles.map(c=>({epoch:Number(c.epoch),open:Number(c.open),high:Number(c.high),low:Number(c.low),close:Number(c.close)})).filter(c=>Object.values(c).every(Number.isFinite)).sort((a,b)=>a.epoch-b.epoch):[];}
  async contracts(symbol){const r=await this.request({contracts_for:symbol},25000);return extractContracts(r)||[];}
  streamKey(symbol,frame){return `${symbol}|${frame}`;}
  streamPath(symbol,frame){return join(this.historyDir,`${symbol}_${frame}.jsonl`);}
  async readStream(symbol,frame){const path=this.streamPath(symbol,frame);let raw='';try{raw=await readFile(path,'utf8');}catch(e){if(e.code!=='ENOENT')throw e;}const rows=new Map();for(const line of raw.split('\n')){if(!line)continue;try{const row=JSON.parse(line);if(Number.isSafeInteger(Number(row.epoch)))rows.set(frame==='ticks'?(row.tickKey||`${row.epoch}:${row.quote}:0`):Number(row.epoch),row);}catch{}}return [...rows.values()].sort((a,b)=>a.epoch-b.epoch);}
  async appendStream(symbol,frame,rows,known){if(!rows.length)return 0;await mkdir(this.historyDir,{recursive:true});const additions=[];for(const row of rows){const key=frame==='ticks'?(row.tickKey||`${row.epoch}:${row.quote}:0`):Number(row.epoch);const old=known.get(key);if(!old||JSON.stringify(old)!==JSON.stringify(row))additions.push(row);}if(!additions.length)return 0;const handle=await open(this.streamPath(symbol,frame),'a',0o600);try{await handle.writeFile(`${additions.map(row=>JSON.stringify(row)).join('\n')}\n`,'utf8');await handle.sync();}finally{await handle.close();}for(const row of additions)known.set(frame==='ticks'?(row.tickKey||`${row.epoch}:${row.quote}:0`):Number(row.epoch),row);return additions.length;}
  async requestHistoryPage(symbol,frame,end,count=5000){
    const payload=frame==='ticks'?{ticks_history:symbol,end:end??'latest',style:'ticks',count}:{ticks_history:symbol,end:end??'latest',style:'candles',granularity:Number(frame),count};
    const r=await this.request(payload,60000);
    if(frame==='ticks'){
      const times=r.history?.times,prices=r.history?.prices;if(!Array.isArray(times)||!Array.isArray(prices))return [];
      const seen=new Map();return times.map((epoch,i)=>{const e=Number(epoch),quote=Number(prices[i]),base=`${e}:${quote}`,ordinal=seen.get(base)||0;seen.set(base,ordinal+1);return {epoch:e,quote,tickKey:`${base}:${ordinal}`};}).filter(x=>Number.isSafeInteger(x.epoch)&&x.epoch>0&&Number.isFinite(x.quote)&&x.quote>0).sort((a,b)=>a.epoch-b.epoch);
    }
    return Array.isArray(r.candles)?r.candles.map(c=>({epoch:Number(c.epoch),open:Number(c.open),high:Number(c.high),low:Number(c.low),close:Number(c.close)})).filter(c=>Object.values(c).every(Number.isFinite)&&c.epoch>0).sort((a,b)=>a.epoch-b.epoch):[];
  }
  async ensureHistory(symbol,frame){
    const key=this.streamKey(symbol,frame),checkpoint=this.state.historyStreams[key]||{complete:false,cursor:null,gapCursor:null,gapTargetEpoch:null,pageCount:0,storedRows:0,oldestEpoch:null,newestEpoch:null};this.state.historyStreams[key]=checkpoint;
    let rows=await this.readStream(symbol,frame),known=new Map(rows.map(row=>[frame==='ticks'?(row.tickKey||`${row.epoch}:${row.quote}:0`):Number(row.epoch),row]));
    const storedNewest=rows.at(-1)?.epoch||0,storedOldest=rows[0]?.epoch||0;
    const gapMode=Boolean(checkpoint.complete&&storedNewest>0);
    const gapTarget=gapMode?Number(checkpoint.gapTargetEpoch||storedNewest):0;
    let end=gapMode?(checkpoint.gapCursor??null):(checkpoint.complete?null:checkpoint.cursor);
    if(gapMode&&checkpoint.gapCursor==null){checkpoint.gapTargetEpoch=gapTarget;checkpoint.gapCursor=null;}
    while(this.running){
      const page=(await this.requestHistoryPage(symbol,frame,end,5000)).sort((a,b)=>a.epoch-b.epoch);
      if(!page.length){if(gapMode){checkpoint.gapCursor=null;checkpoint.gapTargetEpoch=null;checkpoint.complete=true;}else{checkpoint.complete=true;checkpoint.cursor=null;}break;}
      const oldest=page[0].epoch,newest=page.at(-1).epoch,before=known.size;await this.appendStream(symbol,frame,page,known);
      checkpoint.pageCount=(Number(checkpoint.pageCount)||0)+1;checkpoint.storedRows=known.size;checkpoint.oldestEpoch=Math.min(...[storedOldest||oldest,oldest]);checkpoint.newestEpoch=Math.max(storedNewest,newest);checkpoint.lastPageAt=new Date().toISOString();
      if(gapMode){checkpoint.gapTargetEpoch=gapTarget;checkpoint.gapCursor=oldest-1;}else checkpoint.cursor=oldest-1;
      await this.persist();if(!this.running)return null;
      if(gapMode&&page.some(row=>Number(row.epoch)<=gapTarget)){checkpoint.gapCursor=null;checkpoint.gapTargetEpoch=null;checkpoint.complete=true;break;}
      if(!gapMode&&(oldest<=1||oldest===end||(known.size===before&&oldest===Number(checkpoint.cursor)+1))){checkpoint.complete=true;checkpoint.cursor=null;break;}
      if(!gapMode&&checkpoint.cursor<=0){checkpoint.complete=true;checkpoint.cursor=null;break;}
      end=gapMode?checkpoint.gapCursor:checkpoint.cursor;
    }
    if(!this.running)return null;rows=await this.readStream(symbol,frame);checkpoint.storedRows=rows.length;checkpoint.oldestEpoch=rows[0]?.epoch??null;checkpoint.newestEpoch=rows.at(-1)?.epoch??null;checkpoint.updatedAt=new Date().toISOString();await this.persist();return rows;
  }

  forexTasks(contracts){const tasks=[];for(const strategy of FOREX_STRATEGIES)for(const contract of contracts){const type=contract.type;const directions=['CALL','CALLE','HIGHER','ONETOUCH'].includes(type)?['RISE']:['PUT','PUTE','LOWER','NOTOUCH'].includes(type)?['FALL']:['RISE','FALL'];for(const direction of directions)for(const duration of [1,3,5,15])tasks.push({strategyId:strategy.id,contractType:type,direction,durationMinutes:duration,barrierMultiple:['HIGHER','LOWER','ONETOUCH','NOTOUCH'].includes(type)?0.5:null});}return tasks;}
  compactForexResult(result,throughEpoch){const testPath=this.summarizeOutcomePath(result.testOutcomes||[]);return {...result,testOutcomes:undefined,testPath,lastUpdatedEpoch:throughEpoch,incrementalChunks:0};}
  async researchForex(market){
    const [m1,m5,m15,rawContracts]=await Promise.all([this.ensureHistory(market.symbol,'60'),this.ensureHistory(market.symbol,'300'),this.ensureHistory(market.symbol,'900'),this.contracts(market.symbol)]);
    if(!this.running||!m1||!m5||!m15)throw new Error('RESEARCH_SESSION_STOPPED');
    const nowEpoch=Math.floor(Date.now()/1000),closedM1=m1.filter(row=>Number(row.epoch)+60<=nowEpoch-2),closedM5=m5.filter(row=>Number(row.epoch)+300<=nowEpoch-2),closedM15=m15.filter(row=>Number(row.epoch)+900<=nowEpoch-2);
    const contracts=normalizeAvailableForexContracts(rawContracts),data={m1:closedM1.length,m5:closedM5.length,m15:closedM15.length,latestEpoch:closedM1.at(-1)?.epoch||null,researchThroughUtc:closedM15.at(-1)?.epoch||null};
    if(closedM1.length<60||closedM5.length<60||closedM15.length<60)return {engine:'forex',symbol:market.symbol,name:market.name,data,status:'WAITING_FOR_HISTORY',reason:'Le scanner attend au moins 60 bougies clôturées sur M1, M5 et M15 avant de créer la base de recherche.',results:[],baseComplete:false,executionAuthorized:false};
    const fingerprint=this.researchFingerprint('forex',market.symbol,[closedM1,closedM5,closedM15],[...contracts.map(c=>c.type),...FOREX_STRATEGIES.map(strategy=>({strategy}))]),tasks=this.forexTasks(contracts),safeThroughEpoch=Math.max(0,Number(data.latestEpoch||0)-15*60);
    const summary=await this.loadResearchSummary('forex',market.symbol,fingerprint);await this.finalizeAppliedChunk('forex',market.symbol,fingerprint,summary);
    let baseProgress=null;
    if(summary.baseComplete&&!this.isValidResearchResultSet('forex',market.symbol,summary.results,tasks)){summary.baseComplete=false;summary.results=[];summary.processedThroughEpoch=null;summary.lastChunkKey=null;await this.saveResearchSummary(summary);baseProgress=await this.loadResearchProgress('forex',market.symbol,fingerprint,'base');await this.resetResearchProgress(baseProgress,tasks.length);}
    if(!summary.baseComplete){const progress=baseProgress||await this.loadResearchProgress('forex',market.symbol,fingerprint,'base');progress.total=tasks.length;progress.chunkKey='base';const validPrefix=Array.from({length:progress.nextIndex},(_,index)=>this.isValidResearchResult('forex',market.symbol,progress.results[index])&&this.researchTaskKey('forex',progress.results[index])===this.researchTaskKey('forex',tasks[index]||{})).every(Boolean);if(progress.nextIndex>tasks.length||!validPrefix)await this.resetResearchProgress(progress,tasks.length);
      for(let index=progress.nextIndex;index<tasks.length;index++){const task=tasks[index];this.state.currentResearchTask={engine:'forex',symbol:market.symbol,phase:'initial-full-history',completed:index,total:tasks.length,task};const result=runForexContractBacktest({m1:closedM1,m5:closedM5,m15:closedM15},{...task,barrierMultiple:0.5,pipSize:5,minimumTrainSignals:30,minimumTestSignals:30,includeTestOutcomes:true});progress.results[index]={...this.compactForexResult(result,data.latestEpoch),engine:'forex',symbol:market.symbol,strategyId:task.strategyId,contractType:task.contractType,direction:task.direction,durationMinutes:task.durationMinutes,durationUnit:'m',barrierMultiple:result.barrierMultiple??null};progress.nextIndex=index+1;await this.saveResearchProgress(progress,index);await this.persist();await this.yieldResearch();}
      progress.complete=true;progress.report={engine:'forex',symbol:market.symbol,name:market.name,data,availableContracts:contracts.map(c=>c.type),executionAuthorized:false};await this.saveResearchProgress(progress);summary.results=progress.results;summary.baseComplete=true;summary.processedThroughEpoch=safeThroughEpoch;await this.saveResearchSummary(summary);
    }
    if(safeThroughEpoch>Number(summary.processedThroughEpoch||0)){const from=Number(summary.processedThroughEpoch||0)+1,to=safeThroughEpoch,chunkKey=`delta_${from}_${to}`;const progress=await this.loadResearchProgress('forex',market.symbol,fingerprint,chunkKey);progress.total=tasks.length;progress.chunkKey=chunkKey;
      const warmupStart=from-900*60,deltaSeries={m1:closedM1.filter(row=>row.epoch>=warmupStart&&row.epoch<=to),m5:closedM5.filter(row=>row.epoch>=warmupStart&&row.epoch<=to),m15:closedM15.filter(row=>row.epoch>=warmupStart&&row.epoch<=to)};
      for(let index=progress.nextIndex;index<tasks.length;index++){const task=tasks[index];this.state.currentResearchTask={engine:'forex',symbol:market.symbol,phase:'new-data-only',fromEpoch:from,toEpoch:to,completed:index,total:tasks.length,task};const result=runForexContractBacktest(deltaSeries,{...task,barrierMultiple:0.5,pipSize:5,testStartEpoch:from,minimumTrainSignals:0,minimumTestSignals:0,includeTestOutcomes:true});progress.results[index]={...result,engine:'forex',symbol:market.symbol,strategyId:task.strategyId,contractType:task.contractType,direction:task.direction,durationMinutes:task.durationMinutes,durationUnit:'m',barrierMultiple:result.barrierMultiple??null,incrementalOnly:true,fromEpoch:from,toEpoch:to};progress.nextIndex=index+1;await this.saveResearchProgress(progress,index);await this.persist();await this.yieldResearch();}
      if(summary.lastChunkKey!==chunkKey){for(let index=0;index<tasks.length;index++)summary.results[index]=this.mergeResearchResult(summary.results[index],progress.results[index]||{testOutcomes:[]},to);summary.processedThroughEpoch=to;summary.lastChunkKey=chunkKey;await this.saveResearchSummary(summary);}
      progress.complete=true;progress.report={engine:'forex',symbol:market.symbol,name:market.name,data,availableContracts:contracts.map(c=>c.type),executionAuthorized:false};await this.saveResearchProgress(progress);
    }
    this.state.currentResearchTask=null;await this.persist();return {engine:'forex',symbol:market.symbol,name:market.name,data,availableContracts:contracts.map(c=>c.type),results:summary.results,expectedResults:tasks.length,expectedTasks:tasks,researchFingerprint:fingerprint,processedThroughEpoch:summary.processedThroughEpoch,baseComplete:summary.baseComplete,incrementalUpdate:true,executionAuthorized:false};
  }

  syntheticTasks(contracts,strategies,market){const tasks=[];for(const strategy of strategies)for(const contract of contracts){const semantic=contract.semanticType,isBarrier=['HIGHER','LOWER','ONETOUCH','NOTOUCH'].includes(semantic);const durations=isBarrier?syntheticContractDurationOptions(contract,[1,5,10,15],'m'):syntheticContractDurationOptions(contract,[1,2,3,4,5,6,7,8,9,10],'t');for(const durationOption of durations.filter(x=>syntheticWhitelistAllows(market.kind,semantic,x.unit,x.value))){const directions=semantic==='CALL'||semantic==='HIGHER'?['RISE']:semantic==='PUT'||semantic==='LOWER'?['FALL']:['RISE','FALL'];for(const direction of directions)tasks.push({strategyId:strategy.id,contractType:contract.apiType,semanticType:semantic,durationUnit:durationOption.unit,duration:durationOption.value,direction,barrierMultiple:isBarrier?2:undefined});}}return tasks;}
  compactSyntheticResult(result,throughEpoch){const testPath=this.summarizeOutcomePath(result.testOutcomes||[]);return {...result,testOutcomes:undefined,testPath,lastUpdatedEpoch:throughEpoch,incrementalChunks:0};}
  async researchSynthetic(market){
    const [ticks,rawContracts]=await Promise.all([this.ensureHistory(market.symbol,'ticks'),this.contracts(market.symbol)]);if(!this.running||!ticks)throw new Error('RESEARCH_SESSION_STOPPED');
    const contracts=listSyntheticContracts(rawContracts),strategies=SYNTHETIC_STRATEGIES.filter(s=>s.markets.includes(market.kind)),nowEpoch=Math.floor(Date.now()/1000),latestTickEpoch=Number(ticks.at(-1)?.epoch||0),safeTickEpoch=Math.min(nowEpoch-2,latestTickEpoch-15*60),closedTicks=ticks.filter(row=>Number(row.epoch)<=safeTickEpoch),data={ticks:closedTicks.length,latestEpoch:closedTicks.at(-1)?.epoch||null,researchThroughUtc:closedTicks.at(-1)?.epoch||null};
    if(closedTicks.length<100)return {engine:'synthetic',symbol:market.symbol,name:market.name,marketKind:market.kind,data,status:'WAITING_FOR_HISTORY',reason:'Le scanner attend au moins 100 ticks clôturés avant de créer la base Synthetic.',results:[],baseComplete:false,executionAuthorized:false};
    const fingerprint=this.researchFingerprint('synthetic',market.symbol,[closedTicks],[...contracts.map(c=>({type:c.apiType,semantic:c.semanticType,family:c.family,minDuration:c.minDuration,maxDuration:c.maxDuration})),...strategies.map(strategy=>({strategy}))]),tasks=this.syntheticTasks(contracts,strategies,market),summary=await this.loadResearchSummary('synthetic',market.symbol,fingerprint),safeThroughEpoch=Math.max(0,Number(data.latestEpoch||0));await this.finalizeAppliedChunk('synthetic',market.symbol,fingerprint,summary);
    let baseProgress=null;
    if(summary.baseComplete&&!this.isValidResearchResultSet('synthetic',market.symbol,summary.results,tasks)){summary.baseComplete=false;summary.results=[];summary.processedThroughEpoch=null;summary.lastChunkKey=null;await this.saveResearchSummary(summary);baseProgress=await this.loadResearchProgress('synthetic',market.symbol,fingerprint,'base');await this.resetResearchProgress(baseProgress,tasks.length);}
    if(!summary.baseComplete){const progress=baseProgress||await this.loadResearchProgress('synthetic',market.symbol,fingerprint,'base');progress.total=tasks.length;progress.chunkKey='base';const validPrefix=Array.from({length:progress.nextIndex},(_,index)=>this.isValidResearchResult('synthetic',market.symbol,progress.results[index])&&this.researchTaskKey('synthetic',progress.results[index])===this.researchTaskKey('synthetic',tasks[index]||{})).every(Boolean);if(progress.nextIndex>tasks.length||!validPrefix)await this.resetResearchProgress(progress,tasks.length);const signalByStrategy=new Map(strategies.map(strategy=>[strategy.id,evaluateSyntheticTickStrategy(strategy.id,closedTicks.slice(-1000),market.kind)]));
      for(let index=progress.nextIndex;index<tasks.length;index++){const task=tasks[index];this.state.currentResearchTask={engine:'synthetic',symbol:market.symbol,phase:'initial-full-history',completed:index,total:tasks.length,task};const result=runSyntheticContractResearch(closedTicks,{...task,marketKind:market.kind,minimumTrainSignals:30,minimumTestSignals:30,includeTestOutcomes:true});progress.results[index]={...this.compactSyntheticResult(result,data.latestEpoch),engine:'synthetic',symbol:market.symbol,strategyId:task.strategyId,contractType:task.contractType,semanticType:task.semanticType,direction:task.direction,duration:task.duration,durationUnit:task.durationUnit,barrierMultiple:task.barrierMultiple??null,signalStatus:signalByStrategy.get(task.strategyId)?.status};progress.nextIndex=index+1;await this.saveResearchProgress(progress,index);await this.persist();await this.yieldResearch();}
      progress.complete=true;progress.report={engine:'synthetic',symbol:market.symbol,name:market.name,data,availableContracts:contracts.map(c=>({type:c.apiType,semantic:c.semanticType,family:c.family,minDuration:c.minDuration,maxDuration:c.maxDuration})),executionAuthorized:false};await this.saveResearchProgress(progress);summary.results=progress.results;summary.baseComplete=true;summary.processedThroughEpoch=safeThroughEpoch;await this.saveResearchSummary(summary);
    }
    if(safeThroughEpoch>Number(summary.processedThroughEpoch||0)){const from=Number(summary.processedThroughEpoch||0)+1,to=safeThroughEpoch,chunkKey=`delta_${from}_${to}`;const progress=await this.loadResearchProgress('synthetic',market.symbol,fingerprint,chunkKey);progress.total=tasks.length;progress.chunkKey=chunkKey;const warmupRows=closedTicks.filter(row=>row.epoch<from).slice(-500),deltaRows=[...warmupRows,...closedTicks.filter(row=>row.epoch>=from&&row.epoch<=to)];
      for(let index=progress.nextIndex;index<tasks.length;index++){const task=tasks[index];this.state.currentResearchTask={engine:'synthetic',symbol:market.symbol,phase:'new-data-only',fromEpoch:from,toEpoch:to,completed:index,total:tasks.length,task};const result=runSyntheticContractResearch(deltaRows,{...task,marketKind:market.kind,testStartEpoch:from,minimumTrainSignals:0,minimumTestSignals:0,includeTestOutcomes:true});progress.results[index]={...result,engine:'synthetic',symbol:market.symbol,strategyId:task.strategyId,contractType:task.contractType,semanticType:task.semanticType,direction:task.direction,duration:task.duration,durationUnit:task.durationUnit,barrierMultiple:task.barrierMultiple??null,incrementalOnly:true,fromEpoch:from,toEpoch:to};progress.nextIndex=index+1;await this.saveResearchProgress(progress,index);await this.persist();await this.yieldResearch();}
      if(summary.lastChunkKey!==chunkKey){for(let index=0;index<tasks.length;index++)summary.results[index]=this.mergeResearchResult(summary.results[index],progress.results[index]||{testOutcomes:[]},to);summary.processedThroughEpoch=to;summary.lastChunkKey=chunkKey;await this.saveResearchSummary(summary);}
      progress.complete=true;progress.report={engine:'synthetic',symbol:market.symbol,name:market.name,data,availableContracts:contracts.map(c=>({type:c.apiType,semantic:c.semanticType,family:c.family,minDuration:c.minDuration,maxDuration:c.maxDuration})),executionAuthorized:false};await this.saveResearchProgress(progress);
    }
    this.state.currentResearchTask=null;await this.persist();return {engine:'synthetic',symbol:market.symbol,name:market.name,marketKind:market.kind,data,availableContracts:contracts.map(c=>({type:c.apiType,semantic:c.semanticType,family:c.family,minDuration:c.minDuration,maxDuration:c.maxDuration})),results:summary.results,expectedResults:tasks.length,expectedTasks:tasks,researchFingerprint:fingerprint,processedThroughEpoch:summary.processedThroughEpoch,baseComplete:summary.baseComplete,incrementalUpdate:true,executionAuthorized:false};
  }

}
