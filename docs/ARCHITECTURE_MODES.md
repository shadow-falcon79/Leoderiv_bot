# Architecture leoGoldX — moteurs Forex et Synthetic

## Phase 1 : Forex

La phase 1 conserve OAuth, le choix du compte Démo/Réel, le WebSocket authentifié et le solde. Le premier moteur Forex utilise un univers initial restreint à EUR/USD, GBP/USD et USD/JPY, seulement si les symboles sont confirmés par Deriv.

### Mode Manuel

1. L’utilisateur choisit Forex et lance SCANNER.
2. Le Scanner vérifie les symboles, `contracts_for`, les données M15/M5/M1, les backtests contractuels hors échantillon et les propositions/payouts live. Il nécessite un compte Deriv connecté pour connaître la devise.
3. Il compare les stratégies et expose les configurations admissibles. Cette livraison active uniquement Rise/Fall strict PUT/CALL ; les autres familles restent verrouillées conformément à la whitelist de la Partie 19.
4. L’utilisateur choisit une configuration proposée (marché + stratégie + contrat + durée), puis saisit sa mise personnelle et lance le Trader. Le Scanner utilise une mise de référence fixe de 2 unités et ne lit pas la mise personnelle.
5. Le Trader surveille uniquement cette sélection et attend une nouvelle bougie M1 clôturée avec confirmations M5 et M15. Le signal déjà présent au scan n’est jamais rejoué.
6. Après un contrat exécuté, le mode Manuel arrête la surveillance des nouvelles entrées ; le contrat ouvert reste suivi jusqu’à clôture.

### Mode Auto

1. Un clic lance le Bot.
2. Le Bot fait un scan complet et retient son univers de surveillance.
3. Si aucun marché ne passe les filtres, il attend la prochaine clôture M15 puis recommence le scan.
4. Si des marchés sont retenus, le Trader attend les nouvelles confirmations M15/M5/M1.
5. Après un contrat exécuté et clôturé, le Bot repart de zéro avec un nouveau Scanner.
6. Aucune entrée n’est forcée.

## Stratégie Forex initiale

`FX_MTF_EMA_PULLBACK_RSI_ATR_V1` :
- M15 : EMA20/EMA50 définissent la tendance.
- M5 : pullback vers EMA20 dans ±0,25 ATR14 ; RSI14 entre 50–65 en hausse et 35–50 en baisse.
- M1 : bougie de reprise qui casse le plus haut précédent en hausse ou le plus bas précédent en baisse.
- Contrats activés pour l’exécution : Rise/Fall strict PUT/CALL. PUTE/CALLE, Higher/Lower et Touch/No Touch restent verrouillés jusqu’à validation API Démo documentée.
- Durées : le backtest compare séparément 1, 5 et 15 minutes ; la proposition Deriv doit confirmer la durée choisie.
- Payout : minimum 2× la mise ; 3× préféré (pour 3 USD, payout total 6 USD minimum et 9 USD préféré).

Le backtest contractuel est chronologique, sans look-ahead : entrée théorique après clôture M1, règlement à l’échéance pour Rise/Fall et Higher/Lower, et contrôle des extrêmes OHLC pendant la durée pour Touch/No Touch. Les barrières sont des multiples d’ATR14 M5 sélectionnés sur TRAIN. Le choix de configuration se fait sur TRAIN, puis une seule validation OOS est effectuée sur TEST. Les résultats ne simulent pas le payout réel. Le préfiltre exige 30 résultats décidés hors échantillon et un résultat positif ; il ne prouve pas la rentabilité.

## RiskEngine et exécution

Exécution désactivée par défaut. Les ordres peuvent être autorisés explicitement sur Démo seulement après configuration de la mise, perte quotidienne, drawdown de session et nombre maximal de trades. Une position simultanée, aucune Martingale, pause de 30 minutes après perte. Le portefeuille Deriv doit être vérifiable. Les propositions utilisent un abonnement streamé, requis par la nouvelle API pour être achetables. Si la réponse d’achat est perdue, le Bot consulte le relevé `statement` pour rapprocher la transaction avant toute reprise. Le compte Réel peut être connecté et consulté, mais ses ordres restent verrouillés jusqu’à une autorisation distincte future.

STOP BOT arrête les scans et les nouvelles entrées, mais ne prétend pas annuler un contrat déjà acheté ; le suivi du contrat reste actif. La déconnexion du compte est bloquée tant qu’un contrat du Bot reste ouvert.

## Phase 2 : Synthetic

Le moteur Synthetic reste en recherche non exécutable dans cette livraison ; son intégration doit attendre le moteur de backtest contractuel, les règles de ticket et les contrôles Démo dédiés. Il possédera son propre univers, ses stratégies, ses tests, son classement et ses règles de risque. Les marchés synthétiques et les contrats ne seront pas mélangés avec Forex.
