# LeoGoldX 1.9.11 — Livraison Scanner global / BOT unifié

## Logique utilisateur

1. L'utilisateur appuie sur un seul bouton : **SCANNER LES 6 MARCHÉS**.
2. Le Scanner analyse EUR/USD, GBP/USD, USD/JPY, Volatility 50, Volatility 100 et Step Index. Les règles quantitatives Forex et Synthetic restent distinctes.
3. Le rapport présente les configurations admissibles, les métriques et les raisons de refus. Chaque recommandation peut être choisie dans le rapport. Le Scanner ne déclenche jamais d'achat.
4. Le ticket transmet au BOT la configuration choisie : marché, stratégie, contrat, direction et durée. L'utilisateur définit la mise et commande le BOT.
5. Le BOT ignore les signaux présents avant son armement, surveille de nouvelles données, revalide la configuration, obtient une proposition Deriv fraîche et applique le RiskEngine avant tout achat Démo.
6. Après achat, le contrat est suivi par `proposal_open_contract`. Le même ticket peut reprendre après règlement si les limites de session restent valides.

## Modifications techniques

- Interface simplifiée : retrait des sélecteurs visibles Forex/Synthetic, Manuel/Auto et du bouton Scan Auto ; maintien d'un bouton Scanner global et d'une commande BOT.
- Rapport global avec cartes sélectionnables pour les recommandations Forex et Synthetic.
- Ticket Synthetic raccordé à `validateSyntheticSessionTicket` et au catalogue Deriv `contracts_for`.
- BOT Synthetic raccordé à un flux `ticks` Deriv abonné après armement ; le buffer historique antérieur sert uniquement à initialiser les données et le premier epoch surveillé est pris à l'armement.
- Avant l'achat Synthetic : nouvelle lecture de l'historique, confirmation du signal, backtest contractuel TRAIN/TEST, walk-forward, proposition Deriv, contrôle économique Wilson, état de marché, limites de session, portefeuille et RiskEngine.
- Achat Deriv via WebSocket authentifié, puis journalisation et suivi du contrat ouvert. Une réponse d'achat incertaine bloque le BOT ; aucun deuxième achat automatique n'est envoyé.
- Champ `engine` ajouté aux transactions et aux événements de clôture ; statistiques et exports séparés Forex/Synthetic.
- Retrait des modules de simulation d'achat non utilisés dans le produit.
- Cache PWA renouvelé en v45.

## Périmètre exécuté

- Forex : parcours existant maintenu.
- Synthetic : uniquement Rise/Fall (CALL/PUT), 5/10 ticks. Higher/Lower, Touch/No Touch et durées Synthetic en minutes ne sont pas autorisés par ce BOT dans cette version.
- Compte Réel interdit. La case d'autorisation Démo doit être activée explicitement. Une position à la fois. Pas de Martingale.

## Vérifications réalisées dans cet environnement

- `node --check server.mjs` : réussi.
- `node --check` sur tous les scripts `public/*.js` : réussi via `npm run check`.
- `npm run check` : **185 tests réussis, 0 échec**.
- Le code de l'application a été relié au WebSocket Deriv, mais aucune connexion au compte Deriv personnel de l'utilisateur n'était disponible pendant la préparation de cette archive. Les achats Démo, le règlement réel des contrats, l'OAuth sur Android/Termux et la reconnexion réseau doivent donc être testés par l'utilisateur sur son compte Démo.

## Mise en route Termux

```bash
unzip LEOGOLDX_1.9.11_UNIFIED_BOT_DEMO_TERMUX.zip
cd LEOGOLDX_1.9.11
npm install
npm run check
npm run start:termux
```

Configurer les paramètres Deriv et utiliser exclusivement un compte Démo pour les essais. L'exécution reste désactivée par défaut.
