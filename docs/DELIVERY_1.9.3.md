# Rapport technique — leoGoldX 1.9.3

Date : 22 novembre 2026  
Base : archive 1.9.2, elle-même issue de la base originale 1.8.8 et du cahier des charges complet.

## 1. Exigences traitées

Cette livraison travaille les cinq axes demandés, dans le respect prioritaire de la Partie 19 du cahier des charges.

### Scanner quantitatif

- Forex : diagnostics M1/M5/M15 pour ATR14, médiane ATR de référence, ratio actuel/normal, efficacité de trajectoire, pente normalisée et régime TENDANCE/RANGE/CONFUS.
- Qualité OHLC : volume reçu/valide, invalides, doublons, epochs strictement ordonnés, couverture et statut GOOD/DEGRADED/INSUFFICIENT.
- Synthetic : qualité tick, ordre strict, efficacité de trajectoire et régime récent. La volatilité est indiquée comme prédéfinie par conception ; aucun verdict « volatilité anormale » n'est produit.
- Synthetic : les minima/maxima de durée retournés par `contracts_for` sont conservés et affichés lorsqu'ils sont présents.
- Les rapports affichent payout total, gain net en cas de succès, seuil de rentabilité et espérance prudente uniquement à partir d'une proposition Deriv live. Aucun payout historique n'est supposé.
- Les diagnostics sont descriptifs et ne prédisent pas les gains. Les labels statistiques/contractuels restent NON VALIDÉ tant que la validation prospective n'est pas acquise.

### Machine à états et intégration

- Tous les états et les transitions permises sont testés exhaustivement par rapport à la table de transitions.
- Une transition inattendue depuis IDLE peut désormais conduire à BLOCKED plutôt que déclencher une exception secondaire.
- Un simulateur Deriv déterministe traverse le flux ticket → ARMED → WATCHING → SIGNAL → QUOTING → RISK_CHECK → BUYING → OPEN → SETTLED → STOPPED.
- Scénarios testés : marché fermé, contrat absent, signal/proposition non frais, coupure réseau avant achat, achat incertain avec rapprochement trouvé, rapprochement ambigu, suivi du contrat après perte réseau et compte non Demo.
- Le simulateur n'utilise aucun compte Deriv et n'envoie aucun ordre réel ou Demo.

### Synthetic mécanique

- Nouveau module de cadence mécanique : déclenchement neutre après intervalle calculé sur l'heure serveur, directions alternées uniquement pour tester les deux chemins, limites de signaux et label TEST MÉCANIQUE.
- Le module ne constitue pas une stratégie, ne donne aucune autorisation d'achat et marque chaque résultat comme exclu des statistiques de performance.
- Le module n'est pas encore branché au Trader Synthetic réel : aucun achat, suivi ou règlement Synthetic Demo n'a été validé. L'exécution Synthetic reste bloquée.

### Journal et statistiques

- File d'attente locale pour conserver les événements lorsque le serveur journal est temporairement indisponible, avec synchronisation quand le compte correspondant est connecté.
- Journal serveur : écritures sérialisées, `fsync`, déduplication par `eventId`, isolation par compte et suppression des secrets des payloads.
- Agrégations par session et configuration (marché, contrat, durée, unité), latences, résultats et étiquette. Les événements TEST MÉCANIQUE ne contribuent jamais aux performances des stratégies.
- Les événements d'erreur de surveillance et d'exécution sont maintenant journalisés avec codes raison.
- Limite restante : la file locale ne peut pas attribuer en sécurité à un compte les événements créés avant qu'un compte soit sélectionné ; ces événements restent locaux. La restauration et le stockage restent à éprouver sur le téléphone.

## 2. Tests exécutés

Commande : `npm run check` dans l'archive extraite.

- 143 tests réussis.
- 0 échec.
- 0 ignoré.
- Syntaxe des modules contrôlée par le script.
- Tests dédiés aux diagnostics ATR/régime/qualité, à l'économie payout, au mode mécanique, aux agrégations journal, aux transitions exhaustives et au simulateur d'intégration.

## 3. Limites non masquées

| Élément | État |
|---|---|
| Diagnostics quantitatifs OHLC/ticks | Implémentés et testés sur données synthétiques de test |
| Données live Deriv et propositions | Code existant conservé ; pas de session authentifiée effectuée ici |
| Machine à états formelle | Transitions exhaustivement testées ; cycle application simulé |
| Coupure réseau / achat incertain | Scénarios simulés ; pas d'incident réseau réel Deriv provoqué |
| Journal local différé et journal serveur | Implémentés ; persistence après redémarrage Android non validée |
| Agrégations session/configuration | Implémentées et testées sur événements simulés |
| TEST MÉCANIQUE Synthetic | Déclencheur isolé livré ; pas encore connecté au Trader Synthetic |
| Trader Synthetic | BLOQUÉ volontairement |
| Achat et règlement Forex Demo | NON TESTÉS sur compte Deriv authentifié |
| Android / Termux | NON TESTÉS sur appareil physique |

## 4. Sécurité et consigne utilisateur

- Ne pas utiliser le compte Réel.
- Ne pas considérer le simulateur comme une transaction Deriv.
- Ne pas interpréter le TEST MÉCANIQUE comme une performance de stratégie.
- Le prochain jalon de validation réelle reste un parcours Forex complet sur compte Demo, après revue du ticket et de la configuration choisie.

## 5. Résumé

La 1.9.3 complète les diagnostics du Scanner, améliore la résilience du journal, apporte les fondations séparées du test mécanique Synthetic et ajoute des tests d'intégration simulés couvrant les principaux chemins de sécurité. Elle ne constitue pas une certification de trading réel ou Demo et ne termine pas encore le Trader Synthetic.
