-- ChantierPro / SOSMAJED — schéma Supabase
-- À exécuter dans Supabase Dashboard > SQL Editor.

create extension if not exists pgcrypto;

-- Profils / rôles
create table if not exists public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  email text unique,
  nom text,
  role text not null default 'user' check (role in ('admin', 'user')),
  actif boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- Données métier partagées (un seul enregistrement "main")
create table if not exists public.workspace_data (
  id text primary key default 'main',
  data jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now(),
  updated_by uuid references auth.users(id)
);

-- Création automatique du profil à l'inscription
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  insert into public.profiles (id, email, nom, role, actif)
  values (
    new.id,
    new.email,
    coalesce(new.raw_user_meta_data ->> 'nom', ''),
    case when lower(new.email) = lower('bjawad3003@gmail.com') then 'admin' else 'user' end,
    true
  )
  on conflict (id) do update
    set email = excluded.email,
        nom = coalesce(nullif(excluded.nom, ''), public.profiles.nom),
        updated_at = now();
  return new;
end;
$$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute procedure public.handle_new_user();

-- Helper: admin actif
create or replace function public.is_admin()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1 from public.profiles p
    where p.id = auth.uid() and p.role = 'admin' and p.actif = true
  );
$$;

create or replace function public.is_active_member()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1 from public.profiles p
    where p.id = auth.uid() and p.actif = true
  );
$$;

alter table public.profiles enable row level security;
alter table public.workspace_data enable row level security;

-- Profiles
drop policy if exists "profiles_select_own_or_admin" on public.profiles;
create policy "profiles_select_own_or_admin" on public.profiles
  for select to authenticated
  using (id = auth.uid() or public.is_admin());

drop policy if exists "profiles_update_admin" on public.profiles;
create policy "profiles_update_admin" on public.profiles
  for update to authenticated
  using (public.is_admin())
  with check (public.is_admin());

drop policy if exists "profiles_insert_admin" on public.profiles;
create policy "profiles_insert_admin" on public.profiles
  for insert to authenticated
  with check (public.is_admin() or id = auth.uid());

-- Workspace data (partagée)
drop policy if exists "workspace_select_members" on public.workspace_data;
create policy "workspace_select_members" on public.workspace_data
  for select to authenticated
  using (public.is_active_member());

drop policy if exists "workspace_insert_admin" on public.workspace_data;
create policy "workspace_insert_admin" on public.workspace_data
  for insert to authenticated
  with check (public.is_admin());

drop policy if exists "workspace_update_admin" on public.workspace_data;
create policy "workspace_update_admin" on public.workspace_data
  for update to authenticated
  using (public.is_admin())
  with check (public.is_admin());

-- Grants (nǸcessaires pour l'acc��s via API Supabase)
grant usage on schema public to anon, authenticated;
grant select, insert, update on public.profiles to authenticated;
grant select, insert, update, delete on public.workspace_data to authenticated;

-- Ligne initiale (vide) — à exécuter une fois
insert into public.workspace_data (id, data)
values ('main', '{"version":9,"settings":{},"chantiers":[],"taches":[],"avancements":[],"fournisseurs":[],"articles":[],"mouvements":[],"devis":[],"commandes":[],"sousTraitants":[],"situations":[],"decomptes":[],"documents":[],"personnel":[],"essaisBeton":[],"rapportsQuotidien":[],"engins":[]}'::jsonb)
on conflict (id) do nothing;

-- Si le compte admin existe déjà dans Auth, créer/promouvoir son profil :
insert into public.profiles (id, email, nom, role, actif)
select id, email, coalesce(raw_user_meta_data ->> 'nom', 'Administrateur'), 'admin', true
from auth.users
where lower(email) = lower('bjawad3003@gmail.com')
on conflict (id) do update set role = 'admin', actif = true, email = excluded.email, updated_at = now();
