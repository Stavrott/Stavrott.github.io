-- Eau bue : un total par personne et par jour (voir js/eau.js). Tant que la
-- table n'existe pas, l'application garde les totaux sur l'appareil et les
-- envoie ensuite. Relançable.
create table if not exists public.eau (
  id         uuid primary key default gen_random_uuid(),
  user_id    uuid not null references auth.users(id) on delete cascade,
  date       date not null,
  ml         integer not null check (ml between 0 and 10000),
  created_at timestamptz not null default now(),
  unique (user_id, date)
);
alter table public.eau enable row level security;
drop policy if exists "Propre eau" on public.eau;
create policy "Propre eau" on public.eau for all to authenticated
  using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
grant select, insert, update, delete on public.eau to authenticated;
