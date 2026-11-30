# leoGoldX 1.9.17 — classement historique, ticket Bot et protocole Démo

## Base
- Développée à partir de `LEOGOLDX_1.9.16_GLOBAL_SCANNER_HISTORY_TERMUX.zip`.
- Les moteurs Forex et Synthetic restent séparés ; le classement final peut comparer leurs configurations compatibles sans mélanger leurs règles ni les contrats.

## 1. Moteur historique renforcé
- Les cycles manuels complets sont archivés après le classement ; un scan ne peut donc pas utiliser ses propres résultats pour se valider.
- Le Scanner manuel lit les fenêtres UTC daily, weekly, monthly et yearly.
- Les statistiques répétées du même backtest restent une seule preuve statistique : les cycles distincts sont comptés séparément.
- Ajout d'une série prospective séparée des contrats réellement achetés par le Bot en Démo et confirmés réglés par Deriv.
- Les résultats prospectifs sont associés au ticket exact via `contract_id` + événement `trade.opened`, puis `trade.closed`. Le calcul historique lit le journal append-only complet (cache mémoire invalidé quand le fichier change), pas seulement les 5 000 événements affichés dans l'interface.
- Seuls les trades explicitement marqués `accountType: DÉMO` et `demoOnly: true`, avec résultat financier confirmé, sont inclus. Les contrats ouverts, les achats ambigus et les anciens événements non marqués sont exclus.
- Les contrats sont dédupliqués par identifiant. Les quatre fenêtres peuvent contenir les mêmes contrats ; le classement fusionne les identifiants et ne les recompte pas.
- Les performances prospectives Démo sont présentées séparément des backtests/walk-forward. Elles influencent le score lorsque l'échantillon prospectif atteint cinq contrats réglés ; elles ne remplacent jamais les filtres de robustesse historiques.

## 2. Scanner manuel — sélection automatique principale
- Compare les candidats Forex et Synthetic provenant des six marchés ciblés.
- Vérifie marché ouvert, contrat exact présent dans `contracts_for`, walk-forward validé, TEST positif, proposition/économie live positive et historique suffisant.
- Exige au moins deux cycles Global distincts pour éviter de recommander sur un unique cycle archivé.
- Compare la dernière preuve de recherche, la fraîcheur, le nombre de signaux, le win rate et le net de recherche ; intègre séparément les résultats des contrats Démo réglés.
- Sélectionne une seule configuration principale et une réserve ; si les seuils ne sont pas atteints, affiche `AUCUNE CONFIGURATION PRINCIPALE` et laisse le Bot désarmé.
- Le scan manuel archive ses propres résultats après la décision pour ne pas se valider lui-même.

## 3. Rapport → ticket → Bot
- Le ticket reprend automatiquement le marché, moteur, stratégie, direction, type de contrat, famille, durée/unité, barrière et paramètres de stratégie sélectionnés.
- Le ticket embarque une copie de la définition enregistrée de la stratégie et l'identifiant de la fonction d'exécution attendue (`evaluateForexStrategy` ou `evaluateSyntheticTickStrategy`).
- Avant d'armer le Bot, la configuration est vérifiée contre la bibliothèque de stratégies correspondant au moteur. Une stratégie absente, incohérente ou d'un autre moteur est refusée.
- Le Bot surveille le symbole et l'identifiant de stratégie présents dans le ticket approuvé ; il n'effectue pas de remplacement silencieux.
- Le signal du scan est ignoré. Le Bot doit détecter un nouveau signal, revalider le marché, le contrat, la durée, le walk-forward courant, la proposition Deriv, l'économie et le RiskEngine avant tout achat.
- Le snapshot exact du ticket est conservé dans la session et dans les journaux.

## 4. Achats et règlements Deriv
- Ajout d'une normalisation défensive de la confirmation `buy` : un `contract_id` valide est obligatoire.
- Ajout d'une normalisation des événements `proposal_open_contract` : contrat ouvert, won, lost, sold ou expired ; résultat financier absent = comptabilité incertaine et blocage des nouvelles entrées.
- Une mise à jour de règlement dupliquée ne doit pas compter deux fois le résultat.
- Les achats sans ACK restent soumis à la réconciliation du relevé ; aucune seconde demande d'achat n'est envoyée tant que l'état demeure incertain.
- Ajout de tests de simulation du protocole Démo : proposition → achat confirmé → contrat ouvert → règlement, résultat positif/négatif, absence de profit et timeout d'achat.

## Limites de validation
- Les 241 tests automatisés réussissent.
- Les tests de cycle d'achat/règlement sont des simulations déterministes du protocole et des messages Deriv ; ils ne constituent pas un achat réel sur l'infrastructure Deriv.
- Aucun accès à un compte Deriv Démo authentifié n'a été fourni pendant cette construction : l'end-to-end distant (proposition réelle, achat réel Démo et règlement reçu depuis Deriv) reste à exécuter par l'utilisateur sur son compte Démo.
- Aucun ordre Réel n'est autorisé. Les stratégies restent des candidats de recherche ; la recommandation n'est jamais une garantie de gain.
- Le Scanner Global continue de dépendre de la PWA ouverte au premier plan et de la connexion Deriv. Le serveur Termux conserve les données, mais cette version ne revendique pas un worker Deriv autonome lorsque l'application est fermée.

## Vérification
```bash
npm run check
npm run start:termux
```

## Version
- Application : `1.9.17`
- Cache PWA : `leogoldx-shell-v51`
- Tests automatisés : `241 passed, 0 failed`
