import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const [html, css, app, sw] = await Promise.all([
  readFile(new URL('../public/index.html', import.meta.url), 'utf8'),
  readFile(new URL('../public/style.css', import.meta.url), 'utf8'),
  readFile(new URL('../public/app.js', import.meta.url), 'utf8'),
  readFile(new URL('../public/service-worker.js', import.meta.url), 'utf8')
]);

test('le Scanner possède deux fenêtres indépendantes et accessibles', () => {
  assert.match(html, /id="scannerOverlay"[^>]*role="dialog"[^>]*aria-modal="true"/);
  assert.match(html, /id="reportOverlay"[^>]*role="dialog"[^>]*aria-modal="true"/);
  assert.match(html, /id="radarLog"/);
  assert.match(html, /id="reportMarkets"/);
});

test('le radar utilise une animation circulaire et des repères pour les six marchés', () => {
  assert.match(css, /@keyframes radarRotate/);
  assert.match(css, /\.radar-sweep/);
  for (const market of ['EUR/USD', 'USD/JPY', 'GBP/USD', 'Volatility 50', 'Volatility 100', 'Step Index']) {
    assert.ok(html.includes(`data-radar-market="${market}"`), `repère manquant: ${market}`);
  }
});

test('le parcours utilisateur expose un seul scan global sans sélecteur de moteur ni mode', () => {
  assert.match(app, /async function scanAllSixMarkets\(\)/);
  assert.match(app, /scanAllSixMarkets\(\);/);
  assert.match(html, /SCANNER LES 6 MARCHÉS/);
  assert.doesNotMatch(html, /data-engine=|data-mode=|id=\"autoBtn\"|id=\"autoActions\"/);
  assert.doesNotMatch(app, /runAutoController|autoBtn|autoActions/);
  assert.match(app, /scannerPrimaryRecommendation/);
});

test('le rapport global conserve les résultats Forex et Synthetic sans autorisation fictive', () => {
  assert.match(app, /function openReportOverlay\(\)/);
  assert.match(app, /scanSyntheticResults = \[\]; scanSyntheticRejections = \[\]/);
  assert.match(app, /scanResults = forexResults; scanRejections = forexRejected/);
  assert.match(app, /synthetic: \{accepted: synthResults.length, rejected: synthRejected.length, executionAuthorized: false\}/);
  assert.match(app, /Les recherches Synthetic restent expérimentales/);
  assert.match(app, /scanSyntheticResults/);
});

test('les identifiants HTML sont uniques et tous les accès DOM littéraux existent', () => {
  const ids = [...html.matchAll(/\bid="([^"]+)"/g)].map(match => match[1]);
  assert.equal(new Set(ids).size, ids.length, 'identifiant HTML dupliqué');
  const references = [...app.matchAll(/\$\(['"]([^'"]+)['"]\)/g)].map(match => match[1]);
  const missing = [...new Set(references)].filter(id => !ids.includes(id));
  assert.deepEqual(missing, []);
});

test('le cache PWA contient les icônes référencées par le manifeste', async () => {
  const { readFile } = await import('node:fs/promises');
  const manifest = JSON.parse(await readFile(new URL('../public/manifest.json', import.meta.url), 'utf8'));
  for (const icon of manifest.icons || []) assert.ok(sw.includes(`'${icon.src}'`), `icône non mise en cache : ${icon.src}`);
});


test('arrêt manuel annule les requêtes de scan, et X/retour ferment la fenêtre sans stopper', () => {
  assert.match(app, /function stopActiveScanner\(\)/);
  assert.match(app, /item\.scanRequest/);
  assert.match(app, /SCAN_STOPPED_BY_USER/);
  assert.match(app, /event\.key==='Escape'/);
  assert.match(app, /addEventListener\('popstate'/);
  assert.match(app, /Fenêtre fermée ; le scan continue/);
});

test('bouton de rapport reste verrouillé tant que les six données Global ne sont pas prêtes', () => {
  assert.match(html, /id="scanBtn" disabled/);
  assert.match(app, /globalResearchDataReady = status === 'ready' && reportMarkets\.length === 6/);
  assert.match(app, /DONNÉES GLOBAL EN COURS/);
  assert.match(app, /Données Global prêtes/);
});
