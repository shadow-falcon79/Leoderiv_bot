# Rapport de livraison — leoGoldX 1.9.0

Date : 22 novembre 2026  
Base : `LEOGOLDX_PHASE1_FOREX_1.8.8_TERMUX.zip`  
Version livrée : `1.9.0-radar-report-interface`

## 1. Objectif de cette étape

Corriger le découplage Scanner / mise personnelle, intégrer la couche de recommandation au parcours Forex et rendre le choix d'une configuration explicite avant l'armement du Trader. Cette étape ne prétend pas terminer l'ensemble du cahier des charges.

## 2. Fichiers modifiés

- `package.json` — version harmonisée et contrôle syntaxique du nouveau module.
- `public/app.js` — intégration de la recommandation, mise de référence fixe, sélecteur de configurations, sélection d'une seule configuration, création et contrôle du ticket.
- `public/index.html` — explication claire de la séparation entre mise de référence et mise personnelle.
- `public/style.css` — présentation mobile du sélecteur de configuration.
- `public/session-ticket.js` — nouveau validateur de ticket de session.
- `public/service-worker.js` — cache PWA versionné et ajout des modules importés.
- `tests/session-ticket.test.mjs` — tests du ticket.
- `README.md`, `docs/ARCHITECTURE_MODES.md`, `docs/PHASE1_CHANGELOG.md` — documentation actualisée.

## 3. Problèmes corrigés

1. Le Scanner lisait auparavant `riskStake` et utilisait cette valeur pour les propositions de recherche. Il utilise maintenant une mise de référence fixe de 2 unités de devise du compte. La mise personnelle ne participe plus au scan ni au classement.
2. Le module `scanner-recommendation.js` n'était pas appelé depuis le parcours principal. Il est maintenant intégré après le walk-forward et la proposition live.
3. Le rapport n'offrait pas de choix explicite entre les configurations stratégie/contrat/durée comparées. Un sélecteur est maintenant affiché pour chaque marché retenu.
4. Le formulaire permettait de sélectionner plusieurs marchés, alors que la Partie 19 impose un seul marché armé à la fois. Une seule configuration est désormais sélectionnable par session.
5. Un nouveau contrôle de ticket vérifie l'identifiant et l'âge du scan, la version de whitelist, le compte Démo, l'état ouvert du marché, le contrat présent dans `contracts_for`, la durée, la devise et la mise plafonnée.
6. La liste blanche d'exécution est ramenée aux contrats Forex Rise/Fall strict PUT/CALL et durées 1, 5 ou 15 minutes, en cohérence avec les statuts ACTIF/VERROUILLÉ de la Partie 19. Les autres familles ne sont pas activées par simple présence dans le catalogue.
7. Les paramètres de risque sont verrouillés pendant la session ; le Trader utilise la politique capturée à l'armement.

## 4. Tests exécutés

Environnement : Node.js v22.16.0.

Commande : `npm run check`

Résultat :

- Syntaxe des modules vérifiés : réussie.
- Tests : 83 réussis.
- Échecs : 0.
- Ignorés : 0.

Tests serveur local :

- `GET /health` : HTTP 200.
- `GET /` : HTTP 200.

## 5. Fonctions terminées dans ce lot

- Séparation technique entre mise de référence du scan et mise personnelle.
- Couche de recommandation connectée au Scanner Forex.
- Choix manuel d'une configuration parmi les candidats comparés.
- Restriction à un ticket/configuration par session.
- Validateur de ticket testé unitairement.
- Verrouillage de la mise et des limites après armement.
- Harmonisation du numéro de version et cache PWA mis à jour.

## 6. Fonctions non terminées

- Scanner Synthetic complet : non intégré ; aucun ordre Synthetic permis.
- Recherche contractuelle Synthetic : non terminée.
- Persistance serveur du journal, sauvegarde/restauration et exports : non terminées ; le stockage existant n'a pas été remplacé.
- Auto selon tous les scénarios de la Partie 11 : non validé de bout en bout.
- Vérification des types Higher/Lower, Touch/No Touch, Allow Equals, barrières et durées sur Deriv Démo : non terminée ; ces types restent verrouillés.
- Validation de toutes les bornes de durée réelles sur chaque réponse `contracts_for` : contrôle ajouté lorsqu'elles sont retournées sous forme numérique ; tests API spécifiques encore requis.
- OAuth réel, compte Démo, propositions live, achats, suivi et règlement : non testés dans cet environnement.
- Tests sur Android/Termux et affichage mobile réel : non effectués sur l'appareil de l'utilisateur.

## 7. Risques et limites

- Les 83 tests sont des tests automatisés locaux, pas une preuve de rentabilité.
- La couche de recommandation utilise une borne statistique prudente et impose au moins 100 décisions TEST ; cela ne neutralise pas à lui seul la dépendance temporelle, les biais de sélection ou le risque de surapprentissage.
- La mise de référence de 2 unités sert uniquement à comparer les propositions pendant le scan. Le Trader doit toujours demander une nouvelle proposition avec la mise personnelle exacte.
- Le compte Réel est refusé pour armer le ticket ; l'exécution reste désactivée par défaut et dépend des protections existantes.

## 8. Prochaine étape recommandée

P0/P1 : effectuer une revue d'intégration du parcours Forex complet, puis préparer un protocole de validation Démo sans achat automatique initial : OAuth, compte virtuel, `active_symbols`, `contracts_for`, propositions strict PUT/CALL, fraîcheur, journal, puis achat minimal contrôlé uniquement après confirmation de tous les garde-fous.


## Addendum 1.9.0 — Interface Scanner

- `public/index.html` : deux panneaux modaux indépendants, Radar et Rapport.
- `public/style.css` : radar circulaire animé, balayage conique, repères de marchés, journal sombre et cartes de rapport responsive.
- `public/app.js` : ouverture/fermeture des panneaux, journal horodaté lié aux étapes du scan, progression, synthèse des résultats et sélection depuis le rapport.
- `public/service-worker.js` : cache v25.

Limite : la visualisation couvre six emplacements, mais le moteur actuellement exécuté ne traite que les trois paires Forex. Les trois Synthetic sont marqués non analysés. La validation visuelle réelle sur Android n’a pas été possible dans cet environnement.
