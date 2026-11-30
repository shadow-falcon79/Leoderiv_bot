# LeoGoldX 1.9.10 — rapport de livraison technique

## Base
- Source de travail : `LEOGOLDX_Deriv_1.9.9_travaux_actuels.zip`, elle-même issue de la lignée LeoGoldX 1.9.8.
- Application Deriv séparant les moteurs Forex et Synthetic.
- Node.js >= 20, démarrage Termux via `npm run start:termux`.

## Modifications de cette livraison
- Ajout de `public/synthetic-session-ticket.js` : validation stricte du ticket Synthetic, indépendante du validateur Forex.
- Les contrats sont limités à CALL/PUT et la direction est contrôlée (CALL=RISE, PUT=FALL).
- Durées statiques initiales : 5/10 ticks et 5 minutes ; bornes et unités Deriv `contracts_for` obligatoires lorsqu'elles sont fournies.
- Vérification compte Démo, statut marché, scan/TTL, symbole, type Synthetic, stratégie, mise, devise et version de whitelist.
- `executionAuthorized` reste toujours `false` dans le validateur.
- Cache PWA renouvelé en v44 ; test de cache mis à jour.

## Vérification
Exécuter :

```bash
npm run check
```

La commande vérifie la syntaxe de `server.mjs` et de tous les JavaScript de `public/`, puis exécute tous les tests Node.

## Limites non masquées
- Le Scanner Synthetic effectue la recherche quantitative, le contrôle des contrats et la demande de proposition live en mode recherche.
- Le validateur Synthetic ajouté dans cette version n'est pas encore raccordé au formulaire de session et au Trader.
- `startTrader()` bloque toujours l'exécution Synthetic. Ne pas contourner ce verrou.
- Les tests d'intégration du cycle Synthetic existants sont des simulations déterministes ; ils ne constituent pas un achat Deriv.
- Aucun achat, règlement ou suivi de contrat n'a été exécuté sur le compte Deriv Démo de l'utilisateur dans cet environnement.
- Le test OAuth, les WebSockets authentifiés/publics sur appareil Android/Termux et le parcours Démo de bout en bout restent à effectuer.

## Sécurité
- Aucun secret/token n'est inclus dans l'archive.
- Compte Réel interdit dans les gardes existantes.
- Pas de Martingale ; les achats incertains ne doivent pas être rejoués aveuglément.
