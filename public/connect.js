const $ = id => document.getElementById(id);
let accounts = [], chosen = null, ws = null, verified = false;

async function api(path, options = {}) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 12000);
  try {
    const response = await fetch(path, { ...options, signal: controller.signal, cache: 'no-store', headers: { 'content-type': 'application/json', ...(options.headers || {}) } });
    const raw = await response.text();
    let data = {}; try { data = raw ? JSON.parse(raw) : {}; } catch { data = { error: raw.slice(0, 240) || 'Réponse serveur illisible.' }; }
    if (!response.ok) throw new Error(data.error || data.message || `HTTP ${response.status}`);
    return data;
  } catch (error) {
    if (error.name === 'AbortError') throw new Error(`Délai dépassé : le serveur local ${location.origin} ne répond pas à ${path}. Vérifie que Termux affiche « Serveur démarré » et recharge la page.`);
    if (error instanceof TypeError) throw new Error(`Impossible de joindre le serveur local (${location.origin}). Vérifie que Termux fonctionne toujours, puis recharge la page.`);
    throw error;
  } finally { clearTimeout(timer); }
}
function accountId(account) { return String(account.account_id || account.id || account.loginid || account.accountId || ''); }
function accountKind(account) {
  const value = [account.account_type, account.type, account.landing_company_name, account.account_category, account.loginid].join(' ').toLowerCase();
  if (account.is_virtual === true || account.is_demo === true || value.includes('demo') || value.includes('virtual') || value.includes('vrtc')) return 'DEMO';
  if (account.is_virtual === false || account.is_demo === false || value.includes('real') || /\bcr\d+/i.test(value)) return 'RÉEL';
  return 'COMPTE';
}
function setMessage(message, type = 'normal') {
  $('message').textContent = message;
  $('message').dataset.state = type;
}
function closeSocket() {
  if (ws) { ws.onclose = null; ws.close(); ws = null; }
}
async function loadAccounts(preferredId = '') {
  const data = await api('/api/accounts');
  const list = Array.isArray(data) ? data : Array.isArray(data?.data) ? data.data : Array.isArray(data?.data?.accounts) ? data.data.accounts : Array.isArray(data?.accounts) ? data.accounts : [];
  accounts = list.filter(accountId).sort((a, b) => (accountKind(a) === 'DEMO' ? 0 : 1) - (accountKind(b) === 'DEMO' ? 0 : 1));
  const select = $('accounts');
  select.replaceChildren(new Option('Choisir Demo ou Réel…', ''));
  for (const account of accounts) {
    const option = new Option(`${accountKind(account)} · ${accountId(account)} · ${account.currency || ''}`, accountId(account));
    select.add(option);
  }
  select.disabled = accounts.length === 0;
  const demo = accounts.find(account => accountKind(account) === 'DEMO');
  select.value = preferredId || (demo ? accountId(demo) : '');
  select.dispatchEvent(new Event('change'));
  setMessage(accounts.length ? `${accounts.length} compte(s) reçu(s). Le compte Démo est proposé par défaut.` : 'Aucun compte Deriv disponible dans cette liste.', accounts.length ? 'success' : 'warning');
}

$('oauthBtn').addEventListener('click', async () => {
  $('oauthBtn').disabled = true;
  $('oauthBtn').textContent = 'Préparation de la connexion…';
  setMessage('ÉTAPE 1/2 · Contact du serveur local leoGoldX pour préparer OAuth…');
  try {
    const result = await api('/api/auth/start', { method: 'POST', body: '{}' });
    if (!result.url || !result.url.startsWith('https://auth.deriv.com/oauth2/auth?')) throw new Error('ÉTAPE 1 ÉCHOUÉE · Le serveur n’a pas produit une URL OAuth Deriv valide.');
    const parsed = new URL(result.url);
    if (parsed.searchParams.get('client_id') !== result.clientId && result.clientId) throw new Error('Le client ID préparé ne correspond pas à la configuration du serveur.');
    setMessage(`ÉTAPE 1/2 RÉUSSIE · URL Deriv préparée. Client ID : ${parsed.searchParams.get('client_id')} · Redirection : ${parsed.searchParams.get('redirect_uri')} · Permissions : ${parsed.searchParams.get('scope')}.
ÉTAPE 2/2 · Ouverture du site officiel Deriv…`, 'success');
    // Navigation du même onglet : le callback localhost doit revenir sur ce serveur Termux.
    window.location.href = result.url;
  } catch (error) {
    setMessage(`CONNEXION NON DÉMARRÉE · ${error.message}

Diagnostic : page ${location.href} · serveur ${location.origin} · Internet navigateur ${navigator.onLine ? 'connecté' : 'hors ligne'}. Aucun mot de passe ni token n’est demandé ici.`, 'error');
    $('oauthBtn').disabled = false;
    $('oauthBtn').textContent = 'Réessayer la connexion Deriv ↗';
  }
});

$('accounts').addEventListener('change', () => {
  chosen = accounts.find(account => accountId(account) === $('accounts').value) || null;
  $('chooseBtn').disabled = !chosen;
  $('testBtn').disabled = true;
  verified = false;
  closeSocket();
  if (chosen) {
    const kind = accountKind(chosen);
    $('accountNotice').textContent = kind === 'RÉEL'
      ? 'Compte Réel sélectionné : cette phase autorise uniquement la connexion et la lecture du solde. Aucun ordre ne sera envoyé.'
      : 'Compte Démo sélectionné : compte recommandé pour tous les essais de leoGoldx.';
  } else $('accountNotice').textContent = 'Le compte Démo sera proposé en premier lorsqu’il est disponible.';
});

$('chooseBtn').addEventListener('click', async () => {
  try {
    if (!chosen) return;
    $('chooseBtn').disabled = true;
    const result = await api('/api/account/select', { method: 'POST', body: JSON.stringify({ accountId: accountId(chosen) }) });
    chosen = result.selectedAccount;
    $('testBtn').disabled = false;
    setMessage(`Compte ${accountKind(chosen)} sélectionné. Valide maintenant le WebSocket et la lecture du solde.`, 'success');
  } catch (error) {
    setMessage(error.message, 'error');
  } finally { $('chooseBtn').disabled = !chosen; }
});

$('testBtn').addEventListener('click', async () => {
  if (!chosen) return;
  closeSocket();
  $('testBtn').disabled = true;
  $('chooseBtn').disabled = true;
  setMessage('Génération d’une clé de connexion temporaire Deriv…');
  try {
    const otp = await api('/api/account/otp', { method: 'POST', body: JSON.stringify({ accountId: accountId(chosen) }) });
    ws = new WebSocket(otp.url);
    const timeout = setTimeout(() => {
      if (!verified) { closeSocket(); setMessage('Délai dépassé : Deriv n’a pas confirmé le solde. Recommence la validation.', 'error'); $('testBtn').disabled = false; }
    }, 15000);
    ws.onopen = () => {
      setMessage('WebSocket sécurisé ouvert. Vérification du compte et lecture du solde…');
      ws.send(JSON.stringify({ balance: 1, subscribe: 1, req_id: 7001 }));
    };
    ws.onmessage = async event => {
      let message;
      try { message = JSON.parse(event.data); } catch { return; }
      if (message.error || message.msg_type === 'error' || message.errors?.length) {
        clearTimeout(timeout);
        const reason = message.error?.message || message.errors?.map(x => x?.message).filter(Boolean).join(' ; ') || message.message || 'Deriv a refusé la vérification du compte.';
        setMessage(reason, 'error');
        $('testBtn').disabled = false;
        $('chooseBtn').disabled = false;
        closeSocket();
        return;
      }
      if (message.msg_type !== 'balance' || !message.balance) return;
      const balance = message.balance;
      const returnedLogin = String(balance.loginid || balance.account_id || '');
      if (chosen.loginid && returnedLogin && returnedLogin !== String(chosen.loginid)) {
        clearTimeout(timeout);
        setMessage('Le compte retourné par Deriv ne correspond pas au compte choisi. Validation refusée.', 'error');
        $('testBtn').disabled = false;
        $('chooseBtn').disabled = false;
        closeSocket();
        return;
      }
      try {
        verified = true;
        clearTimeout(timeout);
        setMessage(`Deriv a confirmé le WebSocket et le solde · ${accountKind(chosen)} · ${Number(balance.balance).toFixed(2)} ${balance.currency || ''}. Le terminal réouvrira sa propre connexion authentifiée.`, 'success');
        $('returnLink').textContent = 'Retourner au terminal →';
        $('testBtn').textContent = 'Connexion validée';
        $('testBtn').disabled = true;
        $('chooseBtn').disabled = false;
      } catch (error) {
        clearTimeout(timeout);
        setMessage(error.message, 'error');
        $('testBtn').disabled = false;
        $('chooseBtn').disabled = false;
      }
    };
    ws.onerror = () => {
      clearTimeout(timeout);
      if (!verified) setMessage('Erreur WebSocket. Vérifie ta connexion Internet puis recommence.', 'error');
      $('testBtn').disabled = false;
      $('chooseBtn').disabled = false;
    };
    ws.onclose = () => {
      if (!verified) {
        clearTimeout(timeout);
        $('testBtn').disabled = false;
        $('chooseBtn').disabled = false;
      }
    };
  } catch (error) {
    setMessage(error.message, 'error');
    $('testBtn').disabled = false;
    $('chooseBtn').disabled = false;
  }
});

(async () => {
  try {
    setMessage('Diagnostic · vérification du serveur local…');
    const diagnostics = await api('/api/auth/diagnostics');
    $('connectionDiagnostics').textContent = diagnostics.server === 'ok'
      ? `Serveur local : opérationnel · Client OAuth configuré : ${diagnostics.appIdConfigured ? 'oui' : 'non'} · URL de retour : ${diagnostics.redirectUri} · Permissions : ${(diagnostics.scopes || []).join(', ')}.`
      : 'Le serveur local ne confirme pas sa configuration OAuth.';
    const status = await api('/api/status');
    if (status.authenticated) {
      await loadAccounts(status.selectedAccountId || '');
      if (status.selectedAccountId) {
        chosen = accounts.find(account => accountId(account) === status.selectedAccountId) || null;
        $('accounts').value = status.selectedAccountId;
        $('chooseBtn').disabled = !chosen;
        $('testBtn').disabled = !chosen;
        if (chosen) setMessage(`Compte ${accountKind(chosen)} sélectionné. Valide le WebSocket pour confirmer le solde Deriv.`, 'success');
      }
    }
  } catch (error) { if ($('connectionDiagnostics')) $('connectionDiagnostics').textContent = `Diagnostic impossible : ${error.message}`; setMessage(`SERVEUR LOCAL INJOIGNABLE · ${error.message}`, 'error'); }
  if (new URLSearchParams(location.search).has('connected')) setMessage('Authentification OAuth réussie. Choisis le compte Démo ou Réel.', 'success');
})();
