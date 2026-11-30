# Rapport technique — leoGoldX 1.9.4

Date : 22 novembre 2026  
Base : archive de travail 1.9.3, issue de la branche 1.8.8 et des corrections intermédiaires.

## 1. Objectif
Approfondir la recherche quantitative Forex et Synthetic sans mélanger leurs données ou leurs hypothèses, et sans transformer les candidats de recherche en autorisations de trading.

## 2. Fichiers examinés
- Cahier des charges complet, 35 pages / 1 695 lignes extraites, avec priorité appliquée à la Partie 19.
- Archive 1.9.3 : 79 entrées ZIP, structure, documentation, `app.js`, bibliothèques de stratégies Forex/Synthetic, recherches/backtests, contrats, état Trader, journal et tests.
- Les modules existants et tests sont conservés ; le script complet `npm run check` est exécuté après les modifications.

## 3. Problèmes ciblés
- Les diagnostics Forex existants décrivaient ATR/régime, mais ne donnaient pas encore un diagnostic de régime indépendant ADX/efficacité de trajectoire exploitable pour comparer les familles de stratégies.
- Synthetic ne possédait que trois prototypes V1. Il fallait étendre la recherche ticks sans importer des indicateurs Forex.
- L'interface affichait en dur « 3 stratégies » dans le journal de décisions alors que la bibliothèque Synthetic s'étend.

## 4. Modifications réalisées
### Forex
Nouveau `public/forex-quant-regime.js` :
- ADX14 lissé ;
- Kaufman Efficiency Ratio ;
- ATR14 courant et médiane ATR de référence ;
- ratio de volatilité et pente normalisée ;
- classification TENDANCE/RANGE/CONFUS ;
- diagnostic descriptif d'adéquation trend-pullback, breakout et mean-reversion.

Le Scanner joint ces diagnostics au rapport Forex M1/M5/M15 et les journalise. Ils ne sont pas présentés comme une prévision et ne remplacent pas les validations contractuelles existantes.

### Synthetic
`public/synthetic-strategies.js` conserve les trois prototypes historiques et ajoute :
1. `SYN_RETURN_AUTOCORRELATION_V2` — autocorrélation lag-1 des rendements, persistance et filtre d'expansion/dispersion ;
2. `SYN_STEP_RUN_IMBALANCE_V2` — déséquilibre de pas, longueur de run et filtre de dispersion réservé à Step Index ;
3. `SYN_VOL_CLUSTER_REVERSION_V2` — déséquilibre moyen des rendements standardisé par la volatilité locale, avec filtre de burst.

Un module `public/synthetic-proposal.js` dédié construit les propositions Rise/Fall Synthetic, extrait leurs réponses et calcule leur économie prudente ; le parcours Synthetic ne réutilise plus le constructeur ni le validateur de proposition Forex. La boucle Scanner Synthetic existante parcourt `SYNTHETIC_STRATEGIES`, donc ces V2 entrent dans les recherches chronologiques directionnelles et contractuelles CALL/PUT lorsque les types sont réellement présents dans `contracts_for`. Aucun code V2 ne possède de droit d'exécution.

### Interface et PWA
- Le rapport Forex affiche ADX/ER et le contexte de stratégie sur M1/M5/M15.
- Le compteur du journal de contrats est dynamique.
- Cache PWA renouvelé en `leogoldx-shell-v32` et modules Forex/Synthetic dédiés inclus.

## 5. Tests
Commande : `npm run check`.
Résultat observé : **147 tests réussis, 0 échec, 0 ignoré**.
Les nouveaux tests couvrent les données OHLC invalides/insuffisantes, les diagnostics Forex, les six stratégies Synthetic, la séparation Step/Volatility et l'absence d'autorisation d'exécution.

## 6. État réel et limites
- Recherche Forex V1 : conservée ; diagnostics de régime plus riches. Les diagnostics ADX/ER sont contextuels, pas encore utilisés comme filtre dur de backtest ni comme preuve de performance.
- Synthetic V1/V2 : prototypes intégrés à la boucle de recherche existante, mais aucune rentabilité n'est établie. Les résultats directionnels et contractuels historiques n'incluent pas tous les coûts, le glissement, la latence et les variations de payout.
- Les propositions live ne remplacent pas une validation contractuelle historique avec payout daté. Le parcours d'achat Synthetic reste bloqué.
- Scanner unifié des six marchés en un seul rapport : non terminé ; Forex et Synthetic restent des scans séparés par moteur.
- Formulaire de ticket complet pour toutes les combinaisons : non terminé.
- Cycle Forex Demo authentifié, achats, suivi/règlement sur Deriv, Android/Termux physique : non testés dans cet environnement.

## 7. Risques de régression
- L'ajout de trois stratégies Synthetic augmente le nombre de combinaisons/horizons testés et donc le risque de sélection multiple. Aucun « meilleur résultat » ne doit être considéré fiable sans correction du biais de sélection et confirmation sur période future indépendante.
- Les seuils des prototypes V2 sont des hypothèses de recherche, pas des paramètres optimisés ni recommandés pour trading.

## 8. Prochaine étape
Construire un protocole de validation walk-forward Synthetic avec séparation par temps et par symbole, contrôle du nombre de tests, métriques contractuelles après payout, et rapport de stabilité par fenêtres. En parallèle, achever l'orchestration du Scanner des six marchés et le ticket utilisateur conforme à la Partie 19. Aucun achat ne sera activé par cette étape.
