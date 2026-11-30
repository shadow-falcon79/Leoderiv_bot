# leoGoldX 1.9.15 — Session de test et ticket intégré

## Base
Version dérivée directement de `LEOGOLDX_1_9_14_SCANNERS_PREUVES_TERMUX.zip`. Les modules de marché, stratégies, recherche, contrats, propositions, suivi et réconciliation ont été conservés.

## Modifications
- Déplacement du formulaire de ticket et de configuration dans la fenêtre du rapport, sous les résultats du Scanner.
- Déplacement du bouton `LANCER LE BOT (DÉMO)` sous le formulaire.
- Suppression du formulaire de limites autonome de l'écran d'accueil.
- Plafonds de perte quotidienne, de drawdown et de nombre de trades quotidiens désormais facultatifs pendant la phase de construction. Lorsqu'ils sont renseignés, ils restent appliqués.
- Mise par trade toujours obligatoire et plafonnée par la valeur choisie.
- Maximum de trades par rapport : 3 par défaut, modifiable dans le ticket (1 à 20). Après le nombre défini, les nouvelles entrées s'arrêtent et un nouveau scan manuel / ticket est nécessaire.
- Durée maximale de session facultative.
- Les protections non négociables restent actives : Démo uniquement, compte Réel interdit, une position simultanée, refus des signaux périmés, propositions fraîches, blocage en cas de comptabilité incertaine, suivi des contrats ouverts et absence de Martingale.
- Version de build et cache PWA incrémentés.

## Tests
`npm run check` : 215 tests réussis, 0 échec.

## Limites connues et prochaines étapes
- Cette livraison ne prétend pas encore intégrer le Scanner Global permanent avec stockage historique pluri-périodes. Le Scanner actuel reste le scan manuel en six marchés. Le Global interne et le Scanner visible consommant ses archives constituent le prochain chantier architectural.
- Le classement comparatif unifié Forex + Synthetic et la recommandation automatique principale restent à finaliser ; le ticket n'est disponible qu'après sélection d'une configuration dans le rapport.
- Les tests automatisés ne certifient pas un achat/règlement Deriv Démo de bout en bout. Essais Démo requis avant de considérer l'exécution validée.
- Pas de test de rentabilité future ni de promesse de performance.
