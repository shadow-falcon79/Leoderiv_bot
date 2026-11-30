# LeoGoldX 1.9.14

Cumule 1.9.13 (history, Fall/Rise) et ajoute :
- Version affichée dans l'en-tête du rapport (« v1.9.14 ») et dans l'export JSON (`build`), pour savoir quelle version tourne. Deux zips différents avaient le même numéro 1.9.13 : c'est corrigé.
- Cause réelle des refus Forex : `SAMPLE` (moins de 30 décisions TRAIN/TEST : historique trop court) distinct de `NO_TRAIN_TEST` (espérance négative).
- Preuves par marché Forex dans le rapport : bougies M1/M5/M15 analysées, meilleur contrat de chaque stratégie, TRAIN x/30, TEST x/30, walk-forward.
- Step Index : si aucune famille n'est identifiée, l'erreur liste les contrats réellement reçus de Deriv.
- Aucun seuil ni règle de risque modifié.

Vérification : 212 tests OK. Test de puissance Forex à profondeur réelle (20 000 M1 / 5 000 M5 / 2 500 M15) : le pipeline valide TRAIN/TEST quand un avantage existe. Non testé sur Deriv en direct.
