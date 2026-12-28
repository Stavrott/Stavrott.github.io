-- Performances : règles d'accès évaluées une fois par requête au lieu d'une
-- fois par ligne, et index sur les clés étrangères qui n'en avaient pas.
-- Les droits ne changent pas. Relançable.
--   https://supabase.com/docs/guides/database/database-linter?lint=0003_auth_rls_initplan

begin;

alter policy "Propres profils"         on public.profils             using ((select auth.uid()) = user_id);
alter policy "Propres séances"         on public.seances             using ((select auth.uid()) = user_id);
alter policy "Propres séries"          on public.series              using ((select auth.uid()) = user_id);
alter policy "Propres progs"           on public.programmes          using ((select auth.uid()) = user_id);
alter policy "Propre nutrition"        on public.nutrition           using ((select auth.uid()) = user_id);
alter policy "Propres objectifs"       on public.objectifs_nutrition using ((select auth.uid()) = user_id);
alter policy "Propres exercices"       on public.exercices_custom    using ((select auth.uid()) = user_id);
alter policy "Propre poids"            on public.historique_poids    using ((select auth.uid()) = user_id);
alter policy "Propres abonnements push" on public.push_subscriptions using ((select auth.uid()) = user_id);

alter policy "Liens coach visibles"     on public.coach_liens
  using ((select auth.uid()) = coach_id or (select auth.uid()) = membre_id);
alter policy "Liens coach supprimables" on public.coach_liens
  using ((select auth.uid()) = coach_id or (select auth.uid()) = membre_id);

alter policy "Propres invitations"              on public.coach_invitations using ((select auth.uid()) = coach_id);
alter policy "Propres invitations supprimables" on public.coach_invitations using ((select auth.uid()) = coach_id);

-- programmes_assignes garde volontairement ses règles d'origine : elles sont
-- lues par celles de programmes, et inversement. Y mettre un sous-select fait
-- échouer l'assignation d'un programme (« infinite recursion detected in
-- policy »). La table reste petite, le gain serait nul.
alter policy "Programmes assignés lisibles" on public.programmes
  using (exists (select 1 from public.programmes_assignes pa
                 where pa.programme_id = programmes.id and pa.membre_id = (select auth.uid())));

create index if not exists idx_programmes_user             on public.programmes(user_id);
create index if not exists idx_programmes_assignes_prog    on public.programmes_assignes(programme_id);
create index if not exists idx_push_subscriptions_user     on public.push_subscriptions(user_id);

-- Table « routines » : absente de supabase-schema.sql, créée à la main. Elle
-- n'est plus lue que pour convertir les anciennes routines en programmes
-- (pages/programmes.js).
do $$
begin
  if to_regclass('public.routines') is not null then
    alter policy "Users manage own routines" on public.routines
      using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
    create index if not exists idx_routines_user on public.routines(user_id);
  end if;
end $$;

commit;
