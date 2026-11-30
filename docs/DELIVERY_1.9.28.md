# leoGoldX 1.9.28 — Agrégation quantitative cumulative et règlements uniques

## Base et vérification du livrable précédent
- Base exacte : `LEOGOLDX_1.9.27_GLOBAL_EVIDENCE_TICKET_LINK_TERMUX.zip`.
- SHA-256 de la ZIP 1.9.27 vérifié avant extraction.
- `unzip -t` confirme l'intégrité de l'archive.
- Aucune validation Deriv en direct n'est revendiquée.

## Problème #3 — Correctifs

### Agrégation historique Global
- Déduplication des scans par `scanId`.
- Déduplication des preuves par empreinte explicite ou empreinte stable du contenu de preuve.
- Les scans répétés d'un backtest identique avec la même révision n'ajoutent pas d'observation et ne rafraîchissent pas artificiellement la fraîcheur.
- Une empreinte de configuration Global stable peut recevoir une nouvelle révision de données (`evidenceAt`) : les métriques cumulées et le compteur de révisions sont actualisés, tandis que le nombre d'empreintes de configuration reste stable.
- Les samples d'un backtest complet qui chevauchent les données précédentes ne sont jamais additionnés entre scans. La ligne historique expose la métrique cumulative la plus récente.

### Ledger Demo des contrats réglés
- La source financière est l'événement journal `trader.event` avec `event='contract.settled'` et `accountingCertain=true`.
- `trade.closed` seul ne prouve pas le règlement et n'entre plus dans les performances Demo.
- Le règlement est associé à un `trade.opened` explicitement `accountType='DÉMO'` et `demoOnly=true`, avec mise valide.
- Les événements de règlement dupliqués sont dédupliqués par `contractId`; un contrat compte une seule fois.
- Les résultats non réglés, sans mise, sans profit fiable ou comptablement incertains sont exclus.
- Ajout des métriques : nombre réglé, wins/losses/flats, profit net dans la devise du compte journalisée, unités par mise, drawdown net et payout moyen quand connu.
- Les achats récupérés après réconciliation gardent les marqueurs Demo.

### Journal quantitatif
- Groupement par moteur, symbole, stratégie, contrat, durée, unité, direction et multiple de barrière.
- Les événements `trade.closed` ne peuvent plus effacer la configuration de l'ouverture.
- Les statistiques financières ne comptent que les règlements certains et uniques.

### Historique
- Le calcul d'agrégation peut lire tous les snapshots d'une période ; la liste des snapshots retournée à l'interface reste limitée pour préserver la taille de réponse.
- Le journal serveur persistant reste la source reconstruite des trades Demo réglés, partitionnée par compte.

## Tests
- Tests ajoutés pour les doublons de règlement, les résultats incertains, la révision d'une empreinte stable, la déduplication du contenu, l'historique au-delà de 500 snapshots et le chemin cumulatif TEST/drawdown.
- `npm run check` : 298 tests réussis, 0 échec au contrôle final.

## Limites
- Backtest Global directionnel reste distinct des performances Demo réellement réglées.
- L'agrégation ne rend pas les résultats profitables et ne simule pas payout historique, spread, latence ou glissement de façon complète.
- Aucun test WebSocket Deriv en direct, backfill réel sur Termux, ni achat/règlement Demo réel n'a été effectué dans cette livraison.
