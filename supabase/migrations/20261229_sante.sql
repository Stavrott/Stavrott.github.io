-- Samsung Health, par Health Connect et une appli passerelle (docs/SAMSUNG-HEALTH.md).
-- Relançable.

-- Une clé par personne. Seule son empreinte est gardée : la clé elle-même n'est
-- affichée qu'une fois, dans l'application.
create table if not exists public.sante_cles (
  user_id    uuid primary key references auth.users(id) on delete cascade,
  empreinte  text not null unique check (empreinte ~ '^[0-9a-f]{64}$'),
  created_at timestamptz not null default now(),
  recu_le    timestamptz
);
alter table public.sante_cles enable row level security;
drop policy if exists "Propre clé santé" on public.sante_cles;
create policy "Propre clé santé" on public.sante_cles for all to authenticated
  using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
grant select, insert, update, delete on public.sante_cles to authenticated;

-- pas : nombre ; sommeil : secondes. Un envoi répété remplace la même mesure.
-- Écrites par la fonction recevoir-sante, lues et effacées par leur propriétaire.
create table if not exists public.sante_mesures (
  user_id uuid not null references auth.users(id) on delete cascade,
  type    text not null check (type in ('pas', 'sommeil')),
  quand   timestamptz not null,
  valeur  integer not null check (valeur >= 0),
  primary key (user_id, type, quand)
);
alter table public.sante_mesures enable row level security;
drop policy if exists "Propres mesures lisibles" on public.sante_mesures;
create policy "Propres mesures lisibles" on public.sante_mesures for select to authenticated
  using ((select auth.uid()) = user_id);
drop policy if exists "Propres mesures effaçables" on public.sante_mesures;
create policy "Propres mesures effaçables" on public.sante_mesures for delete to authenticated
  using ((select auth.uid()) = user_id);
revoke insert, update on public.sante_mesures from anon, authenticated;
grant select, delete on public.sante_mesures to authenticated;
