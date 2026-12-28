-- Envoi des notifications réservé à la tâche planifiée.
--
-- À faire dans cet ordre : les notifications continuent de partir à chaque
-- étape. Le secret ne doit jamais être écrit dans le dépôt.
--
-- 1. Créer le secret dans Vault (SQL Editor) :
--      select vault.create_secret(encode(gen_random_bytes(32), 'hex'), 'cron_secret');
--    puis lire sa valeur :
--      select decrypted_secret from vault.decrypted_secrets where name = 'cron_secret';
-- 2. Donner la même valeur aux Edge Functions, sous le nom CRON_SECRET
--    (Dashboard → Edge Functions → Secrets).
-- 3. Exécuter ce fichier : la tâche envoie désormais le secret.
-- 4. Redéployer la fonction send-due-notifications, qui l'exige.

do $$
begin
  if not exists (select 1 from vault.decrypted_secrets where name = 'cron_secret') then
    raise exception 'Secret cron_secret absent de Vault : faire d''abord l''étape 1.';
  end if;
end $$;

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
