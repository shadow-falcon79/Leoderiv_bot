# leoGoldX 1.9.23 — Recherche Global historique et reprise par combinaison

## Changements livrés

### Problème n°1 — Scanner Global lié à la session et historique complet
- Le serveur n'active plus le worker au démarrage de Termux.
- La PWA démarre la session de recherche et envoie un heartbeat (15 s).
- La fermeture de page demande l'arrêt ; un watchdog arrête la session après 45 s sans heartbeat si Android tue la PWA.
- Le worker récupère l'historique Deriv paginé (jusqu'à 5 000 points par demande) pour 3 Forex × M1/M5/M15 et 3 Synthetic × ticks, jusqu'à l'absence de page supplémentaire.
- Chaque page est écrite en JSONL et le curseur est checkpointé après écriture. Une interruption reprend au curseur.
- Après une période d'arrêt, les données récentes sont récupérées et les pages sont remontées jusqu'à retrouver le dernier point enregistré.
- Les ticks Synthetic gardent une identité qui préserve les ticks distincts de même seconde/prix (ordinal d'occurrence dans la page).

### Problème n°2 — Cache de recherche et reprise des combinaisons
- Les recherches utilisent les données des journées UTC clôturées ; l'empreinte reste stable pendant la journée.
- Chaque combinaison stratégie/contrat/direction/durée est sauvegardée après calcul dans un cache append-only.
- Le checkpoint de progression est écrit après chaque combinaison. Une reprise continue à l'index suivant.
- Un rapport complet avec la même empreinte est réutilisé, sans relancer le backtest.
- Le cache de résultats est compacté lorsque l'empreinte change.

## Limites restantes

- Lorsqu'une nouvelle journée UTC est clôturée, l'empreinte change et le moteur batch recalcule les résultats sur l'historique complet. Il n'y a pas encore de mise à jour événementielle des statistiques qui traite uniquement les nouvelles bougies/ticks.
- La profondeur de l'historique est limitée à ce que Deriv retourne réellement. Le worker ne peut pas garantir une profondeur illimitée.
- La PWA demande l'arrêt lors de la fermeture ; si Android coupe le processus sans événement, l'arrêt peut prendre jusqu'à l'expiration du lease (45 s), ou davantage si le serveur est bloqué dans un calcul synchronisé.
- Pas de validation live Deriv ni de test long de backfill effectué dans cette livraison. Les résultats sont de la recherche uniquement ; aucune autorisation d'exécution n'est ajoutée.

## Tests

`npm run check` : 275 tests réussis, 0 échec (tests locaux). Ce résultat ne constitue pas une validation de connexion Deriv ni de trading Demo.

## Installation Termux

```bash
unzip LEOGOLDX_1.9.23_RESUMABLE_INCREMENTAL_GLOBAL_RESEARCH_TERMUX.zip
cd LEOGOLDX_1.9.23
npm run check
bash start-termux.sh
```

Puis ouvrir `http://127.0.0.1:4173` dans la PWA. Le Scanner Global ne démarre que lorsque la PWA ouvre sa session.
