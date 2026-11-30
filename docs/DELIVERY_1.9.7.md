# Rapport technique — leoGoldX 1.9.7

Base de travail : `LEOGOLDX_1.9.6_TERMUX.zip` fournie dans cette conversation.

## Modifications de cette étape
- Ajout de `public/scanner-ranking.js` : classement global des configurations Forex déjà admises par les filtres walk-forward, payout/espérance, marché ouvert et catalogue `contracts_for`.
- Le Scanner choisit automatiquement une seule recommandation principale parmi les configurations admissibles.
- Une configuration de réserve est conservée en mémoire (`scannerReserveRecommendation`) et n'est pas affichée comme un deuxième choix.
- Le rapport affiche uniquement la recommandation principale ; si aucune configuration ne passe les contrôles, il affiche `AUCUNE OPPORTUNITÉ ADMISSIBLE`.
- Le ticket utilisateur verrouille marché, contrat, durée et stratégie sur la recommandation du Scanner. L'utilisateur ne définit que la mise et autorise le lancement.
- Le cache PWA est passé en v35 et inclut le nouveau module.
- Les collections Forex et Synthetic restent séparées.

## Tests
- `npm run check` : 163 tests passés, 0 échec, 0 ignoré.
- Tests ajoutés pour le classement global, le choix unique, la réserve interne et le refus des configurations non admissibles.

## Limites non levées
- Le moteur Synthetic reste en recherche uniquement ; il n'est pas autorisé à devenir recommandation exécutable tant que son cycle complet Démo n'est pas validé.
- La réserve est conservée en mémoire, mais sa promotion conditionnelle après une session négative et sa revalidation live nécessitent une étape d'intégration distincte.
- Aucune connexion Deriv authentifiée, transaction Démo réelle, validation visuelle Android/Termux ou mesure de latence réseau n'a été effectuée dans cet environnement.
- Cette livraison ne certifie ni rentabilité ni haute fréquence institutionnelle.
