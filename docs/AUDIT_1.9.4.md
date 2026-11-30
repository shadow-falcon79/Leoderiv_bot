# Audit de l'archive 1.9.4 par rapport au cahier des charges

Archive auditée : `LEOGOLDX_1.9.4_TERMUX.zip` fournie dans la conversation le 22 novembre 2026.
Cahier : `leoGoldX_cahier_des_charges_complet.docx` (986 paragraphes, 5 tableaux ; priorité Partie 19).

## Vérifications reproductibles
- Archive ZIP : intégrité OK, 84 entrées.
- `npm run check` sur l'archive 1.9.4 : 153 tests passés, 0 échec, 0 ignoré.
- `npm test` n'est pas une commande définie dans le package ; la commande prévue est `npm run check`.
- Le rapport de livraison 1.9.4 annonçait 147 tests alors que l'exécution de l'archive donne 153 : écart documentaire corrigé dans la suite.

## État constaté dans 1.9.4
| Exigence Partie 19 | État dans 1.9.4 |
|---|---|
| Radar avec six repères | Présent visuellement |
| Un scan unique des six marchés | Absent : un moteur par scan ; l'autre est explicitement non analysé |
| Recherche Forex séparée | Présente, avec trois stratégies et recherche contractuelle |
| Recherche Synthetic séparée | Présente, sur ticks, six prototypes V1/V2, résultats non validés |
| Ticket complet utilisateur pour tous marchés | Incomplet ; Synthetic non sélectionnable, formulaire générique absent |
| Trader Forex Demo | Logique et simulateur présents, mais cycle Deriv Démo authentifié non validé |
| Trader Synthetic | Bloqué, conformément à la prudence de la Partie 19 |
| Walk-forward / TRAIN-TEST | Présent dans certains moteurs ; pas une preuve de robustesse ni une validation live |
| Journal et analytics | Partiels ; pas de validation Android/Termux après redémarrage |
| Tests physiques Android/Termux et Deriv | Non réalisés dans cet environnement |

## Correctif 1.9.5
Un orchestrateur séquentiel a été ajouté : le bouton Scanner appelle le moteur Forex puis le moteur Synthetic et affiche leurs résultats dans un seul rapport. Les collections, les données et les stratégies restent séparées. Synthetic n'obtient aucun droit d'exécution.
