# Rapport d’audit et de livraison — leoGoldX 1.9.2

Date : 22 novembre 2026  
Base de continuité : `LEOGOLDX_PHASE1_FOREX_1.8.8_TERMUX.zip`, puis évolution conservée jusqu’à 1.9.1. Le projet n’a pas été reconstruit de zéro.

## 1. Sources examinées

- Cahier des charges technique version 3.0 : 986 paragraphes et 5 tableaux extraits et relus, avec priorité donnée à la Partie 19.
- Archive originale 1.8.8 : 46 fichiers, ZIP vérifié et extrait.
- Archive 1.9.1 : 61 fichiers, ZIP vérifié et extrait avant modifications.
- Modules examinés : `public/app.js`, modules Forex, modules Synthetic, ticket, recommandation, gestion du risque, propositions, réconciliation, journal, serveur, PWA, tests et documentation.

## 2. Défaut critique corrigé : sens des contrats Rise/Fall

Les anciennes versions associaient `PUT` à Rise et `CALL` à Fall. L’exemple officiel de la nouvelle documentation Deriv décrit un contrat `CALL` gagnant si le prix est strictement supérieur au spot de référence. La correspondance a été corrigée partout :

| Direction sémantique | Code Deriv | Règle utilisée |
|---|---|---|
| Rise | `CALL` | prix final strictement supérieur |
| Fall | `PUT` | prix final strictement inférieur |
| Rise ou égal | `CALLE` | prix final supérieur ou égal |
| Fall ou égal | `PUTE` | prix final inférieur ou égal |

Les modules concernés comprennent le catalogue, la construction de proposition, le ticket, les backtests contractuels, le rapprochement d’achat incertain et les tests. Pour `CALL`/`PUT` stricts, l’égalité est une perte ; pour `CALLE`/`PUTE`, l’égalité est gagnante.

Source de référence : `docs/DERIV_API_REFERENCES.md`.

## 3. Changements réalisés en 1.9.2

### 3.1 Sécurité du Trader Forex

- `active_symbols` est demandé en mode `full`.
- Un statut `exchange_is_open` absent ou inconnu est maintenant bloquant ; un marché suspendu est bloquant.
- Le statut du marché est rafraîchi pendant la surveillance et juste avant l’achat.
- Le type de contrat est revérifié dans `contracts_for` juste avant la proposition.
- L’âge maximal de proposition est configurable (1 à 30 secondes, défaut 5 secondes).
- L’expiration du ticket est configurable (1 à 180 minutes, défaut 30 minutes).
- La tolérance de prix est configurable (0 à 5 %, défaut 1 %), mais le prix maximum envoyé à `buy` ne dépasse jamais la mise choisie par l’utilisateur.
- Les mises comportant plus de deux décimales sont refusées.
- Limites de session configurables : 1 trade par défaut et 60 minutes par défaut. Arrêt sur nombre de trades, durée, perte quotidienne, drawdown, marché fermé/suspendu ou comptabilité incertaine.
- Le double lancement du Trader est refusé lorsque la session est déjà active.
- Machine à états explicite : IDLE, ARMED, WATCHING, SIGNAL, QUOTING, RISK_CHECK, BUYING, OPEN, SETTLED, UNCERTAIN, BLOCKED et STOPPED. Les transitions interdites bloquent le Trader.
- Après règlement, si la session n’a pas atteint ses limites, la surveillance reprend sur le même ticket et la même configuration ; aucun rescan automatique ne change silencieusement le marché, le contrat ou la durée.
- Latences signal → proposition et proposition → achat enregistrées avec l’horloge Deriv synchronisée.
- Ajout d’événements de session, signaux détectés/refusés, propositions, demandes d’achat, achats confirmés et règlements au journal.
- La position ouverte continue d’être suivie après STOP BOT ; aucune nouvelle entrée n’est autorisée.

### 3.2 Recherche contractuelle Synthetic

- Le Scanner conserve les moteurs Forex et Synthetic séparés.
- Le Synthetic vérifie les marchés reçus de `active_symbols`, `contracts_for` et les historiques `ticks_history`.
- Nouveau module `public/synthetic-contract-research.js` : backtest directionnel des contrats stricts `CALL`/`PUT` sur ticks, séparation chronologique TRAIN/TEST, décisions non chevauchantes, égalité traitée comme perte.
- Pour les configurations qui passent les minima de recherche, le Scanner peut demander une proposition Deriv live à mise de référence 2 et durée en ticks, puis calculer l’économie prudente avec le payout réellement reçu.
- Tous les résultats restent `NON VALIDÉ`. Aucun payout historique n’est supposé ; aucun résultat USD n’est inventé.
- Le Trader Synthetic reste volontairement bloqué : le test mécanique achat/suivi/règlement exigé par la Partie 19.6 n’a pas encore été validé sur Demo. Les stratégies tick de recherche ne sont pas utilisées comme autorisation d’achat.

### 3.3 Journal et PWA

- Le journal append-only côté serveur existant est enrichi des événements de session, signaux, propositions et transitions principales.
- Le cache PWA passe à `leogoldx-shell-v30` et inclut les nouveaux modules.
- `localStorage` demeure un cache de secours ; la migration complète et la restauration complète de toutes les données ne sont pas terminées.

## 4. Tests exécutés et résultats observés

| Test | Résultat observé | Statut |
|---|---|---|
| `npm run check` | 120 tests réussis, 0 échec, 0 ignoré | RÉUSSI |
| Syntaxe Node des modules listés | Incluse dans `npm run check` | RÉUSSI |
| Intégrité ZIP 1.8.8 et 1.9.1 sources | `unzip -t` sans erreur | RÉUSSI |
| Smoke `/health` sur serveur local | HTTP 200, phase 1.9.2 | RÉUSSI |
| Accès `/`, `/app.js`, `/trader-session-guard.js`, `/synthetic-contract-research.js`, `/service-worker.js` | HTTP 200 | RÉUSSI |
| `GET /api/journal` sans compte Deriv | HTTP 401, refus attendu | RÉUSSI |
| OAuth réel / WebSocket authentifié Deriv | Pas de compte de test connecté dans cet environnement | NON TESTÉ |
| Propositions Deriv live en conditions réelles | Pas de test WebSocket direct authentifié | NON TESTÉ |
| Achat et règlement Forex sur compte Demo | Aucun ordre Demo réalisé | NON TESTÉ |
| Achat / suivi / règlement Synthetic Demo | Trader Synthetic bloqué | NON TESTÉ |
| Android / Termux sur le téléphone cible | Pas d’accès physique au téléphone | NON TESTÉ |

Les 117 tests automatisés ne constituent pas une preuve de rentabilité ni une certification du parcours Demo.

## 5. Matrice de finition selon les critères du cahier

| Domaine | État actuel | Ce qui manque |
|---|---|---|
| Scanner Forex, trois paires et stratégies | INTÉGRÉ, tests locaux réussis | Vérification sur flux Deriv réel et validation des résultats en Demo |
| Contrats Forex Rise/Fall stricts | CORRIGÉ et testé | Vérifier les réponses `contracts_for` et `proposal` sur les trois paires |
| Formulaire / choix de configuration | PARTIEL | Le Scanner propose des configurations issues de ses résultats ; l’interface doit encore exposer un formulaire explicite et complet marché + contrat + durée + unité, sans dépendre seulement du sélecteur de configuration |
| Trader Forex, signal frais et sécurité | CODE DURCI, NON CERTIFIÉ | Test complet Demo : armement sans achat, nouveau signal, proposition, achat, suivi, règlement et coupure WebSocket |
| State machine formelle | PARTIEL | Formaliser tous les états IDLE/ARMED/WATCHING/SIGNAL/QUOTING/RISK_CHECK/BUYING/OPEN/SETTLED/UNCERTAIN/BLOCKED/STOPPED et tester chaque transition |
| Rapport Forex | PARTIEL | Statistiques complètes par marché, stratégie, contrat, durée, session et étiquette |
| Synthetic découverte et recherche | INTÉGRÉ EN RECHERCHE | Mesure complète de qualité, régime, durées, disponibilité contractuelle et validation plus robuste |
| Synthetic backtest contractuel | PARTIEL | Couvrir les autres familles autorisées après leurs règles de règlement ; mesurer les limites des ticks et les données réelles |
| Synthetic Trader / test mécanique | BLOQUÉ VOLONTAIREMENT | Implémenter le mode TEST MÉCANIQUE isolé, puis acheter/suivre/régler sur Demo avant toute activation |
| Journal persistant | PARTIEL | Toutes les transitions et refus ne sont pas encore garantis persistés ; reprise et sauvegarde après redémarrage à éprouver sur Termux |
| Exports et statistiques | PARTIEL | Exports existants, mais agrégations complètes par configuration/session/label à finaliser |
| Diagnostic Deriv permissions | NON TERMINÉ | Écran endpoint par endpoint demandé en Partie 12 |
| Android / PWA / graphique | NON CERTIFIÉ | Vérifier rendu, graphique, reconnexion et fonctionnement hors ligne sur l’appareil cible |

## 6. Risques connus à ne pas masquer

1. Les anciens résultats de recherche Rise/Fall produits avec la correspondance inversée ne doivent pas être utilisés comme preuve de performance. Après installation, relancer les recherches.
2. Les propositions live sont des instantanés ; payout et prix peuvent évoluer. Le Trader contrôle de nouveau le prix avant l’achat, mais le comportement réseau doit être éprouvé sur Demo.
3. Le journal serveur est local au serveur Termux. Si le dossier `data/` est supprimé ou si l’appareil est perdu, les données peuvent l’être aussi. Une sauvegarde externe et une restauration testée restent nécessaires.
4. Le Scanner Synthetic peut présenter des recherches contractuelles et des propositions, mais cela ne prouve pas que la stratégie est rentable ni que le règlement a été vérifié prospectivement.
5. Ne pas sélectionner le compte Réel. Ne pas activer de trading tant que les étapes de validation Demo ne sont pas explicitement autorisées.

## 7. Ce que l’utilisateur devra faire ensuite

À faire uniquement sur un compte Deriv Demo :

1. Installer l’archive 1.9.2 dans Termux.
2. Exécuter `npm run check` et transmettre le résumé final ainsi que toute erreur.
3. Démarrer l’application et vérifier l’affichage mobile, le graphique et la connexion Demo.
4. Lancer d’abord un scan Forex sans autoriser les ordres ; transmettre les captures du rapport, des refus et du journal.
5. Lancer ensuite un scan Synthetic en recherche seulement ; transmettre les cartes de résultats et les erreurs éventuelles.
6. Ne pas effectuer de trade tant que le parcours Demo et les limites de risque n’ont pas été revus ensemble.

Ne jamais envoyer un mot de passe, un token OAuth/PAT ou un identifiant secret dans le chat. Les captures doivent masquer les données de compte.

## 8. Verdict

La version 1.9.2 corrige une erreur sémantique critique, durcit plusieurs garde-fous Forex et fait progresser le Synthetic de la recherche directionnelle vers une recherche contractuelle avec proposition live. Elle est plus sûre et mieux instrumentée que 1.9.1.

**leoGoldX n’est pas encore terminé au sens des Parties 16 et 19 du cahier des charges.** Le travail qui exige un vrai compte Demo, le téléphone Android et la validation de l’exécution ne peut pas être déclaré fait depuis cet environnement. Le prochain jalon bloquant est la validation de bout en bout du Forex Demo, puis le mode mécanique Synthetic séparé et ses essais Demo.
