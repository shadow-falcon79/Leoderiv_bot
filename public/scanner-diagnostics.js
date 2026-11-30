// Diagnostic d'entonnoir du Scanner : dit à quelle étape chaque stratégie / contrat s'arrête.
// Purement informatif : ne modifie jamais un seuil ni une décision.
export const SCAN_STAGE_ORDER = ['SAMPLE', 'NO_TRAIN_TEST', 'WALK_FORWARD', 'BARRIER', 'PROPOSAL', 'ECONOMICS', 'RECOMMENDATION', 'ACCEPTED'];
export const SCAN_STAGE_LABELS = {
  SAMPLE: 'historique trop court : moins de 30 décisions TRAIN ou TEST',
  NO_TRAIN_TEST: 'espérance négative sur TRAIN ou TEST',
  WALK_FORWARD: 'walk-forward non validé',
  BARRIER: 'barrière relative impossible',
  PROPOSAL: 'proposition Deriv absente, périmée ou refusée',
  ECONOMICS: 'payout / espérance insuffisants',
  RECOMMENDATION: 'recommandation refusée par les contrôles finaux',
  ACCEPTED: 'admissible'
};

export function classifySyntheticRow(row) {
  if (row?.economics?.approved === true) return 'ACCEPTED';
  if (row?.economics) return 'ECONOMICS';
  if (row?.walkForward?.validated !== true) {
    return row?.walkForward?.status === 'NOT_RUN_SINGLE_SPLIT_FAILED' ? 'NO_TRAIN_TEST' : 'WALK_FORWARD';
  }
  return /barri/i.test(String(row?.proposalReason || '')) ? 'BARRIER' : 'PROPOSAL';
}

export function summarizeScanStages(outcomes) {
  const list = (Array.isArray(outcomes) ? outcomes : []).map(x => (typeof x === 'string' ? x : x?.stage)).filter(stage => SCAN_STAGE_ORDER.includes(stage));
  const counts = Object.fromEntries(SCAN_STAGE_ORDER.map(stage => [stage, 0]));
  for (const stage of list) counts[stage]++;
  const total = list.length;
  if (!total) return { total: 0, counts, furthestStage: null, text: 'Aucune configuration évaluée.' };
  const furthestStage = [...SCAN_STAGE_ORDER].reverse().find(stage => counts[stage] > 0);
  const parts = SCAN_STAGE_ORDER.filter(stage => counts[stage] > 0).map(stage => `${counts[stage]} × ${SCAN_STAGE_LABELS[stage]}`);
  return { total, counts, furthestStage, text: `Entonnoir (${total} évaluées) : ${parts.join(' ; ')}. Étape la plus avancée : ${SCAN_STAGE_LABELS[furthestStage]}.` };
}

const ENTRY_LABELS = {
  REJECTED_TRAIN_SAMPLE: 'échantillon TRAIN insuffisant', REJECTED_TEST_SAMPLE: 'échantillon TEST insuffisant',
  REJECTED_TRAIN_NET: 'espérance TRAIN négative', REJECTED_TEST_NET: 'espérance TEST négative', SINGLE_SPLIT_PASS: 'TRAIN/TEST validés'
};

export function classifyJournalStage(entries) {
  const available = (Array.isArray(entries) ? entries : []).filter(entry => entry?.available);
  if (!available.length) return 'NO_TRAIN_TEST';
  const sampleLimited = available.filter(entry => /SAMPLE$/.test(String(entry.status || ''))).length;
  return sampleLimited * 2 >= available.length ? 'SAMPLE' : 'NO_TRAIN_TEST';
}

export function buildForexEvidence(sizes = {}, journals = [], minimum = 30) {
  const lines = [`Données analysées : M1 ${sizes.m1 ?? 0} · M5 ${sizes.m5 ?? 0} · M15 ${sizes.m15 ?? 0} bougies clôturées.`];
  for (const journal of Array.isArray(journals) ? journals : []) {
    const available = (journal?.entries || []).filter(entry => entry?.available);
    const name = journal?.strategyName || 'Stratégie';
    if (!available.length) { lines.push(`${name} — aucun contrat disponible pour ce marché.`); continue; }
    const depth = entry => Math.min(Number(entry.trainSignals) || 0, minimum) + Math.min(Number(entry.testSignals) || 0, minimum);
    const best = [...available].sort((a, b) => depth(b) - depth(a) || (Number(b.trainNet) || 0) - (Number(a.trainNet) || 0))[0];
    const label = ENTRY_LABELS[best.status] || String(best.reason || best.status || 'refusé');
    const walk = journal.walkForwardStatus && !String(journal.walkForwardStatus).startsWith('non exécuté') ? ` · walk-forward ${journal.walkForwardStatus}` : '';
    lines.push(`${name} — meilleur contrat ${best.contractType} : ${label} (TRAIN ${best.trainSignals ?? 0}/${minimum} · TEST ${best.testSignals ?? 0}/${minimum} · net ${best.trainNet ?? 0}/${best.testNet ?? 0})${walk}.`);
  }
  return lines;
}
