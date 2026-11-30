# Rapport technique — leoGoldX 1.9.6

Base : 1.9.5 fournie par l’utilisateur, après lecture de l’archive et du cahier des charges (986 paragraphes, 5 tableaux).

## Livraison de cette étape
- Ajout d’un formulaire de ticket Forex avec marché, contrat (CALL/Rise ou PUT/Fall), durée et stratégie.
- Les choix proposés sont l’intersection stricte des candidats réellement issus du scan, de la liste blanche `CALL`/`PUT`, des durées activées (1/5/15 minutes) et des types réellement retournés par `contracts_for`.
- Le formulaire ne crée aucun signal et n’autorise aucun achat. Le clic Trader passe encore par la validation stricte de `validateSessionTicket`, les contrôles de session, le compte Démo et le RiskEngine.
- La mise reste celle de l’utilisateur dans Limites de risque ; le Scanner garde sa mise de référence séparée.
- Ajout de tests unitaires et d’intégration UI ; cache PWA v34.

## Tests
- `npm run check` : **161 tests passés, 0 échec, 0 ignoré**.
- Tests de sélection ticket : intersection whitelist / contracts_for / configurations scan, refus des indices invalides et marchés fermés.

## Limites importantes
- Le formulaire permet de choisir parmi les configurations Forex effectivement évaluées par le Scanner ; il ne permet pas de choisir une combinaison arbitraire non backtestée.
- Le moteur Trader existant associe encore le contrat directionnel à la direction de la stratégie retenue. Le ticket conforme à la Partie 19 qui choisit une famille de contrat et laisse la direction entièrement au signal nécessite une refonte complémentaire du moteur d’entrée et des règles de proposition.
- Le ticket Synthetic en ticks et le cycle mécanique Synthetic Démo ne sont pas encore intégrés.
- Aucun achat authentifié Deriv Démo, aucune reprise Android/Termux ni validation visuelle sur appareil n’a été effectué ici.
- Les tests automatisés ne démontrent ni rentabilité ni disponibilité future des marchés.
