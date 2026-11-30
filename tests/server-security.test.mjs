import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { createServer } from 'node:net';

async function freePort() {
  const server = createServer();
  await new Promise((resolve, reject) => server.listen(0, '127.0.0.1', resolve).once('error', reject));
  const { port } = server.address();
  await new Promise(resolve => server.close(resolve));
  return port;
}

test('serveur local : health, protection CSRF et logout CLI', async t => {
  const port = await freePort();
  const child = spawn(process.execPath, ['server.mjs'], {
    cwd: new URL('..', import.meta.url),
    env: { ...process.env, PORT: String(port) },
    stdio: ['ignore', 'pipe', 'pipe']
  });
  let output = '';
  child.stdout.on('data', chunk => { output += chunk.toString(); });
  child.stderr.on('data', chunk => { output += chunk.toString(); });
  t.after(() => { if (!child.killed) child.kill('SIGTERM'); });

  const base = `http://127.0.0.1:${port}`;
  let health;
  for (let i = 0; i < 40; i++) {
    if (child.exitCode !== null) throw new Error(`serveur arrêté : ${output}`);
    try { health = await fetch(`${base}/health`); break; } catch { await new Promise(resolve => setTimeout(resolve, 100)); }
  }
  assert.ok(health, `serveur non démarré : ${output}`);
  assert.equal(health.status, 200);
  const body = await health.json();
  assert.equal(body.ok, true);
  assert.equal(body.phase, '1.9.30-quantitative-validation-strengthening');
  const lease = await fetch(`${base}/api/engine-coordination/acquire`, { method:'POST', headers:{'content-type':'application/json',origin:`http://localhost:${port}`}, body:JSON.stringify({owner:'manual'}) });
  assert.equal(lease.status,200);
  const leaseData=await lease.json();
  const duplicateLease=await fetch(`${base}/api/engine-coordination/acquire`, { method:'POST', headers:{'content-type':'application/json',origin:`http://localhost:${port}`}, body:JSON.stringify({owner:'manual'}) });
  assert.equal(duplicateLease.status,409);
  const globalBlocked=await fetch(`${base}/api/global-research-worker/start`, { method:'POST', headers:{'content-type':'application/json',origin:`http://localhost:${port}`}, body:'{}' });
  assert.equal(globalBlocked.status,409);
  const heartbeat=await fetch(`${base}/api/engine-coordination/heartbeat`, { method:'POST', headers:{'content-type':'application/json',origin:`http://localhost:${port}`}, body:JSON.stringify({token:leaseData.token}) });
  assert.equal(heartbeat.status,200);
  const release=await fetch(`${base}/api/engine-coordination/release`, { method:'POST', headers:{'content-type':'application/json',origin:`http://localhost:${port}`}, body:JSON.stringify({token:leaseData.token}) });
  assert.equal(release.status,200);
  const workerStatus = await fetch(`${base}/api/global-research-worker/status`);
  assert.equal(workerStatus.status, 200);
  const workerBody = await workerStatus.json();
  assert.equal(workerBody.worker.serverWorker, true);
  assert.equal(workerBody.worker.enabled, false, 'le worker reste arrêté tant que la PWA n’ouvre pas une session');
  assert.equal(workerBody.worker.accountRequired, false);
  assert.equal(workerBody.worker.executionAuthorized, false);
  const privateHistory = await fetch(`${base}/api/global-scanner/market-history?symbol=frxEURUSD&granularity=60`);
  assert.equal(privateHistory.status, 401);
  const privateResearchCache = await fetch(`${base}/api/global-scanner/research-cache?engine=forex&symbol=frxEURUSD`);
  assert.equal(privateResearchCache.status, 401);
  const crossSiteCacheWrite = await fetch(`${base}/api/global-scanner/research-cache`, { method: 'POST', headers: { 'content-type': 'application/json', origin: 'https://attacker.example' }, body: JSON.stringify({ engine:'forex', symbol:'frxEURUSD', configKey:'test', fingerprint:'a'.repeat(64), result:{} }) });
  assert.equal(crossSiteCacheWrite.status, 403);
  const crossSiteHistoryWrite = await fetch(`${base}/api/global-scanner/market-history`, { method: 'POST', headers: { 'content-type': 'application/json', origin: 'https://attacker.example' }, body: JSON.stringify({ symbol: 'frxEURUSD', granularity: '60', rows: [] }) });
  assert.equal(crossSiteHistoryWrite.status, 403);
  const home = await fetch(`${base}/`);
  assert.equal(home.status, 200);
  assert.match(await home.text(), /leoGoldx/);
  const app = await fetch(`${base}/app.js`);
  assert.equal(app.status, 200);
  assert.match(app.headers.get('content-type'), /javascript/);
  const traversal = await fetch(`${base}/..%2Fserver.mjs`);
  assert.ok([400, 403, 404].includes(traversal.status));

  const authStart = await fetch(`${base}/api/auth/start`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}' });
  assert.equal(authStart.status, 200);
  const authData = await authStart.json();
  const authUrl = new URL(authData.url);
  assert.equal(authUrl.origin, 'https://auth.deriv.com');
  assert.equal(authUrl.searchParams.get('response_type'), 'code');
  assert.equal(authUrl.searchParams.get('code_challenge_method'), 'S256');
  assert.ok(authUrl.searchParams.get('code_challenge'));
  assert.ok(authUrl.searchParams.get('state'));
  assert.equal(authUrl.searchParams.get('redirect_uri'), `http://localhost:${port}/callback`);

  const badJson = await fetch(`${base}/api/account/select`, { method: 'POST', headers: { 'content-type': 'application/json', origin: `http://localhost:${port}` }, body: '{' });
  assert.equal(badJson.status, 400);
  const badType = await fetch(`${base}/api/account/select`, { method: 'POST', headers: { 'content-type': 'text/plain', origin: `http://localhost:${port}` }, body: '{"accountId":"x"}' });
  assert.equal(badType.status, 400);
  const blocked = await fetch(`${base}/api/logout`, { method: 'POST', headers: { origin: 'https://evil.example', 'content-type': 'application/json' }, body: '{}' });
  assert.equal(blocked.status, 403);
  const allowed = await fetch(`${base}/api/logout`, { method: 'POST', headers: { 'content-type': 'application/json', origin: `http://localhost:${port}` }, body: '{}' });
  assert.equal(allowed.status, 200);
  const cli = await fetch(`${base}/api/logout`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}' });
  assert.equal(cli.status, 200);
});
