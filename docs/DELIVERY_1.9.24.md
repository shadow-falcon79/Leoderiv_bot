# leoGoldX 1.9.24 — Recherche Global resumable + incremental

## Correctifs du problème n°1
- Le serveur n'auto-démarre pas la recherche à son lancement.
- Le scanner est rattaché à la session PWA : arrêt explicite à `pagehide`/`beforeunload`, plus watchdog de présence serveur (15 s) en cas de fermeture forcée ou de processus Android tué.
- Présence client envoyée toutes les 5 s.
- Historique paginé par 5 000 éléments, append durable et checkpoint après chaque page.
- La recherche initiale poursuit les pages historiques jusqu'à la fin de l'historique effectivement retourné par Deriv.
- Les checkpoints de rattrapage conservent le curseur et l'epoch de chevauchement ; après interruption, la recherche reprend le curseur du gap au lieu de repartir de la page récente.
- Les backtests sont checkpointés par combinaison stratégie/contrat/direction/durée.

## Correctifs du problème n°2
- Empreinte de recherche stable pour une configuration donnée ; l'arrivée de nouvelles données ne invalide plus tous les résultats de base.
- Premier passage : backtest batch complet sur l'historique disponible.
- Passages suivants : backtest uniquement sur la fenêtre de nouvelles données, avec warm-up historique (Forex 15 h, Synthetic 500 ticks) et début de TEST après le checkpoint.
- Résultats de chaque delta sauvegardés par chunk ; reprise après interruption sans répéter les tâches terminées.
- Statistiques TEST cumulées avec une courbe d'outcomes compacte permettant de recalculer le drawdown cumulatif sur les chunks traités.
- Le checkpoint de recherche est retardé de 15 minutes pour laisser les contrats les plus longs disposer de leur fenêtre de règlement historique avant d'être considérés comme traités.

## Limites restantes
- Deriv ne garantit pas de renvoyer tout l'historique imaginable : le scanner récupère tout ce que l'API retourne pour le symbole/frame, sans inventer de données.
- Les données Synthetic identiques (même timestamp et même prix) aux frontières de pages peuvent être ambiguës, car l'API historique expose timestamp/prix sans identifiant unique de tick.
- Le cycle vérifie les nouvelles données par polling d'une minute pendant que la PWA est active ; ce n'est pas un cycle de backtest fixe de 5 minutes ou 6 heures. Les retries d'erreur utilisent un backoff.
- Backtests restent des mesures de recherche : payout/spread/latence exacts doivent être validés séparément en Demo Deriv. Aucun achat n'est autorisé par le Scanner.
