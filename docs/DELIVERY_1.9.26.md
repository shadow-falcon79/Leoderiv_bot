# Livraison leoGoldX 1.9.26 — corrections Scanner

## Corrections intégrées

1. **Arrêt réel du scan manuel** : le bouton d’arrêt demande l’annulation des requêtes Deriv ponctuelles en attente, pose un drapeau d’arrêt partagé entre les phases Forex et Synthetic et empêche de démarrer les tâches suivantes. Le rapport d’arrêt indique que les résultats sont partiels.
2. **X et retour Android** : X, Escape et le retour navigateur ferment la fenêtre radar sans interrompre le calcul. Le bouton d’accueil peut réouvrir le radar pendant que le scan continue. Pour arrêter le calcul, utiliser explicitement « ARRÊTER LE SCAN ».
3. **Données Global prêtes** : le bouton de rapport reste désactivé tant que le rapport du worker ne contient pas six marchés avec base historique/backtests terminés et résultats. Il affiche « DONNÉES GLOBAL EN COURS », puis « SCANNER LES 6 MARCHÉS » lorsque la condition est satisfaite.
4. **Journal Global** : affiche les erreurs et avertissements du worker (lastError, warnings), la tâche de recherche courante, les erreurs du radar et les erreurs JavaScript/promesses capturées. Les dernières entrées sont conservées localement (jusqu’à 100) et les huit plus récentes sont visibles dans le panneau défilant.
5. **Cache PWA** : version renouvelée `leogoldx-shell-v59`.

## Vérification

- `npm run check` : **284 tests réussis, 0 échec**.
- Syntaxe JavaScript et serveur vérifiée par la suite `check`.
- Aucun test en direct sur Deriv/Termux n’a été effectué dans cette livraison ; le test réel du comportement du bouton Stop, du retour Android et de la disponibilité Global doit être confirmé sur le téléphone.

## Limites honnêtes

- Le journal Global affiche les erreurs que leoGoldX et le worker remontent. Il ne peut pas lire directement toutes les sorties système d’Android/Termux ni les logs internes de Deriv qui ne sont pas renvoyés par l’API.
- Le bouton est débloqué lorsque le worker a produit les six résultats initiaux. Le scan manuel continue à effectuer sa propre vérification fraîche des marchés/contrats ; cette livraison ne transforme pas encore toutes les sorties internes du worker en candidats du ticket. Ne pas confondre « données Global prêtes » avec une garantie de recommandation admissible.
- Recherche uniquement ; aucune autorisation d’exécution Demo/Real n’est créée par ces corrections.
