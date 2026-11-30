import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
const app = await readFile(new URL('../public/app.js', import.meta.url), 'utf8');

test('les transitions principales du Trader sont reliées au cycle réel', () => {
  for (const state of ['ARMED','WATCHING','SIGNAL','QUOTING','RISK_CHECK','BUYING','OPEN','SETTLED','UNCERTAIN','BLOCKED','STOPPED']) assert.match(app, new RegExp(`setTraderState\\('${state}'`));
});

test('un règlement termine la session, sans reprendre le même ticket ni relancer le scan manuel', () => {
  assert.doesNotMatch(app, /async function resumeAutoAfterContract\(/);
  const start = app.indexOf('function handleOpenContractMessage(message)');
  const end = app.indexOf('async function subscribeOpenContract', start);
  const settlement = app.slice(start, end);
  assert.match(settlement, /finalizeTraderSession\(finalReason\)/);
  assert.doesNotMatch(settlement, /resumeAutoAfterContract/);
  const finalizeStart = app.indexOf('function finalizeTraderSession(');
  const finalizeEnd = app.indexOf('async function restoreServerJournal', finalizeStart);
  const finalize = app.slice(finalizeStart, finalizeEnd);
  assert.match(finalize, /startGlobalResearchSession\(\)/);
  assert.doesNotMatch(finalize, /scanAllSixMarkets\(\)/);
});

test('le Trader refuse le double lancement et un état BLOCKED non réconcilié', () => {
  assert.match(app, /traderState === 'BLOCKED'/);
  assert.match(app, /botRunning \|\| executionInProgress/);
});
