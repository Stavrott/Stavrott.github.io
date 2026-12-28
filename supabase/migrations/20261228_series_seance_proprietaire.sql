-- Une série ne peut être rattachée qu'à une séance de son propriétaire.
-- Jusqu'ici seul user_id était contrôlé : un coach, qui connaît les
-- identifiants de séance de ses membres, pouvait y ajouter des séries.
-- Relançable. À exécuter après 20261228_rls_index.sql.
alter policy "Propres séries" on public.series
  using ((select auth.uid()) = user_id)
  with check (
    (select auth.uid()) = user_id
    and exists (select 1 from public.seances s
                where s.id = series.seance_id and s.user_id = (select auth.uid()))
  );
