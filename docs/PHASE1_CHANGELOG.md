# Phase 1 — Corrections et moteur Forex

## Corrections de la base de connexion

- Le dernier solde confirmé reste affiché pendant une coupure WebSocket temporaire.
- Reconnexion publique et authentifiée avec backoff exponentiel, jitter et ping périodique.
- Le solde n'est effacé qu'à la déconnexion volontaire ou après un refus d'authentification confirmé.
- Le bouton Déconnexion est disponible depuis l'application ; il est bloqué tant qu'un contrat suivi est ouvert.
- L'App ID public est exposé dans `/api/status` pour le rapprochement des transactions ; aucun token OAuth n'est envoyé au navigateur.

## Moteurs et modes

- Les anciens choix Options binaires / Multipliers sont remplacés dans l'interface par Forex / Synthetic.
- Le moteur Synthetic est visible mais volontairement non activé avant la phase 2.
- Manuel : Scanner terminé → marchés/contrats retenus affichés → sélection par l'utilisateur → Trader qui attend un nouveau signal. Après un trade, le Scanner manuel doit être relancé.
- Auto : Scanner → sélection → surveillance. Sans marché validé, attente de la prochaine clôture M15 puis nouveau scan. Après clôture d'un trade, nouveau scan complet.
- Maximum de trois marchés Forex surveillés simultanément.

## Stratégie Forex de départ

`FX_MTF_EMA_PULLBACK_RSI_ATR_V1` — MTF Trend Pullback + RSI + ATR.

- M15 : EMA20/EMA50 pour le contexte de tendance.
- M5 : retour vers EMA20 dans ±0,25 ATR14 ; RSI14 entre 50–65 en hausse et 35–50 en baisse.
- M1 : bougie de reprise clôturée qui casse le plus haut précédent (RISE) ou le plus bas précédent (FALL).
- Contrats Rise/Fall strict et Allow Equals ; correspondance API vérifiée : hausse = PUT, baisse = CALL, hausse ou égal = PUTE, baisse ou égal = CALLE. Disponibilité confirmée par contracts_for.
- Durées évaluées séparément : 1, 5 et 15 minutes. La durée est choisie sur l'apprentissage, puis doit réussir le test hors échantillon.
- Préfiltre : au moins 30 résultats décidés en apprentissage et 30 en test, résultat directionnel positif dans les deux étapes. Le test n'est pas utilisé pour classer les durées.
- Payout total minimum : 2× la mise ; 3× préféré. Pour 3 USD de mise : 6 USD minimum, 9 USD préféré.
- L'espérance utilise la borne basse de Wilson du test hors échantillon. Une cotation insuffisante ou une espérance non positive entraîne un refus.
- Statut de la stratégie : recherche / validation Démo, jamais annoncée comme rentable ou garantie.

## Trader, STOP et protections

- Le Trader revalide le signal sur des données fraîches et refuse un signal qui a changé depuis sa détection.
- Les signaux sont consommés une seule fois ; pas de répétition sur la même bougie.
- STOP BOT arrête le Scanner et les nouvelles entrées. Un contrat déjà acheté reste suivi jusqu'à sa clôture confirmée ; STOP ne prétend pas annuler un achat déjà exécuté.
- Une seule position simultanée, aucune Martingale, pause de 30 minutes après une perte.
- Exécution désactivée par défaut. Autorisation possible uniquement en compte Démo avec mise, perte quotidienne, drawdown et nombre maximal de trades configurés.
- Les ordres Réels restent verrouillés.
- Si la réponse d'achat est perdue, le Bot interroge le relevé Deriv et rapproche l'achat par App ID, montant, symbole/direction et heure. Si le résultat reste ambigu, les nouvelles entrées sont bloquées jusqu'à vérification.
- Les abonnements de proposition et de contrat sont libérés après usage/clôture.

## Vérifications locales

- `npm run check` : syntaxe de tous les modules et 27 tests automatisés réussis.
- Démarrage local : `bash start-termux.sh`.
- Routes locales vérifiées : `/health`, `/api/status`, `/` et `/connect`.
- Aucun accès OAuth ni ordre Deriv réel n'a été exécuté depuis l'environnement de développement. La connexion et les ordres Démo doivent encore être vérifiés sur le téléphone avec le compte Deriv de l'utilisateur.

## Travail en cours — bibliothèque de stratégies et classement multi-paires

- Le Scanner Forex évalue désormais chaque paire configurée avec toute la bibliothèque de stratégies, sans affectation stratégie→paire.
- Bibliothèque actuelle : MTF EMA Pullback/RSI/ATR, Breakout M5 + ATR, Mean Reversion Bollinger + RSI.
- Le backtest accepte un identifiant de stratégie ; les durées 1/5/15 minutes sont sélectionnées sur TRAIN puis contrôlées sur TEST hors échantillon.
- Le Scanner conserve la meilleure stratégie statistiquement admissible pour chaque paire, mesure séparément RISE et FALL sur le TEST hors échantillon, choisit le sens/contrat dont les résultats directionnels sont les plus solides, puis classe les paires avec borne de Wilson, résultat net, drawdown et taille d'échantillon.
- Le rapport transmis au Trader contient l'identifiant de la stratégie retenue ; le Trader réévalue ensuite cette même stratégie et attend un nouveau signal.
- L'Auto transmet actuellement une seule meilleure configuration, pas trois marchés concurrents.
- Les contrats intégrés de cette étape sont Rise/Fall strict et Allow Equals (codes API PUT/CALL/PUTE/CALLE). Le Scanner conserve aussi la liste des autres types que Deriv retourne pour chaque symbole, sans les activer tant que leur règlement n'est pas simulé. Les familles Higher/Lower, Touch/No Touch, Digits, Asian, Range, Multipliers, Vanilla, Turbo et Accumulator restent cataloguées en recherche et ne sont pas présentées comme exécutables. Le Scanner ne conserve pour chaque paire que le contrat directionnel sélectionné à partir des résultats OOS RISE/FALL (codes API PUT/CALL) et de la disponibilité confirmée par `contracts_for`. Les autres familles nécessitent un backtest fondé sur leurs propres règles de règlement avant ajout.
- Les stratégies restent marquées RESEARCH_ONLY tant qu'elles n'ont pas été évaluées par l'utilisateur en Démo. Elles peuvent être essayées sur un compte Démo uniquement si l'utilisateur active explicitement l'exécution et configure toutes les limites RiskEngine. Le compte Réel reste interdit.
- Vérification locale au jalon précédent : 31 tests réussis. Aucun test live Deriv ni aucune preuve de rentabilité n'est revendiqué.

## Ajustements de cette livraison de développement

- Les statistiques du backtest contiennent désormais les résultats séparés RISE et FALL pour TRAIN et TEST.
- Le Scanner exige au moins 15 décisions hors échantillon positives dans le sens retenu, choisit le sens selon les performances directionnelles (ou le signal actuel s'il est cohérent avec un sens OOS positif), puis ne transmet au Trader que le contrat correspondant.
- La carte du Scanner affiche le contrat directionnel retenu, la stratégie, la durée et les statistiques OOS directionnelles.
- Correction critique de la convention Deriv : la stratégie émet désormais RISE/FALL sémantique ; l'adaptateur traduit RISE→CALL, FALL→PUT, RISE_OR_EQUAL→CALLE, FALL_OR_EQUAL→PUTE. Les tests empêchent une inversion de sens.
- Le Trader revalide la durée exacte retenue par le Scanner et le résultat OOS du code de contrat exact (PUT/CALL/PUTE/CALLE), sans choisir une autre durée au dernier moment.
- Le Trader accepte les stratégies RESEARCH_ONLY pour un essai explicitement autorisé en compte Démo ; l'autorisation réelle demeure impossible. L'utilisateur effectue la validation pratique Démo.
- `npm run check` : 34 tests réussis après correction de la correspondance RISE/FALL et intégration des variantes Allow Equals.


## Mise à jour technique 1.6 — correction Deriv et contrats directionnels

- Correction de la sémantique : les stratégies produisent maintenant `RISE` ou `FALL`, jamais les codes API ambigus `CALL`/`PUT`. Ancienne correspondance erronée, corrigée en 1.9.2 : la convention officielle est `RISE → CALL`, `FALL → PUT`, `RISE + égal → CALLE`, `FALL + égal → PUTE`.
- Le catalogue local couvre les 35 valeurs `contract_type` du schéma Proposal Deriv consulté. `contracts_for` reste la seule confirmation qu'un type est disponible pour un symbole donné ; les types inconnus renvoyés par Deriv sont conservés comme non classés au lieu d'être silencieusement ignorés.
- Le Trader prend en charge les quatre variantes Rise/Fall (strict et Allow Equals). Le Scanner calcule les statistiques OOS séparément pour chaque code, choisit le code réellement disponible et profitable sur l'échantillon, et le Trader revalide exactement ce code et la durée sélectionnée avant de demander la proposition.
- La réconciliation d'un achat incertain vérifie aussi le code de contrat exact, y compris `PUTE` et `CALLE`.
- Les familles Higher/Lower, Touch/No Touch, Digits, Asian, Range, Multipliers, Vanilla, Turbo, Reset, Tick, Run et Accumulator sont répertoriées mais restent non exécutables tant que leurs paramètres, données historiques, règles de règlement, backtests dédiés et contrôles Trader ne sont pas implémentés. Elles ne sont pas présentées comme prêtes.
- Vérification locale : `npm run check` — 35 tests réussis ; serveur local : `/health` et `/` répondent HTTP 200. Aucun test authentifié Deriv, aucune proposition réelle et aucune rentabilité ne sont revendiqués.


## Livraison 1.7.0 — trois familles Forex avec règlements distincts

- Ajout d'un backtest contractuel dédié : Rise/Fall, Higher/Lower, Touch/No Touch.
- Higher/Lower : règlement strict à l'échéance au-delà/en deçà d'une barrière relative.
- Touch/No Touch : règlement basé sur le franchissement de la barrière par les extrêmes OHLC pendant la durée, pas uniquement sur le prix final.
- Barrières relatives dérivées de l'ATR14 M5, quantifiées selon `pip_size`, avec signe vérifié avant proposition.
- Scanner : comparaison des contrats réellement disponibles via `contracts_for`, de chaque stratégie, durée et multiple de barrière.
- Anti-surapprentissage : sélection du contrat/durée/barrière sur TRAIN uniquement ; une seule configuration est ensuite validée sur TEST. Le classement des stratégies utilise le score TRAIN, pas le score TEST.
- Trader : revalide la stratégie, la direction, le type de contrat exact, le backtest contractuel et la barrière sur données fraîches avant de demander une proposition streamée.
- Multipliers et autres familles restent exclus de l'exécution. Synthetic reste Phase 2.
- Tests locaux : `npm run check` — 41 tests réussis. Aucune validation live Deriv ni preuve de rentabilité n'est revendiquée.


## 1.7.1 — Correctifs suite au premier essai mobile

- Ajout du chargement de l'historique OHLC au graphique ; affichage de bougies historiques lorsque le marché est fermé si Deriv retourne les données.
- Correction du passage symbole/objet lors du changement de moteur et rechargement de l'historique lors du changement de timeframe.
- Diagnostics persistants pour compte non authentifié et marchés fermés ; compteurs de scan renseignés.
- Auto ralenti à 60 minutes lorsque toutes les paires Forex sont fermées.
- Résumé OOS de chaque stratégie retenue visible dans les résultats du Scanner.
- Garde-fou contre les demandes OTP répétées lorsqu’un WebSocket de compte est déjà ouvert ou en cours d’ouverture.


## 1.8.0 — Recherche historique week-end

- Ajout d'un parcours distinct de recherche historique lorsque `active_symbols` indique que toutes les paires Forex prioritaires sont fermées.
- La recherche publique récupère `contracts_for` et les historiques M1/M5/M15, puis compare les trois stratégies et les familles contractuelles supportées avec sélection TRAIN et validation TEST chronologique.
- Résultats détaillés affichés dans un panneau dédié, sans autorisation de sélection Trader ni d'exécution.
- Mode Auto autorisé à démarrer la recherche historique sans compte connecté pendant la fermeture. Le compte Démo authentifié reste indispensable pour le scan live et toute exécution Démo.
- Les erreurs et données insuffisantes sont affichées explicitement ; aucune performance manquante n'est remplacée par une estimation.


## 1.8.1 — séparation recherche week-end / Trader
- Le rapport de recherche historique reste visible également lorsque le scan est lancé depuis Auto.
- Le rapport résume les configurations OOS validées, les échantillons insuffisants et les erreurs de données.
- Les résultats précisent que le net affiché est exprimé en unités simulées et non en USD ; spread, payout, latence et exécution ne sont pas simulés.
- Garde de sécurité : le Trader refuse tout démarrage si un marché n'est pas explicitement déclaré ouvert par Deriv.
- Synthetic reste désactivé dans Phase 1 ; pas de trading Synthetic tant que son moteur dédié n'est pas développé et validé.


## 1.8.2 — fiabilité du flux public et périmètre contrats

- Capture de l’instance WebSocket exacte dans les callbacks message/ouverture/fermeture/erreur ; rejet des requêtes en attente sur le socket réellement fermé.
- Reconnexion et nouvelle tentative unique des requêtes publiques en cas de perte de transport.
- Séquencement des historiques M1/M5/M15 et traitement d’un seul marché à la fois pour réduire la contention sur le WebSocket public.
- Catalogue Forex limité à huit types des trois familles autorisées ; les types inconnus, Multipliers et autres familles ne peuvent plus entrer dans la sélection Forex ni apparaître comme contrats candidats.
- Compteur week-end corrigé pour afficher les marchés fermés analysés.
- Seuils statistiques inchangés.


## 1.8.3 — historique paginé et diagnostics fidèles
- Pagination de l'historique OHLC public Deriv : jusqu'à 20 000 M1, 5 000 M5 et 2 500 M15 par paire.
- Fusion chronologique, déduplication, filtrage OHLC et conservation des seules bougies clôturées.
- Backtest multi-sessions : interruptions hebdomadaires autorisées dans les séries, mais aucune fenêtre d'expiration ne peut traverser un trou de cotation ; les petits trous intraseance restent invalidants.
- Ajout de `bestObserved` pour rapporter les vrais volumes de décisions TRAIN, même lorsque le candidat échoue au filtre de rentabilité. Ce champ est strictement diagnostique et ne peut sélectionner une configuration pour le Trader.
- Rapport enrichi des volumes historiques et des statistiques TRAIN/TEST ; libellé du compteur clarifié en couples paire/contrat.
- Cache PWA versionné pour forcer le chargement des nouveaux scripts.


## 1.8.4 — correction pagination des pages courtes

- Correction du défaut qui interrompait la pagination dès qu'une réponse contenait moins de bougies que le champ `count` demandé.
- La pagination continue désormais sur des pages courtes si le curseur `end = oldest_epoch - 1` progresse.
- Protection contre les pages vides, epochs invalides, pages répétées et boucle de pagination non progressive.
- Le nombre de pages M1/M5/M15 est affiché dans le rapport week-end pour auditer la récupération réelle.
- Tests dédiés : plusieurs pages courtes cumulées jusqu'à atteindre la cible ; arrêt sur curseur qui ne progresse plus.
- Aucun changement des seuils TRAIN/TEST, des stratégies, des contrats autorisés ou des limites d'exécution.


## 1.8.5 — Professional Research & Validation
- Qualité M1/M5/M15 : comptage des bougies valides, invalides, dupliquées, non clôturées, trous intraday, taux manquant, interruptions longues exclues et couverture UTC.
- Walk-forward à trois fenêtres chronologiques successives avec apprentissage croissant, validation sur bloc futur et consensus stable contrat/durée/direction.
- Classement provisoire des stratégies par net directionnel simulé, drawdown et borne de Wilson ; aucun résultat n'est converti en USD sans payout observé.
- Calcul d'espérance nette prudent sur proposition Deriv live : payout total, gain/perte net, break-even et rendement attendu par mise.
- Journal par huit types de contrats autorisés, avec statut `NOT_AVAILABLE`, `NOT_EVALUATED` ou motif de rejet TRAIN/TEST.
- Scan et Trader utilisent l'historique paginé profond et contrôlent la fraîcheur de la dernière bougie M1 ; le Trader refait la validation walk-forward exacte avant proposition/achat.
- Cache PWA incrémenté pour charger `forex-research.js` et les nouveaux scripts.

\n\n## 1.8.6 — corrections du rapport de recherche\n- Le rapport affiche `n/d` pour la borne de Wilson lorsqu'aucune décision TEST n'existe ; il ne produit plus `NaN %`.\n- Le classement ne donne plus de rang aux stratégies qui n'ont aucune décision TEST observée. Les rangs provisoires ne concernent que les stratégies avec un échantillon TEST réel.\n- Ajout de tests couvrant l'absence totale de décisions et le classement des seuls échantillons observés.\n- Cache PWA incrémenté afin que le navigateur charge les scripts corrigés.\n- Aucun seuil statistique, signal, contrat, règle d'achat ou permission d'exécution n'a été assoupli.\n
## Version 1.8.7 — fondations Scanner recommandation et recherche Synthetic

- Ajout d'un moteur de décision de recommandation séparé de l'exécution : il refuse les propositions anciennes (> 5 s), les données dégradées, l'absence de validation walk-forward, les échantillons TEST < 100 et toute espérance prudente non positive.
- La sortie distingue `HUMAN_REVIEW_REQUIRED` et `NO_RECOMMENDATION`; elle déclare toujours `executionAuthorized: false`.
- Ajout d'une bibliothèque de recherche Synthetic indépendante du Forex : momentum de ticks, structure de séquences Step et déviation/réversion de ticks.
- Les sorties Synthetic sont exclusivement `RESEARCH_CANDIDATE` ou `NO_SIGNAL`; aucune fonction ne peut acheter ou autoriser le Trader.
- Ces modules constituent des fondations testées. Ils ne signifient pas que le moteur Synthetic est activé ni que les stratégies sont validées rentables. L'intégration du Scanner/UI et la validation prospective démo restent des étapes ultérieures.

- Suppression du filtre arbitraire `payout >= 2x` dans l'économie Forex et la validation du ticket : la décision repose sur la borne basse de réussite comparée au seuil de rentabilité calculé depuis la proposition live et sur l'espérance prudente nette.
- Le classement Scanner ne donne plus de bonus mécanique à un multiplicateur de payout élevé ; il intègre l'espérance prudente issue du prix live.
- Tests de non-régression confirmant qu'un payout inférieur à 2x peut rester admissible uniquement si l'évidence OOS prudente dépasse le seuil de rentabilité.


## 1.8.8 — socle de recherche tick Synthetic

- Ajout d'un backtest directionnel chronologique indépendant pour les stratégies Synthetic à ticks.
- Les décisions sont calculées avec les ticks disponibles jusqu'au moment du signal ; l'issue utilise uniquement les ticks futurs après l'horizon configuré.
- Séparation TRAIN/TEST chronologique, borne basse de Wilson à 95 %, contrôles d'intégrité et d'échantillon.
- Aucune simulation de règlement Deriv, aucun payout supposé, aucun résultat USD et aucune connexion à l'exécution. `executionAuthorized=false`.
- Cette livraison ne déclare pas le moteur Synthetic prêt au trading : restent à intégrer le scanner live ticks, le catalogue `contracts_for`, les propositions live, les backtests par règlement Rise/Fall/Higher/Lower/Touch/No Touch, le ticket, le trader, le journal et la validation démo prospective.

- Vérification locale 1.8.8 : `npm run check` — 78 tests réussis, 0 échec. Tests locaux uniquement ; aucune session Deriv authentifiée ni achat n'a été réalisé.


## 1.8.9 — Quantitative ticket foundation
- Mise de référence fixe 2 pour le Scanner, découplée de la mise personnelle.
- Intégration du moteur de recommandation au chemin de scan et filtre de qualité statistique renforcé (TEST >= 100).
- Sélecteur de configurations issues du Scanner et sélection d’un seul marché/configuration par session.
- Liste blanche d’exécution resserrée à Forex PUT/CALL strict, 1/5/15 minutes ; autres familles restent verrouillées.
- Nouveau validateur de ticket avec compte Démo, fraîcheur du scan, version whitelist, contrats Deriv et plafond de mise.
- Cache PWA mis à jour. Validation locale : 83/83 tests. Tests Deriv Démo et mobile toujours requis.


## 1.9.0 — Scanner Radar & Rapport

- Ajout d’un grand modal radar animé : balayage circulaire, repères de marchés, progression et journal horodaté.
- Ajout d’un rapport modal séparé avec synthèse, configurations admissibles, métriques de recherche et raisons de refus.
- Sélection d’une configuration directement depuis le rapport ; le formulaire Trader reste le point de validation de la mise et du ticket.
- Les trois marchés Synthetic sont affichés mais explicitement non analysés tant que leur moteur n’est pas intégré. Aucun payout ni résultat Synthetic n’est inventé.
- Cache PWA v25.
- Vérification locale : 83 tests réussis. Les essais navigateur Android et Deriv Démo restent à effectuer.


## 1.9.1 — Recherche Synthetic et journal persistant

- Intégration du Scanner Synthetic en mode recherche directionnelle : découverte active_symbols, vérification contracts_for, récupération ticks_history, stratégies séparées et horizons 5/10 ticks, métriques TRAIN/TEST et borne de Wilson.
- Les rapports Synthetic restent NON VALIDÉS ; aucun payout, règlement, espérance ou ordre n’est simulé. Le Trader et le mode Auto Synthetic restent bloqués.
- Journal serveur append-only isolé par compte, restauration des trades ouverts depuis les événements et exports CSV/JSON des rapports Scanner et de l’historique.
- Tests : 94 réussis, 0 échec. Smoke serveur : health 200 ; journal sans compte 401. Pas de test Deriv Démo ou Android revendiqué.


## 1.9.2 — correction contractuelle et durcissement Trader

- Correction critique fondée sur les exemples `longcode` de la documentation officielle Deriv : `CALL` correspond à Rise (prix final strictement supérieur), `PUT` à Fall (prix final strictement inférieur). `CALLE` correspond à Rise or Equal et `PUTE` à Fall or Equal.
- Correction des règles de règlement, du backtest, du catalogue, de la proposition, du ticket et du rapprochement d’achat incertain. Égalité perdante pour CALL/PUT strict ; égalité gagnante pour CALLE/PUTE.
- Statut `exchange_is_open` inconnu ou marché suspendu : refus par défaut. active_symbols passe en mode `full`; le Trader rafraîchit le statut du marché et recontrôle contracts_for avant l’achat.
- Proposition fraîche sous seuil configurable, ticket à TTL configurable, mise à deux décimales, achat plafonné strictement à la mise utilisateur.
- Limites de session configurables : 1 trade et 60 minutes par défaut ; arrêt sur marché fermé, limite financière, durée, nombre de trades ou comptabilité incertaine.
- Journalisation des états de session, signaux acceptés/refusés, propositions, achats confirmés, latences et règlements.
- Synthetic : backtest contractuel Rise/Fall sur ticks, TRAIN/TEST chronologique, décisions non chevauchantes et propositions live à mise de référence. Exécution toujours bloquée et label NON VALIDÉ.
- Machine à états Trader explicite et testée ; reprise après règlement sur le même ticket/configuration si les limites de session le permettent, sans nouveau scan automatique.
- Cache PWA v30.


## 1.9.3 — diagnostics quantitatifs et résilience
- Diagnostics ATR14 et régime sur M1/M5/M15, qualité OHLC dégradée si epochs désordonnés/doublons ; diagnostic tick Synthetic distinct et volatilité prédéfinie.
- Rapport enrichi des durées `contracts_for`, payout, gain net et break-even à partir de propositions live uniquement.
- File locale du journal et synchronisation après reconnexion ; journal serveur sérialisé, `fsync` et idempotence `eventId`.
- Agrégations par session/configuration/étiquette ; séparation stricte des résultats TEST MÉCANIQUE.
- Module de déclenchement mécanique Synthetic isolé et simulateur d’intégration Deriv couvrant parcours nominal, refus, coupure réseau et achat incertain.
- Cache PWA v31 ; 143 tests locaux réussis. Pas de transaction Demo ni de test Android revendiqué.


## 1.9.4 — recherche quantitative V2

- Diagnostics de régime Forex supplémentaires : ADX14, efficacité de Kaufman, ATR relatif, pente normalisée et matrice de contexte des trois familles.
- Trois prototypes Synthetic V2 spécialisés ticks ajoutés et intégrés à la boucle de recherche déjà présente.
- Aucune autorisation d'exécution n'est ajoutée ; les résultats restent NON VALIDÉ.
- Cache PWA renouvelé en v32.


## 1.9.5 — orchestration du scan des six marchés
- Le bouton Scanner lance successivement les trois paires Forex puis les trois marchés Synthetic.
- Les collections et rapports des deux moteurs restent indépendants.
- Le rapport global affiche les deux familles et garde Synthetic non exécutable.
- Cache PWA renouvelé en v33.
