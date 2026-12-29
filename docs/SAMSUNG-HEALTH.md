# Samsung Health dans Forme

Un site web ne peut pas lire Samsung Health. Les données passent par Android :

Samsung Health → Health Connect → HC Webhook (code ouvert ; payant sur le Play Store, gratuit en APK sur GitHub) → fonction `recevoir-sante` → base.

Repris : pas, sommeil, poids. Une pesée déjà notée dans Forme le même jour n'est pas remplacée.

## Mise en service (faite le 29/12/2026 ; à refaire seulement sur une autre base)

1. Passer `supabase/migrations/20261229_sante.sql`.
2. Déployer `supabase/functions/recevoir-sante` **sans contrôle de jeton** (`verify_jwt = false`) :
   HC Webhook n'a pas de session, la fonction vérifie la clé `x-forme-cle`.
3. Mettre `SANTE_ACTIVE` à `true` dans `js/config.js`.

## Sur le téléphone

Profil → Samsung Health → Connecter : les étapes, l'adresse et la clé sont affichées.

- Pour les pas, choisir un total par jour, sinon téléphone et montre peuvent être comptés deux fois.
- Exclure HC Webhook de l'optimisation de batterie, sinon Android arrête les envois.
- HC Webhook ne remonte que 48 heures en arrière : l'historique ancien n'est pas repris.

## Limites connues

- Une mesure supprimée dans Samsung Health reste dans Forme.
- Pas encore essayé avec un vrai téléphone : le format vient de la documentation de HC Webhook.
