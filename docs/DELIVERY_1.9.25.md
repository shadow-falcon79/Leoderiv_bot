# leoGoldX 1.9.25 — Panneau compact de surveillance Global Research

## Interface ajoutée
- Un petit panneau **SCANNER GLOBAL** est placé juste au-dessus du bouton manuel « Scanner les 6 marchés ».
- Mise en page compacte en deux colonnes dans un cadre unique : radar circulaire animé à gauche, journal d'état à droite.
- Ce radar est visuellement distinct du radar grand format utilisé pendant le scan manuel.
- Le panneau interroge `/api/global-research-worker/status` toutes les 4 secondes.
- Affiche l'état du worker, le numéro de cycle, le marché actif, les erreurs/avertissements, le nombre de lignes d'historique sauvegardées, le nombre de flux complets, les marchés présents dans le rapport et l'heure du prochain cycle si elle est programmée.
- Le statut « Veille active » signifie que la session serveur reste active entre les cycles ; le radar tourne tant que le worker signale une session active.
- La version de cache PWA passe de v57 à v58.

## Clarification de fonctionnement
- Le Scanner Global interne et le Scanner manuel « Scanner les 6 marchés » restent deux fonctions distinctes.
- Le panneau sert à surveiller le worker Global ; le bouton manuel continue d'ouvrir le rapport de scan.
- Le nombre « marchés du rapport » n'est pas un compteur détaillé de chaque stratégie/backtest. L'interface affiche le marché actif et les marchés sauvegardés, mais une progression détaillée par stratégie et contrat reste une amélioration future.
- Les lignes historiques affichées correspondent aux compteurs sauvegardés par les checkpoints serveur, pas à une garantie que Deriv fournit un historique illimité.

## Validation
- `npm run check` : 281 tests.
- Le test d'intégration vérifie la présence du panneau, son emplacement au-dessus du bouton, la disposition à deux colonnes, le polling du statut et la lecture des compteurs d'historique.
- Le worker n'a pas été testé en direct sur la connexion Deriv Termux de l'utilisateur dans cette livraison.
