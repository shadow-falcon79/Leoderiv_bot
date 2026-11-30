# Rapport technique — leoGoldX 1.9.8 Institutional Hardening

Base : archive 1.9.7 livrée dans cette conversation. Les acquis Forex/Synthetic ont été conservés.

## Changements
- Le classement Scanner accepte une liste de configurations temporairement exclues.
- Après une session Forex négative terminée par `SESSION_TRADE_LIMIT` ou `SESSION_DURATION_LIMIT`, la configuration perdante est exclue du scan suivant.
- Le Scanner relance une analyse complète ; la prochaine recommandation n'est retenue qu'après revalidation du marché, des contrats, de la recherche walk-forward et des propositions live par le cycle existant.
- La nouvelle recommandation est présentée seule et doit être validée par l'utilisateur. Aucun achat ou réarmement automatique n'est déclenché.
- Les arrêts manuels, les pertes maximales quotidiennes, les drawdowns, les comptabilités incertaines et les autres arrêts de sécurité ne déclenchent pas de rotation automatique.
- Version serveur et cache PWA harmonisés en 1.9.8 / v36.

## Tests réalisés dans cet environnement
- `npm run check` : syntaxe des modules contrôlés et 166 tests Node.js passés (0 échec).
- Tests unitaires et d'intégration simulée du cycle Trader.
- Test HTTP local : `GET /health`, `GET /` et `GET /app.js` renvoient HTTP 200.
- Test de santé `/health` à exécuter séparément ; l'endpoint `/api/health` n'existe pas et renvoie 404.

## Limites critiques non certifiées
- Le moteur Synthetic demeure recherche uniquement et n'est pas armable par le Trader réel. Les prototypes de stratégies ne sont pas une validation statistique institutionnelle suffisante.
- Aucune session OAuth Deriv authentifiée ni aucun achat sur compte Démo n'a été exécuté dans cet environnement.
- Le parcours d'interface sur appareil Android/Termux n'a pas été exécuté sur un appareil physique.
- Les latences réseau et d'exécution ne sont pas mesurées ; aucune capacité HFT institutionnelle n'est revendiquée.
- La rentabilité n'est pas démontrée. Les résultats de tests simulés ne constituent pas des performances de trading.

## Statut
**Version de durcissement livrée, pas certification finale institutionnelle.** L'exécution reste Démo uniquement et Synthetic reste bloqué jusqu'à validation de bout en bout.
