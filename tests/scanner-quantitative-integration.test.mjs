import test from 'node:test';import assert from 'node:assert/strict';import {readFile} from 'node:fs/promises';
const app=await readFile(new URL('../public/app.js',import.meta.url),'utf8');const sw=await readFile(new URL('../public/service-worker.js',import.meta.url),'utf8');
test('Scanner Forex intègre diagnostics ATR/régime aux rapports et au journal',()=>{assert.match(app,/analyzeOhlcMarket\(m1\)/);assert.match(app,/ATR14 M5/);assert.match(app,/marketDiagnostics:x\.marketDiagnostics/);});
test('Scanner Synthetic rapporte qualité, régime et durées venues de contracts_for',()=>{assert.match(app,/analyzeSyntheticTickMarket\(tickRows\)/);assert.match(app,/availableContracts: contracts\.map/);assert.match(app,/syntheticContractDurationOptions/);assert.match(app,/volatilité \$\{m\.volatilityState\}/);});
test('nouveaux modules sont inclus dans le cache PWA renouvelé',()=>{assert.match(sw,/leogoldx-shell-v63/);for(const file of ['market-quantitative-report.js','global-research-evidence.js','journal-analytics.js','scanner-ranking.js','historical-ranking.js','deriv-execution-protocol.js','session-recommendation-rotation.js','session-risk-metrics.js','quantitative-validation.js','synthetic-contracts.js','synthetic-contract-selection.js'])assert.ok(sw.includes(file));});
test('journal client conserve une file locale et synchronise les événements',()=>{assert.match(app,/leoGoldX\.journal\.outbox\.v1/);assert.match(app,/flushJournalOutbox\(\)/);assert.match(app,/aggregateJournal\(response\.entries/);});
test('tous les modules importés par app.js existent et sont préchargés dans le cache PWA',async()=>{const {readdir,readFile}=await import('node:fs/promises');const files=new Set(await readdir(new URL('../public/',import.meta.url)));const source=await readFile(new URL('../public/app.js',import.meta.url),'utf8');const imports=[...source.matchAll(/from\s+['"]\.\/([^'"]+)['"]/g)].map(x=>x[1]);assert.ok(imports.length>=20);for(const file of imports){assert.ok(files.has(file),`module absent: ${file}`);assert.ok(sw.includes(`'/${file}'`),`module non mis en cache: ${file}`);}});

test('les propositions Forex sont évaluées sur les résultats walk-forward agrégés',async()=>{const {readFile}=await import('node:fs/promises');const app=await readFile(new URL('../public/app.js',import.meta.url),'utf8');assert.match(app,/evaluateForexProposalEconomics\(liveQuote, \{test:\{wins:walkForward\.aggregate\.wins,losses:walkForward\.aggregate\.losses\}\}/);assert.match(app,/evaluateForexProposalEconomics\(proposal, \{test:\{wins:liveWalkForward\.aggregate\.wins,losses:liveWalkForward\.aggregate\.losses\}\}/);});
test('Global Research Worker autonome côté serveur et scanner manuel conservé',async()=>{
  assert.match(app,/Recherche Global liée à la session PWA/);
  assert.match(app,/startGlobalScannerScheduler/);
  assert.match(app,/persistGlobalScannerSnapshot\(snapshot\)/);
  assert.match(app,/api\('\/api\/global-scanner\/snapshot'/);
  const server=await readFile(new URL('../server.mjs',import.meta.url),'utf8');
  const worker=await readFile(new URL('../lib/global-research-worker.mjs',import.meta.url),'utf8');
  assert.match(server,/api\/global-research-worker\/start/);
  assert.doesNotMatch(server,/await globalResearchWorker\.init\(\); await globalResearchWorker\.start\(\)/);
  assert.match(server,/api\/global-research-worker\/status/);
  assert.match(worker,/serverWorker:true/);
  assert.match(worker,/executionAuthorized:false/);
  assert.match(worker,/ticks_history/);
});
test('rapport affiche les quatre fenêtres historiques sans additionner les mêmes échantillons',()=>{
  assert.match(app,/daily:\s*date\.toISOString\(\)\.slice\(0,\s*10\)/);
  assert.match(app,/weekly:/);assert.match(app,/monthly:/);assert.match(app,/yearly:/);
  assert.match(app,/refreshGlobalHistoryPanel\(\)/);
  assert.match(app,/dernière preuve disponible/);
});
test('Global Scanner persiste les historiques bruts et reprend depuis les checkpoints après retour',()=>{
  assert.match(app,/readArchivedMarketHistory\(symbol, String\(granularity\), maxTotal\)/);
  assert.match(app,/stopBeforeEpoch:\s*checkpoint\?\.newestEpoch/);
  assert.match(app,/fetchAndArchiveSyntheticTicks\(item\.symbol\)/);
  assert.match(app,/api\('\/api\/global-scanner\/market-history'/);
  assert.doesNotMatch(app,/document\.addEventListener\('visibilitychange',[^;]*startGlobalScannerScheduler/);
  assert.match(sw,/leogoldx-shell-v63/);
});

test('recherche globale checkpoint chaque stratégie et réutilise les backtests de la même empreinte historique',()=>{
  assert.match(app,/researchDataFingerprint/);
  assert.match(app,/readResearchCache\('forex', item\.symbol, forexFingerprint\)/);
  assert.match(app,/readResearchCache\('synthetic', item\.symbol, syntheticFingerprint\)/);
  assert.match(app,/persistResearchCache\('forex'/);
  assert.match(app,/persistResearchCache\('synthetic'/);
  assert.match(app,/researchFingerprint/);
  assert.match(app,/completedUtcDayStart/);
  assert.match(app,/durations: \[1, 3, 5, 15\]/);
  assert.match(app,/\[1, 2, 3, 4, 5, 6, 7, 8, 9, 10\]/);
});
test('le rapport Global archive les configurations testées et déduplique une même preuve par empreinte',async()=>{
  assert.match(app,/strategyResearchArchive/);
  assert.match(app,/market\.strategyReports/);
  const { readFile } = await import('node:fs/promises');
  const store = await readFile(new URL('../lib/global-scanner-store.js', import.meta.url), 'utf8');
  assert.match(store,/stableEvidenceFingerprint\(item, key\)/);assert.match(store,/row\.evidenceIds\.has\(evidenceId\)/);
});

test('Forex fermé archive aussi les backtests Global au lieu de disparaître du rapport historique',()=>{
  assert.match(app,/strategyResearchArchive:strategyResearchArchive\.filter/);
  assert.match(app,/weekendResearchResults\.length/);
  assert.match(app,/forexSnapshotResults = \[\.\.\.grouped\.values\(\)\]/);
  assert.match(app,/completedUtcDayStart/);
});

test('panneau compact Global Research distinct du radar du scan manuel',async()=>{
  const html=await readFile(new URL('../public/index.html',import.meta.url),'utf8');
  const css=await readFile(new URL('../public/style.css',import.meta.url),'utf8');
  assert.match(html,/id="globalResearchPanel"/);
  assert.match(html,/id="globalRadar"/);
  assert.match(html,/id="globalWorkerLog"/);
  assert.ok(html.indexOf('globalResearchPanel') < html.indexOf('id="scanBtn"'));
  assert.match(css,/grid-template-columns:94px minmax\(0,1fr\)/);
  assert.match(app,/api\('\/api\/global-research-worker\/status'/);
  assert.match(app,/globalResearchStatusTimer = window\.setInterval\(refreshGlobalResearchStatus, 4000\)/);
  assert.match(app,/worker\.historyStreams/);
});

test('le Scanner de rapport récupère les résultats exacts du worker Global et les lie au ticket',async()=>{
  const evidence=await readFile(new URL('../public/global-research-evidence.js',import.meta.url),'utf8');
  const ranking=await readFile(new URL('../public/historical-ranking.js',import.meta.url),'utf8');
  assert.match(app,/api\('\/api\/global-research-worker\/status'/);
  assert.match(app,/attachGlobalResearchEvidence\(\{ report: globalReport, forexMarkets: forexResults, syntheticMarkets: synthResults/);
  assert.match(app,/isGlobalResearchEvidenceAdmissible\(candidate\.globalResearchEvidence\)/);
  assert.match(app,/globalEvidence\?\.test/);
  assert.match(evidence,/globalResearchEvidenceKey/);
  assert.match(evidence,/baseComplete/);
  assert.match(evidence,/backtest: evidence/);
  assert.match(ranking,/globalValid/);
  assert.match(ranking,/globalResearchNetUnits/);
});

test('le Bot et ses tickets de session revalident la preuve Global liée à la configuration',async()=>{
  const forexTicket=await readFile(new URL('../public/session-ticket.js',import.meta.url),'utf8');
  const syntheticTicket=await readFile(new URL('../public/synthetic-session-ticket.js',import.meta.url),'utf8');
  assert.match(app,/globalResearchEvidence: item\.globalResearchEvidence/);
  assert.match(app,/globalResearchFingerprint:chosen\.globalResearchEvidence/);
  assert.match(forexTicket,/GLOBAL_RESEARCH_EVIDENCE_REQUIRED/);
  assert.match(syntheticTicket,/GLOBAL_RESEARCH_EVIDENCE_REQUIRED/);
  assert.match(forexTicket,/GLOBAL_RESEARCH_TEST_FAILED/);
  assert.match(syntheticTicket,/GLOBAL_RESEARCH_TEST_FAILED/);
});
