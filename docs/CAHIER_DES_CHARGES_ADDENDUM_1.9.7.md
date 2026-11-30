# Addendum prioritaire — Scanner quantitatif et recommandation unique

Cet addendum précise le parcours utilisateur de leoGoldX. En cas de contradiction avec une ancienne description de formulaire ou de sélection manuelle, le présent addendum prévaut.

## 1. Mission du Scanner
Le Scanner lance une analyse de l'univers de marchés configuré. Il examine les marchés disponibles, les données récentes, le régime, la qualité des données, les stratégies compatibles, les résultats historiques hors-échantillon et walk-forward, les contrats réellement retournés par `contracts_for`, les durées autorisées (ticks ou minutes selon le marché), les propositions live, le payout, le gain net, la perte maximale, le seuil de rentabilité et l'espérance prudente.

Le Scanner ne demande pas à l'utilisateur de choisir arbitrairement un marché ou un contrat. Il classe lui-même les configurations admissibles.

## 2. Une seule recommandation visible
À la fin du scan, l'interface affiche exactement une recommandation principale : la meilleure configuration admissible selon le classement quantitatif. Elle comprend au minimum : marché, moteur, stratégie, direction, contrat, durée et unité (ticks/minutes), proposition/payout live, mise de référence, gain net potentiel, perte maximale, seuil de réussite, espérance prudente, qualité des données et justification du classement.

Aucune seconde configuration n'est affichée comme choix alternatif. Une configuration suivante peut être conservée en réserve interne. Elle ne peut être promue qu'après la fin de la session précédente, une nouvelle vérification des conditions du marché, des contrats et d'une proposition live fraîche, et le respect de tous les garde-fous. Une perte isolée ne justifie pas une promotion automatique sans réévaluation.

Si aucune configuration ne passe les critères, afficher `AUCUNE OPPORTUNITÉ ADMISSIBLE`. Ne jamais fabriquer une recommandation pour remplir l'écran.

## 3. Interface radar
Pendant l'analyse, le radar circulaire représente les marchés configurés, l'avancement du scan, l'état de connexion Deriv, le compte Démo, l'activité du flux et un journal horodaté des opérations. Chaque marché reçoit un état explicite : en attente, en analyse, analysé/admissible, calme, attention ou indisponible. Les états doivent refléter les réponses réellement reçues ; aucun état visuel ne doit être simulé comme une donnée réelle.

## 4. Rôle de l'utilisateur
L'utilisateur consulte le rapport, valide ou refuse la recommandation principale et définit uniquement la mise (ainsi que les limites de risque globales). Le marché, la stratégie, la direction, le contrat et la durée/unité sont verrouillés sur la recommandation acceptée. Le ticket complet est affiché avant armement. Toute modification du ticket exige un nouveau scan ou une nouvelle recommandation validée.

## 5. Rôle du Bot Trader
Le bouton de lancement arme le Bot ; il ne déclenche pas un achat immédiat. Le Bot reçoit un ticket immuable contenant marché, stratégie, direction attendue par la logique, contrat, durée/unité, mise, devise, compte, limites de risque et identifiant du scan. Il vérifie ce ticket et le catalogue Deriv, puis surveille uniquement le marché choisi. Il attend un signal nouveau postérieur à l'armement, demande une proposition Deriv fraîche au signal, contrôle payout, prix, risque et limites, puis peut acheter uniquement en Démo. Il suit le contrat jusqu'au règlement, journalise les latences et résultats, puis termine la session selon les limites configurées.

## 6. Frontière de capacité
Le moteur Synthetic reste non exécutable tant que son parcours complet — ticket ticks/minutes, proposition, achat Démo, suivi, règlement, rapprochement et protections — n'a pas été intégré et testé. Il ne doit pas être présenté comme recommandation tradable avant validation. La rapidité doit être mesurée en latence réelle ; aucun HFT institutionnel ne doit être promis sur Android/Termux et réseau public.

## 7. Critères d'acceptation
- Un seul marché/configuration recommandé visuellement.
- L'utilisateur ne peut pas remplacer le marché, contrat, stratégie ou durée par un choix manuel arbitraire.
- Seule la mise et les limites autorisées restent à définir par l'utilisateur.
- Le Bot ne passe aucun achat au moment de l'armement et attend un nouveau signal.
- Une proposition fraîche et une revalidation des risques sont obligatoires juste avant achat.
- Aucune configuration admissible signifie aucune recommandation.
- Les résultats Synthetic non validés restent clairement non exécutables.
