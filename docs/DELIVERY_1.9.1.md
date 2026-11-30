# Rapport de livraison — leoGoldX 1.9.1

Date : 22 novembre 2026
Base : archive 1.9.0 (`LEOGOLDX_1.9.0_TERMUX.zip`), extraite et modifiée en place. Aucun redémarrage de projet.

## Objectifs de l’étape

1. Commencer l’intégration réelle du moteur Synthetic dans le Scanner, sans ouvrir prématurément le Trader.
2. Ajouter un journal durable côté serveur, séparé par compte Deriv.
3. Permettre l’export des rapports Scanner et de l’historique des trades.

## Fichiers modifiés / ajoutés

- `server.mjs` : routes `GET/POST /api/journal`, validation, séparation par compte via empreinte SHA-256, statut de version 1.9.1.
- `public/journal-store.js` : stockage append-only JSONL, validation des événements, lecture tolérante aux lignes endommagées et retrait des identifiants de compte/jetons des payloads persistés.
- `public/app.js` : synchronisation/restauration du journal, événements d’ouverture/clôture/scan, exports CSV/JSON, intégration du scanner Synthetic directionnel.
- `public/service-worker.js` : cache v26 et ajout de `journal-store.js`.
- `public/index.html`, `public/style.css` : commandes d’export dans le rapport.
- `tests/journal-store.test.mjs`, `tests/synthetic-integration-ui.test.mjs`, mise à jour de `tests/scanner-ui.test.mjs`.
- `package.json`, `README.md`, `docs/PHASE1_CHANGELOG.md`, `.gitignore`.

## Moteur Synthetic : terminé dans cette étape

Le Scanner sélectionné en mode Synthetic :
- découvre les trois marchés par leurs noms reçus dans `active_symbols` ;
- vérifie la réponse `contracts_for` ;
- demande jusqu’à 5 000 ticks via `ticks_history` ;
- vérifie le volume, les prix et la chronologie via le module de recherche ;
- teste les stratégies compatibles sur 5 et 10 ticks ;
- sépare chronologiquement TRAIN et TEST ;
- affiche le nombre de ticks, les contrats découverts, les échantillons et les statistiques directionnelles ;
- marque explicitement les résultats NON VALIDÉS.

**Non terminé :** le module actuel ne simule pas le règlement réel des contrats Deriv. Il n’utilise pas de proposition live pour mesurer le payout, ne calcule pas d’espérance contractuelle et ne passe pas au RiskEngine. `filterContractsForEngine('synthetic')` et `startTrader` maintiennent l’exécution Synthetic bloquée. Le mode Auto Synthetic est refusé.

## Journal serveur et exports

- Les événements sont ajoutés à `data/journal.jsonl` et ne remplacent pas les lignes précédentes.
- Le journal est séparé par compte à l’aide d’une empreinte SHA-256 ; les identifiants de compte, login IDs et jetons sont retirés des payloads persistés.
- Les événements d’ouverture et de clôture permettent de reconstruire l’historique et les contrats encore ouverts au retour de la session, sous réserve que le serveur local et son dossier `data/` soient conservés.
- Les rapports Scanner et les trades peuvent être exportés en CSV ou JSON depuis l’interface.
- `localStorage` reste un cache de secours et conserve encore les paramètres de session ; la migration de toutes les données locales n’est pas terminée.

## Tests exécutés

- `npm run check` : **94 tests réussis, 0 échec, 0 ignoré**.
- `node --check server.mjs`, `public/app.js`, `public/journal-store.js` et les modules du projet : inclus dans `npm run check`.
- `GET /health` : HTTP 200, phase 1.9.1.
- `GET /api/journal` sans compte Deriv sélectionné : HTTP 401, refus attendu.
- Test du stockage sur fichiers temporaires : append, séparation par compte, limite de lecture, ligne JSON endommagée, validations : réussi.

## Trader Forex : état

Le code de surveillance et d’exécution Forex existant est conservé : signal postérieur à l’armement, nouvelle proposition, contrôle économique, RiskEngine, achat Démo et suivi du contrat. Cependant, aucun parcours OAuth + WebSocket + proposition + achat + règlement n’a été exécuté sur un compte Deriv Démo réel dans cet environnement. Il est donc **non certifié de bout en bout**. Les essais Android/Termux sur appareil réel restent également à faire.

## État global honnête

| Domaine | État 1.9.1 |
|---|---|
| Interface radar / rapport | Présente, tests de structure réussis ; rendu Android non validé |
| Scanner Forex | Intégré ; validation Deriv Démo complète restante |
| Trader Forex | Code intégré, parcours réel Démo non certifié |
| Scanner Synthetic | Recherche directionnelle live intégrée, NON VALIDÉE |
| Trader Synthetic | Bloqué volontairement |
| Journal serveur | Ajout append-only, tests unitaires réussis ; persistance sur appareil à vérifier |
| Exports | CSV/JSON Scanner et trades ajoutés ; tests navigateur Android restants |
| Validation Android réelle | Non effectuée |

## Prochaine étape

1. Ajouter une simulation contractuelle Synthetic fondée sur les règles exactes de règlement et les propositions Deriv.
2. Valider chaque famille et durée avec `contracts_for` et les réponses de proposition réelles.
3. Développer le ticket Synthetic, le RiskEngine spécifique et le suivi Démo, toujours sans réutiliser les hypothèses Forex.
4. Faire une campagne de test Forex sur compte Démo et Android : OAuth, compte virtuel, signal frais, proposition, achat minimal, règlement, redémarrage et restauration.
5. Finaliser les rapports complets et la migration de l’historique local vers le journal serveur.
