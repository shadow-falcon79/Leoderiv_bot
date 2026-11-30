# LeoGoldX 1.9.12 — Extension des familles contractuelles Synthetic

## Objectif

Étendre le moteur Synthetic sans fusionner ses stratégies avec Forex et sans deviner les types ou les durées que Deriv ne confirme pas. Le Scanner continue de recommander ; l'utilisateur choisit une configuration ; le BOT attend un nouveau signal et n'achète que si les validations live et l'autorisation Démo sont réunies.

## Fichiers modifiés / ajoutés

- `public/synthetic-contracts.js` (nouveau) : liste blanche statique marché × famille × unité × durée, adaptateur `contracts_for`, distinction code API brut / sémantique / famille, bornes de durée et construction de barrières relatives.
- `public/synthetic-contract-selection.js` (nouveau) : fusion des résultats Touch/No Touch RISE et FALL en une recommandation BOTH, seulement si les deux directions passent les validations et propositions live.
- `public/synthetic-contract-research.js` : règlement Higher/Lower strict à l'échéance ; Touch/No Touch par parcours complet ; rejet des chemins incomplets ; séparation chronologique TRAIN/TEST et walk-forward.
- `public/synthetic-proposal.js` : proposition Deriv pour Rise/Fall, Higher/Lower et Touch/No Touch ; conservation du code API brut ; barrière signée et cohérente avec le contrat.
- `public/synthetic-session-ticket.js` : contrôle du catalogue, famille, direction, durée, bornes, multiple et signe de barrière.
- `public/app.js` : Scanner global sans présélection automatique ; choix utilisateur des configurations Forex et Synthetic dans le rapport ; ticket ; revalidation du catalogue et de la durée ; proposition fraîche ; contrôles risque et achat Démo ; suivi et latences du contrat.
- `public/forex-contracts.js` : maintien des contrats Forex non validés dans le catalogue diagnostic, mais verrouillage de leur éligibilité d'exécution ; seul CALL/PUT strict reste actif.
- `public/index.html`, `public/style.css` : un seul bouton Scanner global, sélection des configurations dans le rapport et affichage des cartes de contrat.
- `public/service-worker.js` : ajout des nouveaux modules au cache et renouvellement du cache PWA.
- `README.md`, `server.mjs`, tests et package versionnés en 1.9.12.

## Liste blanche statique 1.2.0

| Marché | Famille | Unité | Durées candidates | Statut |
|---|---|---|---|---|
| Volatility 50/100 et Step Index | Rise/Fall | ticks | 5, 10 | ACTIVE (recherche mécanique) |
| Volatility 50/100 et Step Index | Rise/Fall | minutes | 5 | NON_VALIDATED |
| Volatility 50/100 et Step Index | Higher/Lower | minutes | 1, 5, 10, 15 | DEMO_TEST_REQUIRED |
| Volatility 50/100 et Step Index | Touch/No Touch | minutes | 1, 5, 10, 15 | DEMO_TEST_REQUIRED |

Ces valeurs sont les seuls préréglages statiques autorisés. Elles ne prouvent pas qu’un symbole accepte la durée : `contracts_for` doit fournir des bornes qui l’incluent, puis `proposal` doit accepter la demande. Les familles à barrière sont intégrées pour les essais Démo, mais restent NON VALIDÉES tant qu’un achat et un règlement réels Démo n’ont pas été observés.

## Règles des familles

| Famille | Sémantique | Durée | Barrière | Règlement de recherche |
|---|---|---|---|---|
| Rise/Fall | CALL / PUT | ticks ou 5 min si Deriv le permet | aucune | prix final au-dessus / au-dessous du prix d'entrée |
| Higher/Lower | HIGHER / LOWER, ou code API brut CALL/PUT avec libellé explicite Higher/Lower | minutes | Higher positive ; Lower négative | comparaison stricte au niveau de barrière ; égalité perdante |
| Touch/No Touch | ONETOUCH / NOTOUCH | minutes | Touch du côté du signal ; No Touch du côté opposé | tout le chemin de ticks ; Touch gagne si barrière atteinte, No Touch gagne si elle ne l'est pas |

Le type brut renvoyé par `contracts_for` est conservé dans la requête de proposition. Un CALL/PUT sans libellé permettant de distinguer Rise/Fall de Higher/Lower est rejeté comme ambigu. Aucun contrat n'est inventé.

Touch/No Touch est proposé avec le filtre BOTH par défaut : le BOT choisit RISE ou FALL à partir de son nouveau signal, et le Scanner doit obtenir les deux propositions Deriv avant d'afficher cette configuration. Higher/Lower garde sa direction propre au contrat.

Les durées proposées sont des préréglages entiers (barrières : 1, 5, 10 et 15 minutes ; Rise/Fall : 5/10 ticks et éventuellement 5 minutes) filtrés par les bornes `min_contract_duration` / `max_contract_duration` reçues de Deriv. Le BOT revalide ces bornes dans le catalogue live juste avant la proposition.

## Sécurité d'exécution

- La recherche historique ne donne aucune autorisation d'achat.
- Le signal qui a servi au scan ou à l'armement est ignoré ; le BOT attend un signal plus récent.
- Le BOT revalide marché ouvert, type/famille, durée, données fraîches, walk-forward, proposition, payout, RiskEngine, compte Démo et limites de session.
- La barrière absolue/relative indicative du rapport n'est pas réutilisée telle quelle à l'entrée : le BOT recalcule une barrière relative à partir des ticks frais en conservant le multiple choisi.
- Une réponse d'achat incertaine bloque la session et exige une réconciliation ; aucun achat n'est rejoué aveuglément.
- Le compte Réel reste interdit ; l'exécution reste désactivée par défaut.

## Vérifications réalisées

- `npm run check` : 200 tests réussis, 0 échec.
- Syntaxe vérifiée pour `server.mjs` et tous les fichiers JavaScript publics.
- Démarrage local du serveur : `/health` retourne `phase=1.9.12-synthetic-contract-families`, `/api/auth/diagnostics` répond et la page `/` retourne HTTP 200 (test isolé sur le port 4174).
- Tests unitaires ajoutés pour la classification des familles, les bornes de durée, les barrières signées, le règlement strict Higher/Lower, le chemin Touch/No Touch, la construction de proposition et le ticket.

## Autres limites détectées dans le cahier des charges

- Forex Higher/Lower et Touch/No Touch restent VERROUILLÉS ; Rise/Fall avec Allow Equals (`CALLE`/`PUTE`) reste également verrouillé. Le BOT Forex n'accepte que CALL/PUT stricts, sur 1/5/15 minutes selon les bornes Deriv. Le catalogue conserve les autres types pour diagnostic, mais ils ne peuvent plus devenir des tickets exécutables.
- Le journal JSONL sépare les événements par `engine` et les exports distinguent les univers, mais il manque encore une sauvegarde/restauration complète vérifiable et un diagnostic détaillé de tous les flux/endpoints.

## Limites restantes — ne pas les masquer

1. Aucune session OAuth Deriv et aucun achat Démo réel n'ont été effectués depuis cet environnement. Les réponses réelles `contracts_for`, `proposal`, `buy` et `proposal_open_contract` doivent être vérifiées sur le compte Démo et le téléphone Termux de l'utilisateur.
2. Les types Higher/Lower et Touch/No Touch ne seront affichés que si le marché ciblé les retourne réellement dans `contracts_for` avec des métadonnées non ambiguës. La présence des quatre types n'est pas supposée pour les trois marchés Synthetic.
3. L'API `contracts_for` fournit des bornes min/max, pas nécessairement une liste exhaustive de durées discrètes. Les préréglages statiques de test sont filtrés par ces bornes, puis chaque durée est confirmée par une proposition Deriv live. Higher/Lower et Touch/No Touch portent le statut DEMO_TEST_REQUIRED / NON VALIDÉ jusqu'à un achat et un règlement contrôlés sur Démo.
4. Pour Touch/No Touch, le backtest historique exige un chemin de ticks suffisamment continu. Le tick proche de l'échéance reste un proxy ; seul le règlement officiel Deriv sur Démo confirme le résultat exact.
5. Les sauvegardes/restaurations complètes de la base de journal, les diagnostics réseau détaillés de chaque endpoint et la validation mobile Android/OAuth de bout en bout restent à compléter. Le journal serveur JSONL persistant et les exports existants ne constituent pas à eux seuls un système complet de sauvegarde/restauration.
6. La livraison n'est pas une certification de rentabilité ni une certification HFT. Les tests logiciels ne remplacent pas les essais sur Démo.

## Installation

```bash
unzip LEOGOLDX_1.9.12_SYNTHETIC_CONTRACT_FAMILIES_TERMUX.zip
cd LEOGOLDX_1.9.12
npm run check
npm run start:termux
```

Utiliser uniquement le compte Démo. Laisser l'exécution désactivée jusqu'à la vérification du catalogue, des propositions et du règlement sur le compte.
