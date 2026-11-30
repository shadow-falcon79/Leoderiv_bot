import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
const app = await readFile(new URL('../public/app.js', import.meta.url), 'utf8');
const html = await readFile(new URL('../public/index.html', import.meta.url), 'utf8');

test('le Global cède la main seulement sur un état ready et des statistiques complètes', () => {
  assert.match(app, /status === 'ready'.*reportMarkets\.length === 6/s);
  assert.match(app, /market\.expectedResults>0/);
  assert.match(app, /validStats\(row\.train\)&&validStats\(row\.test\)/);
});

test('le BOT possède une fenêtre de surveillance et un arrêt de session visible', () => {
  assert.match(html, /id="botMonitorOverlay"/);
  assert.match(html, /id="botElapsed"/);
  assert.match(html, /id="botTradesDone"/);
  assert.match(html, /ARRÊTER LA SESSION/);
  assert.match(app, /RECHERCHE D’OPPORTUNITÉS EN COURS/);
  assert.match(app, /SESSION TERMINÉE/);
});

test('la fin du BOT relance uniquement le Global ; la fermeture du rapport rend la main au Global', () => {
  const start=app.indexOf('function finalizeTraderSession('), end=app.indexOf('async function restoreServerJournal',start);
  const finalize=app.slice(start,end);
  assert.match(finalize,/startGlobalResearchSession\(\)/);
  assert.doesNotMatch(finalize,/scanAllSixMarkets\(\)/);
  assert.match(app,/function closeReportOverlay\(\).*startGlobalResearchSession\(\)/);
});
