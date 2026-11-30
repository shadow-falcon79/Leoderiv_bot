import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { GlobalResearchWorker } from '../lib/global-research-worker.mjs';

test('Global Research Worker conserve son état et reste sans autorité d’exécution', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'lgx-worker-'));
  const worker = new GlobalResearchWorker({ stateFile: join(dir, 'worker.json'), refreshMs: 60_000, logger: { error() {} } });
  try {
    await worker.init();
    assert.equal(worker.status().enabled, false, 'le serveur seul ne doit pas lancer le scanner');
    const started = await worker.start();
    assert.equal(started.enabled, true);
    assert.equal(worker.status().serverWorker, true);
    assert.equal(worker.status().accountRequired, false);
    assert.equal(worker.status().executionAuthorized, false);
    await worker.stop();
    const saved = JSON.parse(await readFile(join(dir, 'worker.json'), 'utf8'));
    assert.equal(saved.enabled, false);
    assert.equal(saved.status, 'paused');
    const restored = new GlobalResearchWorker({ stateFile: join(dir, 'worker.json') });
    await restored.init();
    assert.equal(restored.status().enabled, false);
  } finally { await rm(dir, { recursive: true, force: true }); }
});

test('Global Research télécharge les pages historiques et checkpoint chaque page', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'lgx-history-'));
  const worker = new GlobalResearchWorker({ stateFile: join(dir, 'worker.json'), logger: { error() {} } });
  try {
    await worker.init(); worker.running = true;
    const ends = [];
    worker.requestHistoryPage = async (_symbol, _frame, end) => {
      ends.push(end);
      if (end == null) return [{ epoch: 300, open: 1, high: 1, low: 1, close: 1 }, { epoch: 200, open: 1, high: 1, low: 1, close: 1 }];
      if (end === 199) return [{ epoch: 100, open: 1, high: 1, low: 1, close: 1 }];
      return [];
    };
    const rows = await worker.ensureHistory('frxEURUSD', '60');
    assert.deepEqual(rows.map(x => x.epoch), [100, 200, 300]);
    assert.deepEqual(ends, [null, 199, 99]);
    assert.equal(worker.state.historyStreams['frxEURUSD|60'].complete, true);
    assert.equal(worker.state.historyStreams['frxEURUSD|60'].pageCount, 2);
  } finally { await rm(dir, { recursive: true, force: true }); }
});

test('Global Research reprend le curseur après arrêt de session', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'lgx-resume-history-'));
  const worker = new GlobalResearchWorker({ stateFile: join(dir, 'worker.json'), logger: { error() {} } });
  try {
    await worker.init(); worker.running = true;
    worker.requestHistoryPage = async (_symbol, _frame, end) => {
      if (end == null) { worker.running = false; return [{ epoch: 500, open: 1, high: 1, low: 1, close: 1 }, { epoch: 400, open: 1, high: 1, low: 1, close: 1 }]; }
      return [];
    };
    assert.equal(await worker.ensureHistory('frxEURUSD', '60'), null);
    assert.equal(worker.state.historyStreams['frxEURUSD|60'].cursor, 399);
    worker.running = true;
    const seen = [];
    worker.requestHistoryPage = async (_symbol, _frame, end) => { seen.push(end); if (end === 399) return [{ epoch: 300, open: 1, high: 1, low: 1, close: 1 }]; return []; };
    const rows = await worker.ensureHistory('frxEURUSD', '60');
    assert.deepEqual(seen, [399, 299]);
    assert.deepEqual(rows.map(x => x.epoch), [300, 400, 500]);
    assert.equal(worker.state.historyStreams['frxEURUSD|60'].complete, true);
  } finally { await rm(dir, { recursive: true, force: true }); }
});

test('cache de recherche : les combinaisons terminées sont reprises sans recalcul après interruption', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'lgx-research-cache-'));
  const stateFile = join(dir, 'worker.json');
  const worker = new GlobalResearchWorker({ stateFile, logger: { error() {} } });
  try {
    await worker.init();
    const fingerprint = 'a'.repeat(64);
    const progress = await worker.loadResearchProgress('forex', 'frxEURUSD', fingerprint);
    progress.total = 3;
    progress.results[0] = { task: 'A', net: 1 }; progress.nextIndex = 1;
    await worker.saveResearchProgress(progress, 0);
    const restarted = new GlobalResearchWorker({ stateFile }); await restarted.init();
    const resumed = await restarted.loadResearchProgress('forex', 'frxEURUSD', fingerprint);
    assert.equal(resumed.nextIndex, 1);
    assert.deepEqual(resumed.results[0], { task: 'A', net: 1 });
    resumed.results[1] = { task: 'B', net: 2 }; resumed.nextIndex = 2;
    await restarted.saveResearchProgress(resumed, 1);
    resumed.results[2] = { task: 'C', net: 3 }; resumed.nextIndex = 3; await restarted.saveResearchProgress(resumed, 2);
    resumed.complete = true; resumed.report = { engine: 'forex', symbol: 'frxEURUSD', results: resumed.results, executionAuthorized: false };
    await restarted.saveResearchProgress(resumed);
    const complete = await restarted.loadResearchProgress('forex', 'frxEURUSD', fingerprint);
    assert.equal(complete.complete, true);
    assert.equal(complete.report.results.length, 3);
    assert.equal(complete.report.results[2].task, 'C');
  } finally { await rm(dir, { recursive: true, force: true }); }
});

test('empreinte de configuration reste stable lorsque de nouvelles données arrivent', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'lgx-fingerprint-'));
  const worker = new GlobalResearchWorker({ stateFile: join(dir, 'worker.json'), logger: { error() {} } });
  try {
    await worker.init();
    const now = Math.floor(Date.now() / 1000), dayStart = Math.floor(now / 86400) * 86400;
    const history = [{ epoch: dayStart - 86400, quote: 100 }];
    const sameDay = [...history, { epoch: dayStart + 30, quote: 101 }];
    assert.equal(worker.researchFingerprint('synthetic', 'R_50', [history], []), worker.researchFingerprint('synthetic', 'R_50', [sameDay], []));
    const nextDay = [...history, { epoch: dayStart + 86400, quote: 102 }];
    assert.equal(worker.researchFingerprint('synthetic', 'R_50', [history], []), worker.researchFingerprint('synthetic', 'R_50', [nextDay], []));
    assert.notEqual(worker.researchCachePath('synthetic', 'R_50', 'delta_1_2'), worker.researchCachePath('synthetic', 'R_50', 'delta_2_3'));
    const path = worker.summarizeOutcomePath(['WIN','LOSS','LOSS','WIN']);
    assert.deepEqual({signals:path.signals,wins:path.wins,losses:path.losses,netUnits:path.netUnits,maxDrawdown:path.maxDrawdown},{signals:4,wins:2,losses:2,netUnits:0,maxDrawdown:2});
    const merged = worker.mergeResearchResult({test:{signals:2,wins:2,losses:0,netUnits:2},testPath:worker.summarizeOutcomePath(['WIN','WIN'])},{testOutcomes:['LOSS','LOSS']},100);
    assert.equal(merged.test.signals,4); assert.equal(merged.test.netUnits,0); assert.equal(merged.test.maxDrawdownUnits,2); assert.equal(merged.lastUpdatedEpoch,100);
  } finally { await rm(dir, { recursive: true, force: true }); }
});

test('historique Synthetic conserve plusieurs ticks distincts à la même seconde', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'lgx-tick-duplicates-'));
  const worker = new GlobalResearchWorker({ stateFile: join(dir, 'worker.json'), logger: { error() {} } });
  try {
    await worker.init(); worker.running = true;
    worker.requestHistoryPage = async (_symbol, _frame, end) => end == null
      ? [{ epoch: 100, quote: 1.01, tickKey: '100:1.01:0' }, { epoch: 100, quote: 1.01, tickKey: '100:1.01:1' }, { epoch: 100, quote: 1.02, tickKey: '100:1.02:0' }]
      : [];
    const rows = await worker.ensureHistory('R_50', 'ticks');
    assert.equal(rows.length, 3);
    assert.equal(new Set(rows.map(row => row.tickKey)).size, 3);
  } finally { await rm(dir, { recursive: true, force: true }); }
});

test('rattrapage après interruption d’une mise à jour reprend le curseur du gap, pas le dernier page', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'lgx-gap-resume-'));
  const stateFile = join(dir, 'worker.json');
  const worker = new GlobalResearchWorker({ stateFile, logger: { error() {} } });
  try {
    await worker.init(); worker.running = true;
    const stream = [{epoch:100,open:1,high:1,low:1,close:1},{epoch:200,open:1,high:1,low:1,close:1},{epoch:300,open:1,high:1,low:1,close:1}];
    await worker.appendStream('frxEURUSD','60',stream,new Map());
    worker.state.historyStreams['frxEURUSD|60']={complete:true,cursor:null,gapCursor:null,gapTargetEpoch:null,pageCount:1,storedRows:3};
    worker.requestHistoryPage=async(_s,_f,end)=>{assert.equal(end,null);worker.running=false;return [{epoch:500,open:1,high:1,low:1,close:1},{epoch:400,open:1,high:1,low:1,close:1}];};
    assert.equal(await worker.ensureHistory('frxEURUSD','60'),null);
    assert.equal(worker.state.historyStreams['frxEURUSD|60'].gapCursor,399);
    await worker.persist();
    const resumed=new GlobalResearchWorker({stateFile,logger:{error(){}}});await resumed.init();resumed.running=true;
    const ends=[];resumed.requestHistoryPage=async(_s,_f,end)=>{ends.push(end);if(end===399)return [{epoch:300,open:1,high:1,low:1,close:1},{epoch:200,open:1,high:1,low:1,close:1}];return [];};
    const rows=await resumed.ensureHistory('frxEURUSD','60');
    assert.deepEqual(ends,[399]);assert.deepEqual(rows.map(x=>x.epoch),[100,200,300,400,500]);
    assert.equal(resumed.state.historyStreams['frxEURUSD|60'].gapCursor,null);
  } finally { await rm(dir,{recursive:true,force:true}); }
});

test('recherche Forex calcule la base complète une fois puis seulement le delta et ne double pas le delta', async () => {
  const dir=await mkdtemp(join(tmpdir(),'lgx-forex-incremental-')),stateFile=join(dir,'worker.json');
  const worker=new GlobalResearchWorker({stateFile,logger:{error(){}}});
  try {
    await worker.init();worker.running=true;worker.yieldResearch=async()=>{};worker.contracts=async()=>[{contract_type:'PUT'}];
    const dayStart=Math.floor(Date.now()/86400000)*86400;let end=dayStart-3600;
    const build=(count,step)=>Array.from({length:count},(_,i)=>{const epoch=end-(count-1-i)*step,close=1.1+Math.sin(i/9)*0.001+i*0.000001;return {epoch,open:close,high:close+0.0002,low:close-0.0002,close};});
    let m1=build(1200,60),m5=build(240,300),m15=build(80,900);worker.ensureHistory=async(_s,frame)=>frame==='60'?m1:frame==='300'?m5:m15;
    let report=await worker.researchForex({symbol:'frxEURUSD',name:'EUR/USD'});assert.equal(report.baseComplete,true);assert.equal(report.results[0].incrementalChunks,0);const firstThrough=report.processedThroughEpoch;
    end=dayStart-1800;m1=build(1230,60);m5=build(246,300);m15=build(82,900);
    report=await worker.researchForex({symbol:'frxEURUSD',name:'EUR/USD'});assert.ok(report.processedThroughEpoch>firstThrough);assert.equal(report.results[0].incrementalChunks,1);
    const afterDelta=report.results[0].test.signals;
    report=await worker.researchForex({symbol:'frxEURUSD',name:'EUR/USD'});assert.equal(report.results[0].incrementalChunks,1);assert.equal(report.results[0].test.signals,afterDelta);
  } finally { await rm(dir,{recursive:true,force:true}); }
});

test('watchdog serveur arrête la recherche après perte de session PWA', async () => {
  const dir=await mkdtemp(join(tmpdir(),'lgx-session-lease-'));
  const worker=new GlobalResearchWorker({stateFile:join(dir,'worker.json'),sessionLeaseMs:1000,logger:{error(){}}});
  try {
    await worker.init();worker.schedule=()=>{};await worker.start();worker.state.lastClientHeartbeatAt=Date.now()-5000;await worker.persist();
    await new Promise(resolve=>setTimeout(resolve,1200));
    assert.equal(worker.running,false);assert.equal(worker.status().enabled,false);assert.equal(worker.status().status,'paused');
  } finally { await worker.stop();await rm(dir,{recursive:true,force:true}); }
});

test('recherche Synthetic calcule la base complète puis met à jour uniquement les nouveaux ticks', async () => {
  const dir=await mkdtemp(join(tmpdir(),'lgx-synthetic-incremental-')),stateFile=join(dir,'worker.json');
  const worker=new GlobalResearchWorker({stateFile,logger:{error(){}}});
  try {
    await worker.init();worker.running=true;worker.yieldResearch=async()=>{};worker.contracts=async()=>[{contract_type:'CALL',contract_display:'Rise',min_contract_duration:'1t',max_contract_duration:'10t'}];
    const dayStart=Math.floor(Date.now()/86400000)*86400;let end=dayStart-3600;
    const build=count=>Array.from({length:count},(_,i)=>{const epoch=end-count+i;return {epoch,quote:100+Math.sin(i/5)*2+i*0.0001,tickKey:`${epoch}:q`};});
    let ticks=build(2500);worker.ensureHistory=async()=>ticks;
    let report=await worker.researchSynthetic({symbol:'R_50',name:'Step Index',kind:'STEP'});assert.equal(report.baseComplete,true);assert.equal(report.results[0].incrementalChunks,0);const firstThrough=report.processedThroughEpoch;
    end=dayStart-1800;ticks=build(4200);
    report=await worker.researchSynthetic({symbol:'R_50',name:'Step Index',kind:'STEP'});assert.ok(report.processedThroughEpoch>firstThrough);assert.equal(report.results[0].incrementalChunks,1);const signals=report.results[0].test.signals;
    report=await worker.researchSynthetic({symbol:'R_50',name:'Step Index',kind:'STEP'});assert.equal(report.results[0].incrementalChunks,1);assert.equal(report.results[0].test.signals,signals);
  } finally { await rm(dir,{recursive:true,force:true}); }
});


test('agrégation cumulative Global combine les outcomes TEST et calcule le drawdown du chemin total', async () => {
  const dir=await mkdtemp(join(tmpdir(),'lgx-cumulative-path-'));
  const worker=new GlobalResearchWorker({stateFile:join(dir,'worker.json'),logger:{error(){}}});
  try {
    await worker.init();
    const basePath=worker.summarizeOutcomePath(['WIN','WIN','LOSS']);
    const base={status:'RESEARCH_RESULT',baseStatus:'RESEARCH_RESULT',test:{signals:3,wins:2,losses:1,winRate:2/3,netUnits:1},testPath:basePath,incrementalChunks:0};
    const merged=worker.mergeResearchResult(base,{testOutcomes:['LOSS','WIN','LOSS']},200);
    assert.equal(merged.test.signals,6);assert.equal(merged.test.wins,3);assert.equal(merged.test.losses,3);
    assert.equal(merged.test.netUnits,0);assert.equal(merged.test.maxDrawdownUnits,2);
    assert.equal(merged.incrementalChunks,1);assert.equal(merged.status,'INCREMENTAL_AGGREGATE');
    assert.equal(merged.testOutcomes,undefined);
  } finally { await rm(dir,{recursive:true,force:true}); }
});

test('un cycle Global complet valide les six marchés puis libère la main au Scanner manuel', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'lgx-global-handoff-'));
  const worker = new GlobalResearchWorker({ stateFile: join(dir, 'worker.json'), logger: { error() {} } });
  try {
    await worker.init();
    worker.running = true;
    worker.connect = async () => {};
    worker.request = async () => ({ active_symbols: [
      { symbol: 'R_50', display_name: 'Volatility 50 Index' },
      { symbol: 'R_100', display_name: 'Volatility 100 Index' },
      { symbol: 'STP', display_name: 'Step Index' }
    ] });
    worker.schedule = () => { throw new Error('Un cycle complet ne doit pas programmer un autre cycle avant la main manuelle.'); };
    const valid = (engine, symbol, name) => ({ engine, symbol, name, baseComplete: true, researchFingerprint: 'a'.repeat(64), expectedResults: 1, results: [{ engine, symbol, strategyId:'TEST_STRATEGY', contractType:'CALL', direction:'RISE', durationMinutes:1, duration:1, durationUnit:'t', status: 'RESEARCH_RESULT', train: { signals: 2, wins: 2, losses: 0, netUnits: 2 }, test: { signals: 2, wins: 2, losses: 0, netUnits: 2 } }], executionAuthorized: false });
    worker.researchForex = async market => valid('forex', market.symbol, market.name);
    worker.researchSynthetic = async market => valid('synthetic', market.symbol, market.name);
    await worker.runCycle();
    assert.equal(worker.status().status, 'ready');
    assert.equal(worker.status().running, false);
    assert.equal(worker.status().busy, false);
    assert.equal(worker.status().cycle, 1);
    assert.equal(worker.status().lastReport.markets.length, 6);
    assert.equal(worker.status().lastReport.status, 'COMPLETED');
  } finally { await rm(dir, { recursive: true, force: true }); }
});

test('un marché incomplet ne valide pas le cycle Global et les cinq autres ne sont pas recalculés à la reprise', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'lgx-global-partial-'));
  const worker = new GlobalResearchWorker({ stateFile: join(dir, 'worker.json'), logger: { error() {} } });
  try {
    await worker.init(); worker.running = true;
    worker.connect = async () => {};
    worker.request = async () => ({ active_symbols: [
      { symbol: 'R_50', display_name: 'Volatility 50 Index' },
      { symbol: 'R_100', display_name: 'Volatility 100 Index' },
      { symbol: 'STP', display_name: 'Step Index' }
    ] });
    let scheduleCount = 0; worker.schedule = () => { scheduleCount++; };
    const valid = (engine, symbol, name) => ({ engine, symbol, name, baseComplete: true, researchFingerprint: 'b'.repeat(64), expectedResults: 1, results: [{ engine, symbol, strategyId:'TEST_STRATEGY', contractType:'CALL', direction:'RISE', durationMinutes:1, duration:1, durationUnit:'t', status: 'RESEARCH_RESULT', train: { signals: 2, wins: 2, losses: 0, netUnits: 2 }, test: { signals: 2, wins: 2, losses: 0, netUnits: 2 } }] });
    let eurCalls = 0, otherForexCalls = 0, syntheticCalls = 0;
    worker.researchForex = async market => {
      if (market.symbol === 'frxEURUSD') { eurCalls++; return eurCalls === 1 ? { engine:'forex',symbol:market.symbol,name:market.name,baseComplete:false,expectedResults:0,results:[],status:'WAITING_FOR_HISTORY',reason:'historique insuffisant' } : valid('forex',market.symbol,market.name); }
      otherForexCalls++; return valid('forex',market.symbol,market.name);
    };
    worker.researchSynthetic = async market => { syntheticCalls++; return valid('synthetic',market.symbol,market.name); };
    await worker.runCycle();
    assert.equal(worker.status().status, 'partial');
    assert.equal(worker.status().running, true);
    assert.equal(worker.status().cycle, 0);
    assert.equal(worker.state.completedMarkets.length, 5);
    assert.equal(scheduleCount, 1);
    await worker.runCycle();
    assert.equal(worker.status().status, 'ready');
    assert.equal(worker.status().cycle, 1);
    assert.equal(eurCalls, 2);
    assert.equal(otherForexCalls, 2);
    assert.equal(syntheticCalls, 3);
    assert.equal(worker.status().lastReport.markets.length, 6);
    assert.equal(worker.status().lastReport.warnings.length, 0);
  } finally { await rm(dir, { recursive: true, force: true }); }
});


test('le Global refuse une statistique incohérente ou une liste de résultats creuse', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'lgx-global-quality-'));
  const worker = new GlobalResearchWorker({ stateFile: join(dir, 'worker.json'), logger: { error() {} } });
  try {
    await worker.init();
    const base = { engine:'forex', symbol:'frxEURUSD', baseComplete:true, researchFingerprint:'c'.repeat(64), expectedResults:1, results:[{engine:'forex',symbol:'frxEURUSD',strategyId:'TEST_STRATEGY',contractType:'CALL',direction:'RISE',durationMinutes:1,status:'RESEARCH_RESULT',train:{signals:2,wins:2,losses:0,netUnits:2},test:{signals:2,wins:1,losses:1,netUnits:0}}] };
    assert.equal(worker.isCompleteMarketRow(base), true);
    assert.equal(worker.isCompleteMarketRow({...base,results:[{...base.results[0],test:{signals:2,wins:2,losses:0,netUnits:-2}}]}), false);
    const sparse = new Array(1);
    assert.equal(worker.isCompleteMarketRow({...base,results:sparse}), false);
    assert.equal(worker.isCompleteMarketRow({...base,expectedResults:2}), false);
  } finally { await rm(dir, { recursive:true, force:true }); }
});


test('matrice Global exacte : refuse doublons, tâche manquante et configuration étrangère', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'lgx-global-matrix-'));
  const worker = new GlobalResearchWorker({ stateFile: join(dir, 'worker.json'), logger: { error() {} } });
  try {
    await worker.init();
    const tasks = [
      { strategyId:'S1', contractType:'CALL', direction:'RISE', durationMinutes:1, barrierMultiple:null },
      { strategyId:'S1', contractType:'PUT', direction:'FALL', durationMinutes:1, barrierMultiple:null }
    ];
    const result = task => ({ ...task, engine:'forex', symbol:'frxEURUSD', status:'RESEARCH_RESULT', train:{signals:10,wins:6,losses:4,netUnits:2,winRate:.6}, test:{signals:10,wins:6,losses:4,netUnits:2,winRate:.6} });
    const valid = tasks.map(result);
    assert.equal(worker.isValidResearchResultSet('forex','frxEURUSD',valid,tasks),true);
    assert.equal(worker.isValidResearchResultSet('forex','frxEURUSD',[valid[0],valid[0]],tasks),false);
    assert.equal(worker.isValidResearchResultSet('forex','frxEURUSD',[valid[0],result({...tasks[1],contractType:'ONETOUCH',barrierMultiple:.5})],tasks),false);
    assert.equal(worker.isValidResearchResultSet('forex','frxEURUSD',new Array(2),tasks),false);
  } finally { await rm(dir,{recursive:true,force:true}); }
});
