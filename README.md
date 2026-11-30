# leoGoldX — Quantitative Terminal (1.9.30)

LeoGoldX analyse les marchés Deriv et prépare des recommandations pour l'utilisateur. Cette livraison est destinée aux essais sur compte Démo uniquement. Aucun résultat ne garantit un gain.

## Périmètre strict

- Forex : EUR/USD, GBP/USD et USD/JPY, stratégies MTF et contrats compatibles confirmés par `contracts_for`.
- Synthetic : Volatility 50, Volatility 100 et Step Index, stratégies quantitatives dédiées aux ticks.
- Les moteurs Forex et Synthetic restent séparés en interne ; l'utilisateur n'a aucun sélecteur de moteur à utiliser.
- Synthetic : Rise/Fall (`CALL`/`PUT`), Higher/Lower et Touch/No Touch sont étudiés à partir des types et bornes réellement retournés par `contracts_for`. Rise/Fall étudie les durées compatibles de 1 à 10 ticks lorsque les bornes Deriv les autorisent ; les résultats restent de la recherche et ne constituent pas une autorisation de trade. Les familles à barrière sont limitées aux durées en minutes compatibles avec les bornes Deriv.
- Forex Higher/Lower, Touch/No Touch et Allow Equals (`CALLE`/`PUTE`) restent verrouillés selon le cahier ; le BOT Forex n'accepte que CALL/PUT stricts.
- **Multipliers exclus**. Aucune Martingale ; une position à la fois ; compte Réel interdit.

## Logique de fonctionnement

1. L'utilisateur appuie sur un seul bouton : **SCANNER LES 6 MARCHÉS**.
2. Le Scanner analyse les six marchés et prépare un rapport qui présente les configurations admissibles, les contrats, directions, durées et diagnostics. Il ne passe jamais d'ordre.
3. L'utilisateur choisit une configuration dans le rapport. Le ticket transmet au BOT le marché, la stratégie, le contrat, la direction et la durée ; l'utilisateur fixe sa mise.
4. L'utilisateur commande le BOT. Le BOT ignore tout signal présent avant son armement et recherche une nouvelle opportunité correspondant au ticket.
5. Avant tout achat, le BOT revalide les données, le marché, le contrat, la proposition Deriv et le RiskEngine. Les achats sont autorisés uniquement sur Démo après activation explicite.
6. Après achat, le contrat est suivi jusqu’à son règlement. La session se termine après le règlement du seul contrat autorisé ; aucun ticket n’est repris automatiquement.

## Analyse quantitative

Le Scanner Forex utilise les bougies clôturées M15/M5/M1 et ses bibliothèques de stratégies, données, contrats et walk-forward. Le Scanner Synthetic utilise l'historique de ticks, ses stratégies dédiées, la recherche contractuelle TRAIN/TEST, le walk-forward et une proposition Deriv live. Les résultats historiques servent à la recherche ; ils ne sont jamais présentés comme des transactions effectuées.

Le rapport global sépare les résultats Forex et Synthetic et permet de sélectionner une recommandation de l'un ou l'autre univers. Les configurations refusées restent accompagnées de leur raison de rejet. Le Scanner ne force jamais une entrée.

## BOT et sécurité

- Le BOT Forex conserve ses validations multi-timeframe et demande une proposition fraîche avant achat.
- Le BOT Synthetic s'abonne au flux de ticks Deriv après armement, ignore les ticks antérieurs à son armement, attend un nouveau signal, refait la recherche contractuelle et le walk-forward, puis contrôle la proposition live et le risque avant achat.
- Exécution désactivée par défaut. L'utilisateur doit activer explicitement l'exécution Démo et définir mise, perte quotidienne, drawdown et limites de session.
- Compte Réel : les ordres sont bloqués.
- Achat incertain : le BOT bloque les nouvelles entrées et ne rejoue jamais aveuglément une requête d'achat.
- STOP BOT arrête les nouvelles entrées mais conserve le suivi d'un contrat déjà acheté jusqu'à sa clôture confirmée.


## 1.9.20 — Global Research avec checkpoints persistants

- Cache de recherche local par compte, marché, stratégie, contrat, durée, direction et empreinte SHA-256 des données historiques.
- Une configuration terminée sur un historique inchangé est réutilisée à la prochaine ouverture ; les résultats déjà validés ne sont pas recalculés. Une configuration interrompue avant son checkpoint est reprise au prochain scan.
- Forex : backtests sur les durées 1, 3, 5 et 15 minutes ; historique initial ciblé jusqu’à 50 000 bougies M1, 20 000 M5 et 10 000 M15, selon disponibilité Deriv.
- Synthetic Rise/Fall : recherche de 1 à 10 ticks lorsque les bornes `contracts_for` l’autorisent ; archive de recherche jusqu’à 25 000 ticks récents.
- Le Global archive les configurations contractuelles testées, et déduplique les preuves par empreinte de données pour ne pas transformer les répétitions d’un même backtest en nouvelles observations.
- Le Scanner manuel actualise toujours les états de marché, les contrats et les propositions live, mais réutilise les résultats historiques checkpointés.
- Limite : un nouveau jeu de données quotidien provoque encore un recalcul historique complet pour la configuration concernée ; ce n’est pas encore un backtest événementiel qui ne traite que les nouvelles bougies/ticks. Les calculs interrompus avant sauvegarde de leur checkpoint doivent être relancés.
- Une interruption réseau au milieu d’une récupération paginée non encore archivée peut obliger à retélécharger cette récupération inachevée ; les configurations de backtest déjà checkpointées sont, elles, réutilisées. Les tests automatisés ne remplacent pas une validation d’achat et de règlement sur un compte Deriv Démo authentifié.


## 1.9.24 — Recherche Global historique, sessionnée et incrémentale

- Le serveur ne démarre pas le Scanner Global au lancement de Termux. La PWA ouvre une session de recherche et envoie un heartbeat toutes les 5 secondes. À la fermeture, elle demande l'arrêt ; si Android tue la PWA sans événement de fermeture, le watchdog serveur arrête la session après 15 secondes sans heartbeat.
- Premier lancement : récupération paginée de l'historique Deriv pour les trois Forex (M1/M5/M15) et les trois Synthetic (ticks), jusqu'à la fin des pages effectivement retournées par Deriv. La profondeur réelle dépend de l'API et du symbole ; aucune donnée inexistante n'est inventée.
- Chaque page est écrite durablement puis checkpointée. Si la session s'interrompt, le backfill reprend au curseur enregistré. Quand l'historique est complet, le worker vérifie les nouvelles pages et conserve un checkpoint de rattrapage distinct (curseur + epoch de chevauchement) ; après interruption, il reprend ce gap sans repartir de la page la plus récente.
- La recherche initiale exécute les combinaisons disponibles et compatibles. La progression est enregistrée par moteur, marché, stratégie, contrat, direction et durée. Les tâches terminées sont conservées si l'application ou Android interrompt le processus.
- N°2 : le premier passage fait un backtest batch complet sur l'historique disponible. Les passages suivants ne relancent pas ce batch : ils calculent le delta de données clôturées depuis le checkpoint, avec un warm-up (Forex 15 h ; Synthetic 500 ticks), et commencent la zone TEST après le checkpoint. Les résultats des chunks sont cumulés sans recompter un chunk déjà appliqué ; le drawdown cumulé est recalculé à partir des chemins WIN/LOSS des chunks.
- Le checkpoint quantitatif est retardé de 15 minutes pour que les contrats les plus longs aient une fenêtre de règlement historique avant d'être considérés comme traités.
- Le worker vérifie les nouvelles données par polling d'environ une minute pendant que la PWA est active. Ce polling sert à découvrir les données nouvelles ; il ne constitue pas un cycle de backtest fixe de 5 minutes ou 6 heures. Les erreurs utilisent un backoff progressif.
- Limite : l'historique Synthetic ne fournit pas toujours un identifiant unique de tick. Des ticks identiques (même prix et même seconde) à la frontière de deux pages peuvent rester ambigus. La récupération réelle longue et la profondeur disponible doivent encore être vérifiées sur la connexion Deriv de Termux.
- Aucun ordre de trading n'est autorisé par le Scanner ; les achats et règlements Deriv réels doivent être validés séparément sur un compte Démo.
- Tests automatisés : voir le résultat de `npm run check` pour cette archive. Ils ne remplacent pas un test de récupération longue en direct.

## Installation Termux

Prérequis : Node.js 22 LTS recommandé (Node.js 20.10+ avec WebSocket natif, selon la distribution Termux).

```bash
unzip LEOGOLDX_1.9.30_INSTITUTIONAL_DEMO_TERMUX.zip
cd LEOGOLDX_1.9.30
bash start-termux.sh
```

Ou manuellement :

```bash
npm run check
npm start
```

Ouvrir ensuite `http://127.0.0.1:4173`. L'App ID OAuth public et l'URL de retour par défaut sont conservés depuis les versions précédentes. Si ton tableau de bord Deriv utilise une autre URL ou un autre client ID, configure `DERIV_APP_ID` et `DERIV_REDIRECT_URI` dans `.env` à partir de `.env.example`.

## Version 1.8.0 — Recherche historique week-end et diagnostic

- Le scan Manuel peut fonctionner sans compte authentifié lorsque les trois marchés Forex prioritaires sont fermés : il utilise le flux public Deriv, l'historique OHLC et `contracts_for` pour lancer une recherche historique distincte.
- La recherche week-end compare les trois stratégies sur chaque paire et les contrats compatibles disponibles, choisit uniquement sur TRAIN, puis rapporte les résultats TEST hors échantillon, le nombre de décisions, gains/pertes, taux de réussite, unités simulées et drawdown.
- Les résultats week-end sont explicitement marqués « recherche seulement » : ils ne sont pas transmis au Trader, ne sont pas des propositions live et ne peuvent déclencher aucun achat.
- Le mode Auto peut lancer cette recherche historique publique sans session compte. Si le marché est fermé, il attend 60 minutes avant la prochaine vérification. Si le marché est ouvert, une session compte authentifiée reste obligatoire pour vérifier les propositions et les payouts.
- Si l'historique Deriv n'est pas disponible, l'interface affiche les timeframes et le nombre de bougies reçues au lieu de présenter un résultat inventé.

## Correctifs 1.7.1 après premier essai mobile

- Le graphique demande maintenant un historique OHLC Deriv à l'ouverture et au changement d'unité de temps ; il dessine les bougies même lorsque le marché Forex est fermé, si Deriv fournit l'historique. Les ticks en direct mettent à jour la bougie courante lorsque le marché est ouvert.
- Correction de l'appel du graphique lors du changement de moteur : `subscribeChart` accepte maintenant un symbole ou un objet marché.
- Le Scanner affiche un diagnostic persistant lorsque le compte n'est pas authentifié ou que toutes les paires sont fermées. Les compteurs Bot sont renseignés au lieu de rester artificiellement à zéro sans explication.
- Le mode Auto espace ses vérifications à 60 minutes lorsque toutes les paires Forex sont fermées, afin d'éviter des scans inutiles toutes les 15 minutes.
- Les résultats du Scanner présentent les statistiques OOS des différentes stratégies retenues, pas uniquement le nom de la meilleure.

## Tests et limites

`npm run check` vérifie la syntaxe et exécute les tests unitaires de cette livraison. Ces tests couvrent la normalisation des réponses Deriv, les stratégies, les protections, les règles de règlement des contrats, les barrières et la construction des propositions.

**Limite importante avant toute mise en Démo :** l'environnement de développement ne peut pas confirmer le comportement réel de ton compte Deriv. Après installation, il faut vérifier sur ton téléphone : OAuth, sélection du compte Démo, `active_symbols`, `contracts_for` pour chaque paire, propositions réelles streamées pour les contrats disponibles, puis achat Démo d'une mise minimale. Tant que ces contrôles ne sont pas passés, garde l'exécution désactivée. Aucun ordre live ni aucune rentabilité ne sont revendiqués.


### Règles explicites du week-end — version 1.8.3
- **Manuel Forex** : le bouton Scanner lance la recherche historique des paires fermées, teste les trois stratégies et affiche le rapport ; aucun bouton Trader n'est activé par les résultats historiques.
- **Auto Forex** : effectue la même recherche, laisse le rapport visible et recommence la vérification toutes les 60 minutes. STOP BOT interrompt les cycles.
- **Sécurité Trader** : un marché doit être explicitement déclaré ouvert par Deriv (`exchange_is_open === true`) pour démarrer le Trader. Un statut fermé ou inconnu bloque le Trader.
- **Synthetic** : recherche directionnelle intégrée à partir des symboles `active_symbols`, des ticks et des stratégies Synthetic séparées. Les résultats sont marqués NON VALIDÉ ; aucune proposition, espérance contractuelle ou exécution Synthetic n’est autorisée.
- Les résultats de backtest sont des unités simulées, pas des USD ni une promesse de rentabilité ; spread, payout réel, latence et exécution ne sont pas simulés.


**Version 1.8.2 — reconnexion publique liée à l’instance exacte du socket, requêtes historiques séquencées, catalogue Forex limité aux huit types des trois familles autorisées, blocage Trader Forex si marché fermé ou statut non confirmé. Synthetic reste désactivé en Phase 1.**


### Corrections 1.8.2

- Les callbacks WebSocket conservent la référence du socket qui les a déclenchés ; les réponses et fermetures d’anciennes connexions ne sont plus attribuées à la nouvelle connexion.
- Les requêtes publiques sensibles aux coupures attendent la reconnexion et réessaient une fois uniquement en cas de perte de transport.
- Les téléchargements M1, M5 et M15 sont séquencés ; le Scanner traite un marché à la fois sur le flux public partagé.
- Le catalogue Forex ne contient que Rise/Fall, Higher/Lower et Touch/No Touch. Les autres types Deriv, dont MULTUP et MULTDOWN, sont exclus du catalogue, de la recherche de contrats et des résultats présentés.
- Le compteur du rapport week-end indique le nombre de marchés fermés analysés plutôt que zéro marché découvert.
- Les seuils TRAIN/TEST n’ont pas été abaissés ; un échantillon insuffisant reste explicitement non validé.


## 1.8.3 — historique paginé et diagnostics TRAIN fidèles

- La recherche week-end récupère l'historique par pages Deriv : jusqu'à 20 000 bougies M1, 5 000 M5 et 2 500 M15 par paire, selon la disponibilité réelle de l'API.
- Les pages sont fusionnées chronologiquement, dédupliquées et filtrées : seules les bougies OHLC valides et clôturées sont conservées.
- Le backtest peut traverser les interruptions hebdomadaires sans fabriquer de bougies pendant la fermeture ; les fenêtres de règlement d'un contrat doivent rester strictement continues minute par minute. Les petits trous intraseance invalident l'échantillon.
- Le diagnostic conserve le meilleur échantillon TRAIN observé même lorsqu'il est non rentable ou trop petit. Le rapport ne présente donc plus artificiellement « 0 décision » simplement parce qu'aucun candidat ne passe le filtre TRAIN. Ce diagnostic n'autorise jamais un trade.
- Le rapport indique le nombre de bougies M1/M5/M15 ainsi que les décisions TRAIN et TEST, gains/pertes et net simulé.
- Le compteur du tableau de bord est renommé « couples paire / contrat » pour expliquer le total agrégé (par exemple huit types confirmés sur chacune de trois paires = 24 couples).
- Les seuils statistiques ne sont pas abaissés. Aucune exécution n'est activée par la recherche historique.


### Renforcement 1.8.4 — pagination des pages historiques courtes

- Une réponse Deriv contenant moins de bougies que le nombre demandé n'est plus considérée automatiquement comme la fin de l'historique.
- La récupération continue tant que les pages contiennent des bougies et que l'epoch le plus ancien avance vers le passé.
- Arrêt sûr en cas de page vide, de curseur non progressif, de cible atteinte ou de limite maximale de pages.
- Le rapport de recherche affiche maintenant le nombre de pages récupérées pour M1, M5 et M15.
- Les règles de marché fermé, les contrats autorisés et les protections du Trader ne changent pas.


## 1.8.5 — Professional Research & Validation
- Rapport de qualité par symbole et timeframe : bougies reçues/valides/invalides, doublons, trous intraday, taux manquant, périodes couvertes et pages récupérées. Les fermetures de session >= 12 h sont exclues du calcul des trous.
- Trois fenêtres walk-forward à fenêtre croissante. Chaque fold choisit uniquement sur son passé et valide sur le bloc chronologique suivant ; consensus de contrat/durée/direction requis.
- Classement provisoire par net simulé en unités, borne de Wilson et drawdown ; le rang est explicitement marqué provisoire tant que la validation n'est pas acquise.
- Économie live payout-aware : espérance prudente calculée à partir du payout Deriv courant et de la borne de Wilson. Aucun payout historique n'est extrapolé ; spreads, slippage et latence non mesurés restent hors simulation.
- Journal des huit types de contrats autorisés : disponibilité `contracts_for`, configurations testées et motifs TRAIN/TEST de rejet. Familles absentes signalées comme non disponibles.
- Trader : re-téléchargement historique profond, contrôle de fraîcheur M1, nouvelle validation walk-forward exacte et nouvelle proposition avant tout achat.
- Compte réel verrouillé, Démo uniquement, une position à la fois, aucune Martingale ; Synthetic reste Phase 2.
- Vérification locale : voir le résultat `npm run check` livré avec l'archive. La connexion Deriv réelle et la rentabilité future ne sont pas certifiées par des tests unitaires.


## 1.8.8 — recherche quantitative Synthetic (socle non exécutable)

- Ajout de `synthetic-research.js` : simulation chronologique des signaux ticks, séparation TRAIN/TEST par temps et métriques directionnelles.
- Les résultats sont explicitement non contractuels : aucun payout Deriv, barrière, coût, latence ou USD n'est supposé.
- `executionAuthorized` reste toujours `false`. Ce module n'active pas le moteur Synthetic ni les achats.
- Tests dédiés : intégrité chronologique, séparation TRAIN/TEST, compatibilité stratégie/marché, refus des configurations invalides et absence de fausse métrique USD.


## 1.8.9 — sélection explicite et ticket de session

- Le scan Forex utilise désormais une mise de référence fixe de 2 unités ; la valeur personnelle `riskStake` ne modifie plus les résultats ni le classement du Scanner.
- Intégration effective de `scanner-recommendation.js` dans le parcours de scan : validation du statut marché, qualité des données, walk-forward, taille TEST (minimum 100 décisions), borne basse de réussite et espérance calculée sur la proposition live.
- Les résultats exposent les configurations admissibles comparées. L’utilisateur peut choisir la stratégie/contrat/durée proposés pour un marché et armer une seule configuration à la fois.
- Ajout d’une liste blanche d’exécution stricte : Forex Rise/Fall `PUT`/`CALL`, durées 1/5/15 minutes. `PUTE`/`CALLE`, Higher/Lower, Touch/No Touch et Synthetic restent verrouillés tant que leurs validations Deriv spécifiques ne sont pas terminées.
- Ajout de `session-ticket.js` : contrôle du compte Démo, scan non expiré, version de liste blanche, marché ouvert, symbole, contrat réellement présent dans `contracts_for`, durée, devise et mise plafonnée. Le module valide un ticket ; il n’autorise pas lui-même un ordre.
- Le Trader utilise toujours une proposition fraîche à la mise personnelle avant achat et revalide ses contrôles de risque existants.
- Mise à jour du cache PWA pour inclure les nouveaux modules et les moteurs de recherche.
- Tests locaux après modifications : 83 tests réussis, 0 échec. Aucune connexion OAuth réelle, proposition live, achat ou règlement Démo n’a été simulé ni revendiqué.


## 1.9.0 — Radar animé et rapport séparé

- Le bouton Scanner ouvre un grand panneau radar mobile plein écran avec balayage circulaire animé, points des six marchés, barre de progression, indicateurs de connexion et journal horodaté.
- Les événements du journal reflètent les étapes effectivement exécutées par le scanner ; le radar ne génère aucun tick, signal, prix ou payout fictif.
- À la fin du scan, un second panneau présente les configurations réellement retenues, leurs paramètres, les métriques OOS disponibles et les raisons de refus. L’utilisateur peut sélectionner une configuration depuis ce rapport.
- L’univers visuel présente les six marchés demandés. Dans cette version, seuls les trois marchés Forex sont réellement analysés ; Volatility 50, Volatility 100 et Step Index sont explicitement marqués « non analysés — moteur Synthetic non intégré ».
- Si Synthetic est sélectionné, le rapport indique le blocage au lieu de créer des résultats de démonstration.
- Le cache PWA est passé à v25 pour éviter de conserver l’ancienne interface.
- Vérification locale : `npm run check` — 83 tests réussis, 0 échec. Aucun test visuel Android ni test de trading Deriv Démo n’est revendiqué.


## 1.9.1 — Recherche Synthetic, journal serveur et exports

- Le Scanner Synthetic découvre les noms Volatility 50, Volatility 100 et Step Index à partir de `active_symbols`, confirme `contracts_for`, récupère l’historique de ticks et lance les stratégies Synthetic sur horizons 5 et 10 ticks avec séparation chronologique TRAIN/TEST.
- Les résultats Synthetic sont strictement directionnels et marqués NON VALIDÉ. Aucun contrat, payout, gain net ou autorisation d’achat n’est inféré à partir de ces résultats. Le Trader Synthetic et le mode Auto Synthetic restent bloqués.
- Ajout d’un journal serveur append-only `data/journal.jsonl`, séparé par compte via une empreinte SHA-256 de l’identifiant du compte. Les événements d’ouverture, de clôture et de scan peuvent être restaurés/synchronisés après reconnexion.
- Ajout des exports CSV/JSON du rapport Scanner et de l’historique des trades.
- Le journal local `localStorage` reste un cache de secours ; le journal serveur est la source persistante lorsqu’une session compte Deriv est sélectionnée.
- Cache PWA v26.
- Vérification locale : 94 tests réussis ; smoke test `/health` HTTP 200 et accès journal sans compte refusé HTTP 401. Les tests OAuth, WebSocket Deriv, achat/règlement Démo et Android réel restent à faire.


## 1.9.2 — correction Deriv, contrôles de session et recherche contractuelle Synthetic

- Correction de la correspondance officielle Rise/Fall : CALL = Rise, PUT = Fall, CALLE = Rise or Equal, PUTE = Fall or Equal. Le backtest contractuel, le catalogue, la construction de propositions, les tickets et la réconciliation utilisent maintenant cette convention.
- Les contrats Rise/Fall stricts perdent en cas d’égalité ; les variantes Allow Equals gagnent en cas d’égalité.
- Le Trader revalide le statut du marché avec active_symbols et la présence du contrat dans contracts_for avant de demander une proposition et avant l’achat. Un statut de marché inconnu est bloquant.
- Ajout des limites de session configurables (1 trade par défaut, 60 minutes par défaut), arrêt si marché fermé, comptabilité incertaine ou limites financières atteintes.
- Âge maximal de proposition, expiration du ticket et tolérance de prix configurables. Le prix maximum envoyé à buy ne dépasse jamais la mise choisie.
- Ajout de latences signal→proposition→achat et d’événements de session, signaux, propositions, achats et règlements au journal.
- Ajout d’une machine à états explicite (IDLE → ARMED → WATCHING → SIGNAL → QUOTING → RISK_CHECK → BUYING → OPEN → SETTLED → WATCHING/STOPPED), avec chemins UNCERTAIN/BLOCKED. Après règlement, la session est terminale : un seul contrat réglé puis arrêt ; un nouveau scan et une nouvelle autorisation utilisateur sont nécessaires.
- Synthetic : recherche contractuelle directionnelle sur ticks pour CALL/PUT, TRAIN/TEST sans chevauchement des contrats et proposition Deriv live lorsque l’échantillon passe les minima. Les résultats restent NON VALIDÉS et le Trader Synthetic reste bloqué.
- Vérification locale : 120 tests automatisés réussis. Aucun achat réel, test Deriv Demo de bout en bout ni essai Android réel n’est revendiqué.


## 1.9.3 — Scanner quantitatif, journal et tests d’intégration simulés

- Ajout de diagnostics descriptifs OHLC : ATR14 M1/M5/M15, médiane de référence, ratio de volatilité, efficacité de trajectoire et régime TENDANCE/RANGE/CONFUS.
- Contrôle de qualité OHLC renforcé : epochs non strictement ordonnés, doublons, invalides, couverture et statut GOOD/DEGRADED/INSUFFICIENT. Le diagnostic ne prédit pas le sens du marché.
- Synthetic : qualité ticks, ordre strict, régime récent ; volatilité explicitement « prédéfinie par conception », sans verdict de volatilité anormale.
- Rapport Synthetic enrichi des bornes de durée renvoyées par `contracts_for`, du payout live, du gain net, du seuil de rentabilité et de l’espérance prudente lorsqu’une proposition et un échantillon valides existent.
- File d’attente locale du journal pour conserver les événements pendant une indisponibilité temporaire du serveur, synchronisation après connexion et agrégations par session/configuration/label.
- Écriture du journal serveur sérialisée, synchronisée sur disque et idempotente par `eventId`.
- Nouveau mode cadence mécanique Synthetic isolé, étiqueté TEST MÉCANIQUE, sans stratégie, sans autorisation d’achat et exclu des statistiques de performance.
- Simulateur d’intégration Deriv déterministe : ticket, statut marché, contracts_for, signal frais, proposition, contrôle de risque, achat, rapprochement incertain, suivi et règlement ; scénarios de coupure réseau et compte Réel refusé.
- Cache PWA v31. Vérification locale : 143 tests réussis, 0 échec. Aucune transaction Deriv réelle/Démo n’a été exécutée par cette simulation.


## 1.9.4 — Recherche quantitative approfondie Forex et Synthetic

- Ajout de diagnostics Forex dédiés ADX(14), Kaufman Efficiency Ratio, ATR14 relatif à sa médiane récente et pente normalisée. Les contextes TENDANCE/RANGE/CONFUS sont affichés séparément sur M1/M5/M15 et décrivent l'adéquation théorique des familles de stratégies sans autoriser un trade.
- La bibliothèque Synthetic conserve ses trois prototypes V1 et ajoute trois hypothèses V2 propres aux ticks : autocorrélation des rendements avec filtre de burst, déséquilibre de runs Step avec filtre de dispersion, et réversion d'un déséquilibre moyen standardisé par la volatilité locale.
- Les six stratégies Synthetic sont automatiquement évaluées par le parcours de recherche contractuelle existant. Les propositions et calculs économiques Synthetic sont désormais isolés dans leur propre module ; chaque sortie reste NON VALIDÉ et `executionAuthorized: false`.
- Les tests vérifient les historiques invalides, l'ordre strict des ticks, la séparation des marchés et l'absence d'autorisation d'exécution.
- Aucun résultat de rentabilité n'est revendiqué : les prototypes doivent encore être validés sur des historiques Deriv suffisants, puis en walk-forward et prospectivement.


## 1.9.6 — Scan unifié des six marchés

- Une action Scanner orchestre le moteur Forex puis le moteur Synthetic.
- Le rapport affiche les résultats des six marchés ciblés dans deux sections distinctes.
- Les résultats Synthetic restent en recherche uniquement et ne sont pas proposés au Trader.

## Version 1.9.7 — recommandation unique du Scanner
Le Scanner classe globalement les configurations Forex admissibles et présente une seule recommandation principale. Le ticket verrouille marché, contrat, durée et stratégie ; l'utilisateur définit la mise et autorise la session. Une réserve interne est conservée mais n'est pas présentée comme un second choix. Voir `docs/DELIVERY_1.9.7.md` pour les limites de validation.


## Version 1.9.9 — durcissement institutionnel du cycle de recommandation
- Le Scanner affiche une seule configuration principale ; la réserve reste interne.
- Après une session Forex terminée négativement par limite normale de session, le système relance un scan complet avec données et propositions Deriv fraîches en excluant temporairement la configuration perdante.
- La nouvelle recommandation doit être validée par l'utilisateur ; aucune session ni aucun achat n'est déclenché automatiquement.
- Une session interrompue manuellement ou par une limite de protection financière ne déclenche pas cette rotation.
- Synthetic reste en recherche non exécutable tant que son cycle complet Démo n'est pas validé.
- Voir `docs/DELIVERY_1.9.9.md` pour le rapport et les limites de test.


## Version 1.9.9 — validation humaine obligatoire

- Le mode Auto prépare le scan et la recommandation unique, mais ne peut plus armer le Trader ni acheter sans validation explicite de l'utilisateur et confirmation de la mise.
- Après le scan automatique, l'interface affiche le rapport et expose l'action LANCER TRADER ; aucun ticket n'est créé avant cette action.
- Le contrôle syntaxique couvre désormais automatiquement chaque fichier JavaScript de `public/`, y compris les futurs modules.
- Cache PWA renouvelé en v43, y compris les icônes de l’application pour le mode hors connexion.


## Version 1.9.10 — durcissement du ticket Synthetic (pré-intégration)
- Ajout de `synthetic-session-ticket.js`, validateur indépendant du ticket Synthetic : compte Démo strict, symbole découvert, type de marché Synthetic, scan non expiré, version de whitelist, marché ouvert, correspondance CALL/RISE et PUT/FALL, durées initiales 5/10 ticks ou 5 minutes, bornes avec unité de `contracts_for`, mise et devise.
- Le validateur ne donne jamais d'autorisation d'exécution (`executionAuthorized: false`). Les durées Synthetic en minutes restent étiquetées NON VALIDÉ ; les durées ticks sont étiquetées TEST MÉCANIQUE.
- Ajout de tests négatifs et positifs dédiés ; ajout du module au cache PWA v44.
- Important : ce validateur est livré comme fondation testée mais n'est pas encore raccordé au formulaire/Trader Synthetic. `startTrader()` continue de bloquer les ordres Synthetic. Le cycle d'achat/suivi sur compte Deriv Démo n'est pas terminé ni testé sur un compte réel Démo.
- Vérification locale : `npm run check` — résultats inscrits dans `docs/DELIVERY_1.9.10.md`.


## Version 1.9.11 — Scanner global et BOT unifié (Démo)

- Un seul bouton **SCANNER LES 6 MARCHÉS**. Les anciens sélecteurs visibles Forex/Synthetic, Manuel/Auto et le bouton de scan Auto ont été retirés de l'interface.
- Le rapport global présente les recommandations Forex et Synthetic séparément. Chaque configuration admissible peut être choisie depuis le rapport ; le Scanner ne passe jamais d'ordre.
- Le ticket verrouille la recommandation choisie (marché, stratégie, contrat, direction et durée). L'utilisateur fixe sa mise et commande le BOT.
- Le BOT Forex conserve sa validation multi-timeframe. Le BOT Synthetic reçoit désormais le ticket Synthetic Rise/Fall, s'abonne aux ticks Deriv après armement, ignore l'historique antérieur à l'armement, attend un nouveau signal, recalcule la recherche contractuelle et le walk-forward, demande une proposition live, applique le contrôle économique et le RiskEngine, puis achète uniquement après autorisation Démo.
- Les contrats ouverts sont suivis avec `proposal_open_contract`; la session se termine après le règlement du seul contrat autorisé ; aucun ticket n’est repris automatiquement. Les achats incertains bloquent le BOT et ne sont jamais rejoués automatiquement.
- Les historiques, statistiques et exports incluent le champ `engine`; les rapports d'activité séparent Forex et Synthetic et les exports JSON/CSV peuvent être demandés par univers.
- Les adaptateurs de simulation d'achat et le test mécanique fictif ont été retirés de l'application et du cache PWA. Le cache passe en v45.
- Version serveur : `1.9.11-unified-bot-demo`.

### Périmètre Synthetic de la livraison 1.9.11 (historique)

La livraison 1.9.11 était limitée à **Rise/Fall (CALL/PUT), 5 ou 10 ticks**. Cette limitation a été étendue dans la version 1.9.12 décrite ci-dessous.

### Vérification et test Démo

- `npm run check` en 1.9.11 : 185 tests réussis, 0 échec ; vérification de syntaxe de `server.mjs` et de tous les scripts JavaScript publics.
- Les tests automatisés ne se connectent pas au compte Deriv de l'utilisateur et ne prouvent pas un achat live. Le parcours OAuth, le flux WebSocket authentifié, les achats, le règlement et la reprise doivent être vérifiés sur son compte Démo et son appareil Termux.
- Le compte Réel reste interdit, l'exécution Démo est désactivée par défaut, une position à la fois et aucune Martingale.


## Version 1.9.12 — Familles contractuelles Synthetic

- Catalogue Synthetic normalisé à partir de `contracts_for` en conservant le code API brut, le libellé, la famille et la sémantique. Les types ambigus CALL/PUT sans libellé explicite sont refusés au lieu d’être devinés.
- Ajout au Scanner de la recherche contractuelle Higher/Lower et Touch/No Touch, en plus de Rise/Fall. Une liste blanche statique marché × famille × unité × durée est intersectée avec les bornes Deriv retournées.
- Higher/Lower : règlement strict à l’échéance, égalité perdante. Touch/No Touch : analyse du chemin complet des ticks, rejet des fenêtres incomplètes et configuration BOTH par défaut ; le nouveau signal du BOT détermine le côté de barrière.
- Barrières relatives signées : Higher au-dessus, Lower en dessous ; Touch du côté prévu par le signal ; No Touch du côté opposé. Le multiple est figé dans la recommandation et la barrière est recalculée sur les ticks frais avant proposition.
- Ticket et BOT revalident le type API, la famille, la direction, l’unité, la durée, la liste blanche statique, les bornes live et le signe de barrière. Les propositions à barrière doivent inclure un longcode Deriv ; les deux directions sont cotées pour Touch/No Touch.
- Rapport CSV enrichi avec famille, sémantique, direction, durée, barrière et statistiques walk-forward.
- Higher/Lower et Touch/No Touch sont intégrés en statut TEST DÉMO REQUIS / NON VALIDÉ jusqu’aux achats et règlements contrôlés sur Deriv Démo. Le tick historique proche de l’échéance est un proxy de recherche et ne remplace pas le règlement officiel Deriv.

## Scanner Global et archives quantitatives (1.9.16)

Après connexion Deriv, leoGoldX programme un cycle de recherche interne silencieux après une minute, puis toutes les six heures. Le cycle évalue les moteurs Forex et Synthetic sans ouvrir de position. Les snapshots sont stockés dans `data/global-scanner.jsonl` et classés en périodes UTC quotidiennes, hebdomadaires ISO, mensuelles et annuelles. Les archives sont isolées par compte sélectionné et les scans sont dédupliqués.

Le cycle automatique dépend de la PWA ouverte au premier plan : Android peut suspendre une page en arrière-plan. Le serveur Termux conserve les données, mais la version 1.9.16 ne prétend pas exécuter les recherches Deriv lorsque l'application est fermée. La sélection automatique à partir des archives a été ajoutée en 1.9.17, décrite ci-dessous.


## Classement historique et transfert du ticket Bot (1.9.17)

La version 1.9.17 compare les candidats Forex et Synthetic sur les six marchés ciblés à partir des preuves walk-forward, des archives Global et, séparément, des contrats effectivement réglés sur le compte Démo. Les snapshots d'un même backtest ne sont jamais additionnés comme de nouveaux trades. Les contrats prospectifs sont appariés par `contract_id`, limités aux achats explicitement tagués Démo, et dédupliqués entre les fenêtres quotidienne, hebdomadaire, mensuelle et annuelle.

Le Scanner manuel choisit une configuration principale et une réserve uniquement si les preuves historiques et économiques passent les seuils. Sinon, il n'y a aucune recommandation et le Bot reste désarmé. Le ticket transporte une copie de la définition de stratégie, le moteur attendu, le marché, le contrat, la direction, la durée et la barrière. Le Bot vérifie cette définition contre sa bibliothèque avant d'armer la surveillance.

Les tests du protocole achat/règlement sont des simulations locales ; l'achat et le règlement distants doivent encore être validés sur un compte Deriv Démo authentifié. Aucune exécution Réelle n'est autorisée.

## Reprise historique Global après interruption (1.9.18)

La version 1.9.18 ajoute une archive append-only des données de marché brutes dans `data/global-market-history.jsonl`, séparée par compte Deriv, symbole et timeframe (`60`, `300`, `900` secondes ou `ticks`). Les points sont dédupliqués par epoch et écrits avec synchronisation disque. Les archives ne sont pas remplacées par les nouveaux cycles.

À la première recherche authentifiée, le Global Scanner collecte et archive son historique de recherche borné par les budgets actuels du moteur (Forex : jusqu'à 20 000 bougies M1, 5 000 M5, 2 500 M15 par marché ; Synthetic : jusqu'à 25 000 ticks collectés, avec 5 000 ticks récents transmis au moteur de recherche). Les limites sont des plafonds techniques de collecte, pas une affirmation que Deriv ne possède pas d'historique plus ancien.

À chaque reprise, l'application lit le dernier epoch archivé, demande les pages récentes jusqu'à retrouver le checkpoint antérieur, déduplique les points, met à jour l'archive puis fournit au moteur de recherche la fenêtre de travail persistée. Les cycles Global démarrent peu après l'authentification, puis se répètent toutes les six heures. Au retour d'une page redevenue visible, un cycle de reprise est déclenché immédiatement. Si la PWA ou le processus Termux est arrêté, aucun JavaScript ne travaille pendant l'arrêt ; la reprise se fait à la prochaine reconnexion. Le délai depuis la dernière synchronisation est journalisé, sans prétendre que le scanner a fonctionné pendant l'interruption.

Les scans manuels restent la couche de décision : ils interrogent les archives quantitatives, comparent les six marchés et peuvent sélectionner une configuration principale uniquement si les preuves sont admissibles. Les archives de prix/ticks ne sont pas, à elles seules, des résultats de trading ; elles restent distinctes des backtests et des contrats réellement réglés en Démo.


## 1.9.26 — Surveillance compacte du Scanner Global

Ajout d’un panneau compact au-dessus du bouton « Scanner les 6 marchés » : radar Global animé, journal de statut et erreurs, compteur de lignes historiques et état des cycles. Le panneau suit `/api/global-research-worker/status` et ne remplace pas le radar du scan manuel. Voir `docs/DELIVERY_1.9.26.md`.


## 1.9.26 — Arrêt fiable, fermeture et état prêt

- Le bouton ARRÊTER LE SCAN annule aussi la requête publique Deriv en attente et conserve l'état d'arrêt entre Forex et Synthetic.
- Le bouton X, Escape et le retour Android ferment la fenêtre radar sans interrompre le scan ; le scan reste réouvrable depuis le bouton de contrôle.
- Le panneau Global indique si les six résultats de recherche sont prêts ; le bouton de rapport reste verrouillé jusqu'à la disponibilité des données initiales.
- Le journal Global affiche les erreurs, avertissements, tâches courantes et les erreurs du scanner manuel remontées par le radar.
- Les données et résultats restent en mode recherche uniquement ; aucune autorisation d'exécution n'est créée par ce patch.


## 1.9.27 — Liaison Global Research → rapport → ticket

Le scan manuel récupère le rapport complet du worker Global et associe chaque configuration au résultat backtest exact par moteur, symbole, stratégie, contrat, direction, durée et barrière. Une configuration sans preuve Global initiale complète, avec moins de 30 signaux TEST ou un net directionnel non positif est exclue du rapport admissible et du ticket. Le ticket affiche l'échantillon et le net du backtest Global ; le classement historique inclut aussi cette preuve comme facteur séparé. Les résultats complets restent attachés à la configuration, sans autorité d'exécution. Voir `docs/DELIVERY_1.9.27.md`.


## 1.9.28 — Agrégation cumulative et règlement unique

- Les snapshots historiques dédupliquent les scans et les empreintes de preuves. Des backtests identiques répétés ne gonflent plus le nombre d'observations ; une nouvelle révision d'une empreinte de recherche stable met à jour les métriques sans créer une nouvelle preuve indépendante.
- Les statistiques de recherche utilisent les résultats cumulés les plus récents et ne somment pas les samples de backtests complets qui se chevauchent.
- L'agrégation historique peut parcourir toute la période pour les métriques, même si l'API ne renvoie qu'une fenêtre limitée de snapshots visibles.
- Les performances Demo utilisent exclusivement les événements `contract.settled` avec `accountingCertain=true`, associés à un achat Demo explicitement marqué. Les contrats sont dédupliqués par `contractId`; les trades non réglés ou comptablement incertains sont exclus.
- Les statistiques du journal regroupent par moteur, marché, stratégie, contrat, durée, unité, direction et multiple de barrière. Les champs de configuration sont conservés après `trade.closed`.
- Les achats retrouvés après réconciliation conservent les marqueurs Demo nécessaires à l'historique.
- Le worker reste recherche-only ; aucune validation Deriv en direct n'a été effectuée.

Voir `docs/DELIVERY_1.9.28.md`.


## 1.9.29 — Coordination séquentielle et validation quantitative des moteurs

- Le Global Research reprend ses checkpoints et ne libère la main qu'après validation des six marchés, des matrice exacte des tâches et des statistiques TRAIN/TEST cohérentes ; les tâches à échantillon insuffisant restent non admissibles sans bloquer la complétude du calcul.
- Les marchés incomplets sont conservés comme partiels et repris individuellement ; les marchés déjà validés ne sont pas recalculés pendant cette reprise.
- Après un cycle Global complet, le worker se met en veille (`ready`) et le Scanner manuel peut utiliser l'instantané validé.
- La fermeture du rapport sans lancement du BOT relance le Global. Le lancement du BOT conserve le verrou jusqu'à la fin de la session ; après règlement ou arrêt sans position ouverte, le Global reprend automatiquement.
- Les plafonds quotidiens et le drawdown restent facultatifs s’ils ne sont pas renseignés ; la mise seule est requise pour armer l’exécution Démo. Une session est limitée à un contrat réglé. L'arrêt pendant une requête d'achat attend sa confirmation ; un achat ambigu reste bloqué pour réconciliation et ne libère pas le Global.
- La surveillance du BOT est présentée dans une fenêtre contextuelle avec temps écoulé, état de recherche et bouton d'arrêt. L'interface principale et la navigation existantes sont conservées.
- Exécution réelle toujours interdite ; tests de logique et simulations uniquement. Une validation réseau en compte Démo Deriv reste à effectuer par l'utilisateur.

Vérification locale 1.9.29 : `npm run check` — 306 tests réussis.
Voir `docs/DELIVERY_1.9.30.md`.


## 1.9.30 — Renforcement de validation quantitative

- Validation Global renforcée : chaque résultat doit correspondre une seule fois à une tâche exacte attendue (stratégie, contrat, direction, durée, unité et barrière). Les doublons, tâches manquantes, tâches étrangères et métriques incohérentes empêchent la validation du marché.
- Une tâche calculée avec un échantillon insuffisant peut faire partie d’un cycle de recherche complet, mais elle reste non admissible à la sélection manuelle. La complétude du calcul et l’admissibilité statistique sont deux états distincts.
- Le filtre manuel conserve le seuil standard de 30 signaux TEST, avec une voie exploratoire exceptionnelle à partir de 20 signaux uniquement si les métriques WIN/LOSS sont cohérentes, le net est positif, la borne de Wilson à 95 % dépasse 0,35 et le net par signal dépasse 0,15. Toute preuve admise reste un filtre de présélection, pas une garantie de rentabilité.
- Les bougies Forex ne sont incluses qu’après clôture de leur timeframe. Les ticks Synthetic récents sont écartés sur un horizon de sécurité de 15 minutes afin de ne pas noter des contrats dont l’échéance n’est pas encore observable.
- La version 1.9.30 invalide les anciennes empreintes de calcul pour forcer une reconstruction avec la nouvelle méthodologie. Les stratégies, l’univers des six marchés, les permissions d’exécution et l’interface ne sont pas élargis.
- Limite inchangée : la recherche Global dépend de la PWA active et de son heartbeat ; elle ne prétend pas continuer lorsque la PWA est fermée ou suspendue par Android. Aucune transaction Deriv Démo réelle n’a été exécutée pour cette livraison.

- Coordination serveur 1.9.30 : réservation exclusive manuelle/BOT, renouvellement périodique et refus de démarrage Global tant que la réservation est active. Le bail expire après 60 secondes sans heartbeat ; ce verrou en mémoire n’est pas un mécanisme de reprise durable après redémarrage complet du serveur.
- Vérification locale 1.9.30 : `npm run check` — 308 tests réussis.
