# Forme : charte « Le corps » et reprise

Mis à jour le 30/12/2026 (dernière mise en ligne : cache `forme-v61`, voir plus bas). Mis en ligne le 28/12 : `master`, cache `forme-v55`, colonne
`nutrition.heure` ajoutée dans la base.

## 1. L'idée

Le corps est l'image de l'appli. Il se colore avec l'effort, il se remplit avec les repas.

| Écran | Ce que montre le corps |
|---|---|
| Accueil | les muscles travaillés sur 7 jours, et le groupe qui attend son tour |
| Série | les muscles à sentir, à côté des deux photos du mouvement |
| Repos | les muscles qui récupèrent |
| Fin de séance | ce que la séance a travaillé |
| Séances | un petit corps par séance |
| Progrès | l'équilibre : haut / jambes, pousser / tirer, avant / arrière des cuisses |
| Exercices | touche un muscle pour voir ses exercices |
| Programmes | un petit corps par séance prévue |
| Manger | une tranche par prise, des pieds à la tête, avec son assiette en face |

La barre et les disques n'apparaissent que pendant une série.

## 2. Couleurs

Une seule couleur d'accent. Le reste est neutre.

| Rôle | Variable | Clair | Sombre |
|---|---|---|---|
| Accent (carmin) | `--color-primary` | `#A3103C` | `#E5486F` |
| Fond | `--background` | `#FFFFFF` | `#17121C` |
| Surface | `--surface` | `#F1F4F6` | `#221B29` |
| Surface appuyée | `--surface-2` | `#E8ECF0` | `#2B2333` |
| Muscle au repos | `--surface-3` | `#D3DAE0` | `#40374A` |
| Texte | `--text-primary` | `#231A2B` | `#F5F5F0` |

L'accent se change dans Apparence. Il n'est donc jamais écrit en dur : toujours
`var(--color-primary)`, et `var(--color-primary-ink)` pour le texte posé dessus.

**Effort**, du plus léger au plus fort : `--effort-1` (32 % d'accent), `--effort-2` (64 %),
`--effort-3` (accent plein). Toujours avec la légende « repos, un peu, bien, le plus » sur l'accueil.

**Assiettes** : protéines `#C44B3A`, glucides `#E9B949`, lipides `#5D8A4E`
(`--macro-p`, `--macro-g`, `--macro-l`). Ces trois couleurs ne servent qu'à ça.

## 3. Texte

- Police : **Nunito**, un seul fichier dans `fonts/`, disponible hors ligne.
- Grands titres en 900, titres de section et boutons en 800, texte courant en 400.
- Un titre d'écran dit quelque chose : « Tes jambes t'attendent. », « Encore 495 kcal ».
- Tutoiement, phrases courtes, pas de petites capitales grises.

## 4. Formes et composants

- Arrondis discrets, de 6 à 12 px. Ni ombre colorée, ni dégradé décoratif, ni halo.
- On sépare par des traits et de l'espace avant d'ajouter une carte.
- Barre d'onglets pleine largeur, avec libellés : Accueil, Séances, Progrès, Manger, Exercices.
- Un seul bouton plein par écran. Zones à toucher de 40 px au moins, 44 si possible.
- Pendant une série, charge, répétitions et « Valider » restent visibles sans défiler.
- Disques noirs avec le poids écrit dessus, blancs en thème sombre. Pas de couleurs de compétition.
- Machines : pile de plaques, avec une goupille couleur accent.
- La corbeille reste grise, jamais rouge sur chaque ligne.

## 5. À ne pas refaire

- Fond blanc cassé et orange, cartes très arrondies partout, icônes dans des ronds.
- Style cahier, ardoise, maillot ou tableau de score : essayés et écartés.
- Retirer les photos des exercices.

## 6. Où c'est dans le code

| Fichier | Contenu |
|---|---|
| `css/variables.css` | couleurs, tailles, arrondis |
| `css/corps.css` | composants de la charte, chargé en dernier |
| `js/body-map.js` | `silhouetteHTML` (effort), `miniCorpsHTML` (listes), `corpsAToucherHTML` (Exercices), `corpsRempliHTML` (repas) |
| `js/equilibre.js` | séries par muscle et zones d'équilibre |
| `js/charge.js` | barre, machine à disques, pile, haltères ou poids seul ; type et réglages par exercice |
| `js/app.js` | thèmes et choix de l'accent |

Règles : une branche, un commit par point, rien dans `master` ni dans la base sans accord, et
`CACHE_NAME` incrémenté dans `service-worker.js` à chaque mise en ligne.

## 7. État

**Fait** : accueil, série, repos, fin de séance, Manger (prises illimitées, heure libre,
correction, jours précédents), « Ma salle », Séances, Progrès, Exercices, Programmes, Profil, icône,
refaire une séance (bouton dans le détail), note par exercice (gardée sur l'appareil).

**Équilibre** : une série compte 1 pour le muscle principal, 0,5 pour les autres, sans échauffement ni
cardio. Zones retenues, à ajuster dans `js/equilibre.js` : haut du corps 45 à 75 %, pousser 38 à 62 %,
avant des cuisses 35 à 65 %. Aucun avis sous trois séances.

**À faire** : essayer sur un vrai téléphone.

**Reste à mettre à la charte** : Coaching, l'éditeur de séance et l'inscription.

**Recherche d'aliments** (`js/aliments.js`, formulaire de `pages/nutrition.js`) : à la frappe dans
`data/ciqual.json` (table Ciqual 2025 de l'Anses, Licence Ouverte Etalab 2.0, hors ligne, fabriquée par
`outils/ciqual.py`) ; dans les marques sur un appui, par Open Food Facts (10 recherches par minute au plus,
donc jamais à la frappe). Seul le total du repas est enregistré, pas la liste des aliments.

**Calories adaptatives** (`js/adaptatif.js`, onglet Objectifs de `pages/nutrition.js`) : dépense réelle =
calories mangées − évolution du poids × 7 700, sur 28 jours. Il faut 4 pesées sur 2 semaines et au moins
10 jours de repas complets ; avant, c'est la formule du profil. Peu de pesées : on reste près de la formule.
Repas manifestement oubliés : pas de calcul. L'objectif est proposé, jamais changé tout seul.

**Mis en ligne le 29/12/2026** (cache `forme-v56`, table `eau` créée ; pour revenir en arrière : `8f180a5`) :
- Charge dessinée pour tous les exercices en kg, au-dessus des photos ; « Régler » choisit le type.
- Scan (`js/scan.js`) : code-barres lu sur l'appareil, produit chez Open Food Facts, sinon étiquette recopiée
  et retenue sur l'appareil. Rien n'est deviné.
- Quantités courantes (`_PORTIONS` dans `js/aliments.js`) : tasse, verre, morceau, tranche… en grammes, proposées d'office.
- Phrase entière (`lirePhrase` dans `js/aliments.js`, cache `forme-v61` ; pour revenir en arrière : `c573024`) : « 2 tartines de brioche avec un peu de confiture »
  donne chaque aliment avec sa portion moyenne, à vérifier avant l'ajout. Un mot inconnu est signalé, jamais remplacé.
- Eau (`js/eau.js`) : un total par jour, gardé sur l'appareil puis envoyé dans la table `eau`.
- Pas encore activé : photos d'étiquette et d'assiette, cachées par `PHOTOS_ACTIVES`. Il faut `20261229_photos_lues.sql`, la fonction
  `lire-photo` et le secret `ANTHROPIC_API_KEY` (payant ; 30 photos par jour et par personne, 100 en tout).
- Samsung Health, activé dans le cache `forme-v57` (tables `sante_cles` et `sante_mesures`, fonction
  `recevoir-sante`) ; se coupe par `SANTE_ACTIVE`, voir `docs/SAMSUNG-HEALTH.md`.

**Ensuite** : badges, valeurs réelles de la salle.

## 8. Contrôles automatiques

`tests/app.cjs` (parties A, B, C, D), `tests/manger.cjs` et `tests/charte.cjs`, sur une fausse base. Il faut Playwright et
un fichier unique de `@supabase/supabase-js` au format module, indiqué par `SUPABASE_JS`.

    SUPABASE_JS=/chemin/sb.mjs node tests/app.cjs A
    SUPABASE_JS=/chemin/sb.mjs node tests/manger.cjs
    SUPABASE_JS=/chemin/sb.mjs node tests/charte.cjs
