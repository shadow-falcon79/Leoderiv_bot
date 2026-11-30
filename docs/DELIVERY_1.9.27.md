# leoGoldX 1.9.27 — Global Research relié aux candidats et au ticket

## Corrections

- Le Scanner manuel lit désormais le dernier rapport complet du worker `/api/global-research-worker/status` avant de construire son rapport.
- Les sorties du worker portent explicitement l'identité exacte de la tâche : moteur, symbole, stratégie, contrat, direction, durée, unité et multiple de barrière. Cela évite les ambiguïtés des résultats Synthetic dont le backtest peut rapporter `SIGNAL_SIDE` pour une tâche directionnelle.
- Ajout de `public/global-research-evidence.js` : indexation et appariement exact des backtests Global aux candidats Forex et Synthetic.
- Le résultat Global complet est attaché à chaque candidat (`backtest`, TRAIN, TEST, chemin de résultats, chunks incrémentaux, empreinte et époque traitée). Les résultats incrémentaux conservent l'admissibilité si leur base initiale était `RESEARCH_RESULT`.
- Une configuration n'est admissible au rapport/ticket que si le backtest Global exact est terminé, son TEST contient au moins 30 signaux et son net directionnel est positif.
- Le rapport propose un panneau détaillé TRAIN/TEST, chemin de résultats, chunks, empreinte, checkpoint et méthode ; le Bot config conserve le backtest lié complet. Le ticket affiche les statistiques TEST Global de la configuration sélectionnée. Le validateur du Bot exige aussi l'empreinte Global, le statut, au moins 30 signaux, un net positif et un taux supérieur à 50 %.
- La préparation Global ne passe à DONNÉES PRÊTES que lorsque les six rapports ont une empreinte de recherche 64 caractères, évitant d'utiliser un ancien rapport 1.9.26 sans identifiant de preuve.
- Le classement historique exige la preuve Global et ajoute un facteur quantitatif Global séparé, sans fusionner le moteur Forex avec Synthetic. Touch/No Touch `BOTH` exige les deux preuves directionnelles RISE et FALL et les combine.
- L'archive du scan utilise les preuves Global liées, au lieu de présenter les statistiques du scan manuel comme si elles provenaient du worker.
- Cache PWA renouvelé en v60 ; build 1.9.27.

## Tests

- Tests ajoutés pour la clé exacte de configuration, les seuils de preuve, l'appariement Forex/Synthetic, les configurations non appariées et l'intégration rapport-ticket.
- `npm run check` : 293 tests réussis, 0 échec au contrôle final.

## Limites et validation

- Le backtest Global est une preuve historique directionnelle distincte. Il ne simule pas complètement payout, latence, glissement ou conditions d'exécution live.
- La présence de la preuve Global ne remplace pas les contrôles walk-forward, `contracts_for`, proposition Deriv, économie live, risque et validation Démo.
- Le worker ne donne aucune autorisation d'exécution ; le ticket reste soumis à validation utilisateur et au Bot Démo.
- Le test réel de la récupération historique sur le compte Deriv/Termux de l'utilisateur reste à effectuer.
