# leoGoldX 1.9.30 — Renforcement de validation quantitative

Cette version renforce la validation de la matrice Global et la séparation entre complétude du calcul et admissibilité statistique. Elle conserve les moteurs, les stratégies, les marchés, les écrans et le parcours de session existants.

## Modifications

- Vérification exacte des combinaisons attendues et rejet des doublons, résultats manquants ou configurations étrangères.
- Contrôle de cohérence des nombres de signaux, gains, pertes, résultat net et taux de réussite.
- Seuil standard manuel de 30 signaux TEST ; voie exploratoire à partir de 20 uniquement sous conditions quantitatives plus strictes. Les preuves sont étiquetées comme présélection et non comme garantie.
- Inclusion des bougies Forex clôturées du jour courant et exclusion des bougies non clôturées.
- Inclusion des ticks Synthetic historiques jusqu’à un point sûr, avec exclusion des 15 dernières minutes pour laisser observer l’horizon de règlement.
- Invalidation des empreintes antérieures pour reconstruire les recherches avec la nouvelle méthode.
- Correction de la documentation sur la session BOT : un contrat réglé puis arrêt, sans reprise du ticket.

## Limites connues

- Le Global dépend toujours de la PWA active et du heartbeat ; fermeture/suspension Android interrompt le cycle et les checkpoints servent à la reprise ultérieure.
- La validation quantitative reste une validation logicielle locale ; aucun compte Deriv Démo réel n’a été connecté pour un test d’ordre ou de règlement pendant cette livraison.
- Les stratégies Synthetic restent soumises à leurs autorisations d’exécution séparées ; les résultats historiques ne constituent jamais une autorisation d’achat.
