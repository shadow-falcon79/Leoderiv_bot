# LeoGoldX 1.9.13 — Audit et correctifs des Scanners Forex + Synthetic

## Bug 1 — Synthetic : « Délai dépassé pour ticks_history »
Deriv répond `msg_type: "history"` à `ticks_history` (style ticks). Le Scanner attendait `"ticks_history"` : réponse jamais reconnue, timeout de 45 s par marché (scan de 159 s ≈ 3 × 45 s).
Correctif : `app.js` attend `'history'` ; le routeur accepte l'alias. Les autres types attendus (active_symbols, contracts_for, time, candles, proposal, buy, tick) ont été audités : corrects.

## Bug 2 — Synthetic : Fall classé comme Rise
Avec la catégorie réelle Deriv « Up/Down » (commune à Rise, Fall, Higher, Lower), `resolveSyntheticContract` classait PUT « Fall » en RISE_FALL/CALL : direction inversée dans la recherche et les propositions.
Correctif : le nom du contrat est lu seul, le type API (CALL = haut, PUT = bas) fait foi, et un libellé contradictoire avec le type API est refusé. Le module Forex raisonne sur le type API et n'était pas touché.

## Amélioration — diagnostic d'entonnoir (Forex et Synthetic)
Le refus Forex disait seulement « aucune combinaison ne passe ». Il ajoute désormais l'entonnoir : combien de stratégies/contrats s'arrêtent à chaque étape (TRAIN/TEST, walk-forward, barrière, proposition, économie, recommandation). Même chose par marché Synthetic dans le rapport et le journal. Purement informatif : aucun seuil ni règle de décision modifié.

## Vérification
- `npm run check` : 209 tests réussis, 0 échec (dont 3 fichiers de tests ajoutés).
- Pipeline Synthetic exécuté en Node sur 5 000 ticks simulés au format contracts_for réaliste : aucune exception, entonnoir cohérent. Une marche aléatoire n'est validée par aucune stratégie (comportement attendu).
- Non testé contre Deriv en direct (pas de réseau dans l'environnement de développement).

## Fichiers
`public/app.js`, `public/synthetic-contracts.js`, `public/scanner-diagnostics.js` (nouveau), `public/service-worker.js` (cache v47), tests, version 1.9.13.
