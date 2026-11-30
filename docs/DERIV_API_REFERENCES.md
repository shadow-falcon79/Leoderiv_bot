# Références API Deriv utilisées pour la Phase 1

- Nouvelle API — `proposal` : https://developers.deriv.com/docs/trading/proposal/
  - `underlying_symbol`, `contract_type`, `currency`, `duration`, `duration_unit`, `barrier`, `subscribe: 1`.
  - `HIGHER`, `LOWER`, `ONETOUCH`, `NOTOUCH`, `PUT`, `CALL`, `PUTE`, `CALLE` figurent dans les types autorisés.
  - Les barrières des contrats de moins de 24 heures sont relatives et doivent inclure un signe `+` ou `-`.
  - Les propositions streamées sont nécessaires pour pouvoir acheter l'identifiant de proposition avec la nouvelle API.
- Nouvelle API — `contracts_for` : https://developers.deriv.com/docs/data/contracts-for/
  - La disponibilité des types est interrogée séparément pour chaque symbole.
- Nouvelle API — workflow complet : https://developers.deriv.com/docs/workflows/
  - OAuth/authorize, `active_symbols`, `contracts_for`, `proposal`, `buy`, `proposal_open_contract`, `portfolio`.
- Règles de règlement Higher/Lower : https://legacy-docs.deriv.com/docs/higherlower
  - Higher gagne si le prix de sortie est strictement supérieur à la barrière ; Lower s'il est strictement inférieur.
- Règles de règlement Touch/No Touch : https://doc-deriv.readme.io/docs/touchno-touch
  - Touch gagne si le marché atteint la barrière à un moment quelconque pendant le contrat ; No Touch gagne si elle n'est jamais atteinte.

Les pages de règles de règlement héritées sont utilisées uniquement pour définir le sens des contrats ; la construction des requêtes utilise le schéma de la nouvelle API.

- Sens des contrats Rise/Fall : la documentation officielle de `proposal` donne un exemple `CALL` dont le `longcode` décrit un gain si le prix est strictement supérieur au spot de référence ; le projet utilise donc `CALL = Rise`, `PUT = Fall`, `CALLE = Rise or Equal`, `PUTE = Fall or Equal`. Source : https://developers.deriv.com/docs/trading/proposal/ et https://developers.deriv.com/comparison/proposal/. Cette correspondance remplace l’ancienne inversion présente dans les premières versions du projet.
