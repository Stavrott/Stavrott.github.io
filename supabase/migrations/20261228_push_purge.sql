-- Purge des notifications déjà envoyées (ou annulées) depuis plus de 7 jours,
-- chaque nuit à 3 h 17 UTC. Relançable : la tâche de même nom est remplacée.
select cron.schedule(
  'purge-push-pending',
  '17 3 * * *',
  $$
  delete from public.push_pending
  where sent and deliver_at < now() - interval '7 days';
  $$
);
