# Journal de durcissement — 1.9.9 (travail en cours)

## Défaut corrigé
Le mode Auto pouvait appeler directement `startTrader(candidates, 'auto')` après un scan. Cela contournait la validation explicite de la recommandation et de la mise par l'utilisateur, contrairement au flux confirmé pour leoGoldX.

## Correction
- Le mode Auto sert maintenant à lancer le scan et à préparer une seule recommandation.
- Il ne démarre plus le Trader et ne crée aucun achat.
- Après le scan, l'interface revient à l'action de validation humaine et affiche le rapport.
- Sans configuration admissible, aucun ticket n'est armé.
- Le texte de l'interface explique explicitement cette frontière.

## Vérification
- Test ciblé UI : 6/6 réussis après ajout du test de non-contournement.
- Le contrôle syntaxique est élargi à tous les fichiers `public/*.js`.
- Cache PWA final du travail en cours : v43, avec les deux icônes de l’application mises en cache pour le mode hors connexion.

## Statut
Travail en cours. Cette note ne certifie pas l'application complète. Le moteur Synthetic reste non exécutable et le cycle OAuth / achat / règlement réel sur Deriv Démo ainsi que le parcours Android/Termux doivent encore être validés.

## Durcissement supplémentaire des contrôles
- Le serveur refuse maintenant les mutations HTTP provenant d'une origine navigateur externe (protection CSRF adaptée au serveur loopback Termux).
- Les appels REST Deriv et la demande OTP disposent d'un délai d'expiration explicite de 15 secondes.
- Le ticket refuse désormais les horodatages nuls ou anormalement futurs et normalise le code de contrat avant de vérifier la correspondance directionnelle (évite le contournement par casse différente).
- Le drawdown de session est maintenant calculé depuis le pic de P&L de la session en cours, séparément du drawdown journalier. Les deux mesures ne sont plus confondues.
- Ajout de tests serveur HTTP/CSRF et de tests de métriques de risque de session.
- Le classement global refuse désormais les candidats qui ne respectent pas strictement PUT/FALL ou CALL/RISE, les durées Forex autorisées (1/5/15 min), un échantillon TEST d'au moins 30 décisions, un net OOS positif, une proposition au payout supérieur au prix d'achat et un catalogue Deriv compatible.
- Les tests de structure vérifient les identifiants HTML uniques, les références DOM de `app.js`, et la présence de tous les modules importés dans le cache PWA.
- Le walk-forward Forex impose maintenant un minimum incompressible de 30 décisions TEST dans chaque fenêtre chronologique (au lieu de 8 auparavant). Une option d'appel ne peut pas abaisser ce seuil. Le moteur exige toujours trois fenêtres validées et un consensus stable.
- Le moteur Synthetic possède maintenant une validation walk-forward contractuelle à trois fenêtres TEST disjointes, avec un minimum incompressible de 30 décisions par fenêtre, agrégation des résultats et borne Wilson 99 %. Le Scanner n'affiche une recherche comme admissible que si ce contrôle et l'économie de proposition live passent ; l'exécution reste volontairement interdite tant que le cycle Demo Synthetic n'est pas validé.

- Cache PWA rebumpé en v39 après les changements des moteurs de recherche Synthetic et Forex afin d'imposer la mise à jour des ressources hors connexion.
- Mesures de latence ajoutées aux trades Forex : aller-retour de la proposition, délai proposition→envoi de l'achat, aller-retour buy→accusé Deriv et délai signal→proposition. Les statistiques exposent p50/p95/p99 (pas seulement une moyenne), et le panneau Statistiques affiche les p95 mesurés. Les exports CSV/JSON conservent ces mesures. Aucun chiffre de latence n'est simulé ni présenté comme certification HFT.

- Cache PWA mis à jour en v40 pour forcer l'actualisation hors ligne des nouvelles mesures de latence et des vues statistiques.

- Le scan Synthetic évite les validations walk-forward coûteuses lorsque le premier split contractuel est déjà insuffisant ou négatif ; ces configurations sont refusées avant les calculs complémentaires et les appels de proposition live.
- Cache PWA renouvelé en v41 après les corrections du classement Synthetic et des métriques de latence.

- L'export CSV du Scanner Synthetic est détaillé par marché/stratégie/horizon/contrat et contient les résultats walk-forward, borne Wilson 99 %, payout live et espérance prudente. Cache PWA v42.

- Correction statistique importante : l'espérance prudente des propositions Forex (au scan et juste avant achat) est désormais calculée sur les gains/pertes agrégés des fenêtres walk-forward, et non sur le seul split TEST initial. Le classement refuse aussi un walk-forward sans 3 fenêtres suffisantes, net positif et borne Wilson 99 % > 50 %. Cache PWA v43.

## Contrôle automatisé le plus récent
- `npm run check` : 192 tests réussis, 0 échec, 0 test ignoré.
- Tous les 25 modules importés par `app.js` existent et sont préchargés dans le cache PWA v43.
- Audit statique : aucun identifiant HTML dupliqué, aucune référence DOM littérale manquante.
- Test HTTP local : `/health`, `/`, `/app.js`, `/style.css`, `/manifest.json` et les deux icônes répondent HTTP 200.
- Non testé depuis cet environnement : connexion WebSocket publique Deriv (sortie réseau bloquée), OAuth réel, achat/règlement sur compte Demo, interface graphique Chromium et installation sur appareil Android/Termux.
