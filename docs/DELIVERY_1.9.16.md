# leoGoldX 1.9.16 — Scanner Global et archives quantitatives

## Base
- Évolution de la version 1.9.15.
- Le flux de session, ticket de configuration, contrôles Demo-only et garde-fous du Bot sont conservés.

## Scanner Global interne
- Après authentification et connexion au compte, le client démarre un cycle interne après 60 secondes, puis le programme à intervalle de 6 heures.
- Le cycle appelle les moteurs Forex et Synthetic existants, en mode silencieux, et examine l'univers des six marchés configurés.
- Il ne déclenche aucun ordre et n'autorise pas l'exécution d'une stratégie.
- Les cycles sont suspendus si le Bot tourne, si un contrat est ouvert, si un autre scan est actif ou si l'application est en arrière-plan/invisible.
- Les résultats détaillés des configurations, l'échantillon de recherche, les gains/pertes de l'échantillon, le net de recherche et les marchés refusés sont conservés côté serveur.
- Le cycle automatique nécessite que l'application PWA soit ouverte au premier plan et que la session Deriv soit connectée. Le serveur Termux conserve les archives mais cette version ne prétend pas exécuter un worker Deriv autonome lorsque l'application est fermée.

## Base historique
- Nouveau fichier persistant `data/global-scanner.jsonl`, avec écriture append-only, permissions locales restrictives, contrôle de taille, déduplication par compte et scan, et récupération tolérante aux lignes JSON tronquées.
- Isolation des données par compte via empreinte SHA-256 de l'identifiant sélectionné ; aucun token Deriv n'est écrit dans la base.
- Index temporels UTC : quotidien, hebdomadaire ISO, mensuel et annuel.
- API locale : `POST /api/global-scanner/snapshot` et `GET /api/global-scanner/history`.
- Le rapport affiche le nombre de cycles et de configurations suivies pour les quatre périodes.
- Les statistiques d'un même backtest ne sont pas additionnées comme si elles étaient de nouveaux trades : la synthèse conserve la dernière preuve par configuration et compte les cycles distincts séparément.

## Limites explicites de cette livraison
- Le Scanner visible actuel conserve encore ses moteurs de recherche et de calcul existants ; il n'a pas encore été entièrement refondu en lecteur exclusif de la base historique. L'affichage historique est intégré, mais le classement final combinant toutes les fenêtres historiques et la fraîcheur du marché reste à développer.
- Les données prospectives de chaque signal et leur résultat au règlement ne sont pas encore intégrées comme une série distincte. Les champs conservés ici sont principalement des preuves de recherche historique/walk-forward et ne doivent pas être présentés comme des trades réellement exécutés.
- L'intervalle de six heures est une cadence de cycle complet, pas une garantie d'exécution en arrière-plan Android lorsque la PWA est suspendue ou fermée.
- Aucun achat ni règlement réel Deriv n'a été validé par cette livraison. Les tests automatisés ne remplacent pas un test Démo end-to-end.

## Vérifications
- Ajouter les tests de période, validation, persistance, isolation de compte, déduplication et non-double-comptage des échantillons.
- Lancer `npm run check` avant livraison.
