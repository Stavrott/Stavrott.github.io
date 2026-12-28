-- Envoi des notifications réservé à la tâche planifiée.
--
-- Le secret est créé ici, dans Vault, et n'en sort pas : la tâche le lit pour
-- l'envoyer, la fonction demande à la base s'il est bon. Rien à copier, rien
-- dans le dépôt. Relançable (un secret déjà créé est conservé).
-- Exécuter ce fichier, puis déployer la fonction send-due-notifications.

do $$
begin
  if not exists (select 1 from vault.secrets where name = 'cron_secret') then
    perform vault.create_secret(
      replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', ''), 'cron_secret');
  end if;
end $$;

-- Comparaison sur des empreintes : le temps de réponse n'apprend rien.
create or replace function public.secret_cron_valide(recu text)
returns boolean
language sql stable security definer set search_path = ''
as $$
  select exists (
    select 1 from vault.decrypted_secrets
    where name = 'cron_secret'
      and pg_catalog.sha256(pg_catalog.convert_to(decrypted_secret, 'UTF8'))
        = pg_catalog.sha256(pg_catalog.convert_to(recu, 'UTF8'))
  );
$$;
revoke all on function public.secret_cron_valide(text) from public, anon, authenticated;
grant execute on function public.secret_cron_valide(text) to service_role;

-- cron.schedule remplace la tâche existante de même nom.
select cron.schedule(
  'send-due-push-notifications',
  '* * * * *',
  $$
  select net.http_post(
    url := 'https://ytkrjraoqmroankhidip.supabase.co/functions/v1/send-due-notifications',
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'Authorization', 'Bearer sb_publishable_bBM2IhLy67iX7-e-n6SaFg__WDrReHj',
      'x-cron-secret', (select decrypted_secret from vault.decrypted_secrets where name = 'cron_secret')
    )
  );
  $$
);
