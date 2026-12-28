# Où on en est (28/12/2026)

Branche `claude/le-corps`, pas encore fusionnée dans `master` : l'appli en ligne n'a pas changé.

## Fait
- Charte « Le corps » : palette, police Nunito, barre d'onglets avec libellés.
- Accueil, série, repos et fin de séance avec le corps coloré.
- Disques et goupille qui suivent la charge ; réglage « Ma salle » gardé sur l'appareil.
- Manger : le corps se remplit, prises illimitées, heure libre, correction, jours précédents.

## À décider avant la mise en ligne
1. Passer `supabase/migrations/20261228_nutrition_heure.sql` (colonne `heure`). Sans elle, l'heure de saisie est utilisée.
2. Fusionner la branche dans `master`.
3. Essayer sur un vrai téléphone.

## Reste à faire
- Badges et fin de séance avec badge.
- Pages Séances, Progrès et Exercices selon les maquettes (corps par séance, équilibre, « touche un muscle »).
- Icône de l'appli, encore orange.
- Valeurs réelles de la salle (barre, disques, plaques des machines).
- Ensuite : refaire une séance, note par exercice, pas / sommeil / poids, recherche d'aliments, calories adaptatives.

## Contrôles automatiques
`tests/app.cjs` (parties A, B, C, D) et `tests/manger.cjs`, sur une fausse base. Il faut Playwright et
un fichier unique de `@supabase/supabase-js` au format module, indiqué par `SUPABASE_JS`.

    SUPABASE_JS=/chemin/sb.mjs node tests/app.cjs A
    SUPABASE_JS=/chemin/sb.mjs node tests/manger.cjs
