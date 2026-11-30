# leoGoldX 1.9.18 — reprise historique et synchronisation des marchés

## Base
- Développée depuis `LEOGOLDX_1.9.17_HISTORICAL_RANKING_DEMO_TERMUX.zip`.

## 1. Archive durable des données de marché
- Nouveau stockage append-only `data/global-market-history.jsonl`.
- Cloisonnement par compte Deriv haché, symbole et timeframe.
- Bougies Forex M1/M5/M15 et ticks Synthetic archivés séparément.
- Déduplication par epoch ; les redémarrages et scans répétés ne multiplient pas les observations brutes.
- Contrôle de structure des données, limite de taille de lot et écriture synchronisée sur disque.
- API locale de lecture/écriture protégée par l'authentification de compte et la validation d'origine des mutations.

## 2. Reprise après fermeture / interruption
- Le scanner lit le dernier epoch synchronisé avant de demander les données.
- La pagination récente s'arrête lorsque le checkpoint précédent est retrouvé.
- Les points récupérés sont fusionnés dans l'archive, puis la fenêtre persistée est transmise au moteur de recherche.
- Le délai depuis la dernière synchronisation et l'epoch de reprise sont conservés dans les diagnostics.
- Après authentification, un cycle démarre rapidement ; les cycles suivants sont espacés de six heures.
- Au retour d'une PWA redevenue visible, le scanner déclenche une reprise immédiate.
- Lorsque la PWA ou Termux est arrêté, le scanner ne tourne pas en arrière-plan ; il reprend uniquement au redémarrage/reconnexion.

## 3. Limites de collecte explicites
- Forex : plafond de recherche actuel 20 000 bougies M1, 5 000 M5 et 2 500 M15 par marché.
- Synthetic : jusqu'à 25 000 ticks collectés par marché au premier remplissage ; 5 000 ticks récents sont transmis à la recherche.
- Ces budgets bornent les requêtes et la charge Termux. Ils ne signifient pas que tout l'historique Deriv disponible a été récupéré.
- Pour les interruptions exceptionnellement longues dépassant le budget de pagination d'un cycle, une reprise supplémentaire est nécessaire ; la couverture doit être lue dans les checkpoints, pas supposée complète.

## 4. Scanner manuel et Bot
- Le classement historique 1.9.17 est conservé : preuves walk-forward, archives quantitatives et résultats de contrats Démo réglés restent des flux distincts.
- La recommandation ne s'autorise pas à elle-même ; le scan manuel archive ses résultats après le classement.
- Le ticket conserve la définition de stratégie, le marché, le contrat, la direction, la durée et les paramètres de barrière.
- Le Bot continue à attendre un nouveau signal et une proposition Deriv fraîche ; aucun achat n'est déclenché par la fin d'un scan.
- Démo uniquement ; compte Réel bloqué.

## 5. Tests
- Tests unitaires ajoutés pour la persistance, l'isolation par compte, la déduplication, les checkpoints et la pagination d'arrêt au checkpoint.
- `npm run check` : 246 tests réussis, 0 échec.
- Aucun achat Deriv distant n'a été exécuté par cette livraison. Les tests locaux ne remplacent pas le test end-to-end sur un compte Démo authentifié.

## 6. Ce que cette version ne prétend pas faire
- Elle ne fait pas tourner JavaScript lorsque la PWA et le serveur Termux sont arrêtés. Elle conserve les données et reprend à la reconnexion.
- Elle n'affirme pas avoir récupéré tout l'historique à vie de Deriv : les budgets de collecte sont bornés et documentés.
- Elle n'ajoute pas de nouvelle stratégie ni ne certifie les stratégies actuelles comme institutionnelles/profitables. Les bibliothèques actuelles restent des hypothèses quantitatives à tester hors échantillon et en Démo. Un taux de réussite ou un objectif de rejoindre les 10 % meilleurs n'est jamais garanti.
