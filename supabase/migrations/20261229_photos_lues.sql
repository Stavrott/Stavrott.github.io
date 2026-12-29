-- Compte les photos lues par la fonction lire-photo, pour plafonner la dépense.
-- Ni la photo ni son contenu ne sont gardés. Seule la fonction y accède :
-- aucune règle, donc rien n'est lisible depuis l'application. Relançable.
create table if not exists public.photos_lues (
  id         bigint generated always as identity primary key,
  user_id    uuid not null references auth.users(id) on delete cascade,
  created_at timestamptz not null default now()
);
create index if not exists photos_lues_jour on public.photos_lues (created_at);
create index if not exists photos_lues_user on public.photos_lues (user_id, created_at);
alter table public.photos_lues enable row level security;
revoke all on public.photos_lues from anon, authenticated;
