-- Nova Vote Supabase schema
-- Run this entire file in the Supabase SQL Editor.

create extension if not exists pgcrypto;

create table if not exists public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  role text not null check (role in ('admin', 'student')),
  name text not null,
  student_id text,
  username text,
  class_name text not null default '',
  email text not null,
  must_reset boolean not null default false,
  privacy_accepted_at timestamptz,
  created_at timestamptz not null default now(),
  constraint profiles_student_id_unique unique (student_id),
  constraint profiles_username_unique unique (username),
  constraint profiles_email_unique unique (email)
);

alter table public.profiles
add column if not exists privacy_accepted_at timestamptz;

create table if not exists public.positions (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  sort_order integer not null default 0,
  created_at timestamptz not null default now(),
  constraint positions_name_unique unique (name)
);

create table if not exists public.candidates (
  id uuid primary key default gen_random_uuid(),
  position_id uuid not null references public.positions(id) on delete cascade,
  name text not null,
  manifesto text not null default '',
  created_at timestamptz not null default now()
);

create table if not exists public.election_settings (
  id boolean primary key default true check (id),
  start_at timestamptz not null,
  end_at timestamptz not null,
  updated_at timestamptz not null default now(),
  constraint election_times_valid check (end_at > start_at)
);

create table if not exists public.votes (
  id uuid primary key default gen_random_uuid(),
  voter_id uuid not null references public.profiles(id) on delete cascade,
  position_id uuid not null references public.positions(id) on delete cascade,
  candidate_id uuid not null references public.candidates(id) on delete cascade,
  created_at timestamptz not null default now(),
  constraint one_vote_per_position unique (voter_id, position_id)
);

create index if not exists votes_position_candidate_idx on public.votes(position_id, candidate_id);
create index if not exists votes_voter_idx on public.votes(voter_id);

create or replace function public.is_admin()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1 from public.profiles
    where id = auth.uid() and role = 'admin'
  );
$$;

create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  insert into public.profiles (
    id, role, name, student_id, username, class_name, email, must_reset
  )
  values (
    new.id,
    coalesce(new.raw_user_meta_data->>'role', 'student'),
    coalesce(new.raw_user_meta_data->>'name', split_part(new.email, '@', 1)),
    nullif(new.raw_user_meta_data->>'student_id', ''),
    nullif(new.raw_user_meta_data->>'username', ''),
    coalesce(new.raw_user_meta_data->>'class_name', ''),
    new.email,
    coalesce((new.raw_user_meta_data->>'must_reset')::boolean, false)
  )
  on conflict (id) do update set
    role = excluded.role,
    name = excluded.name,
    student_id = excluded.student_id,
    username = excluded.username,
    class_name = excluded.class_name,
    email = excluded.email,
    must_reset = excluded.must_reset;
  return new;
end;
$$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
after insert on auth.users
for each row execute function public.handle_new_user();

create or replace function public.lookup_login_identifier(p_identifier text)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  found public.profiles;
begin
  select * into found
  from public.profiles
  where lower(student_id) = lower(trim(p_identifier))
     or lower(username) = lower(trim(p_identifier))
     or lower(email) = lower(trim(p_identifier))
  limit 1;

  if found.id is null then
    return null;
  end if;
  return jsonb_build_object('email', found.email, 'role', found.role);
end;
$$;

create or replace function public.complete_password_reset()
returns void
language sql
security definer
set search_path = public
as $$
  update public.profiles
  set must_reset = false
  where id = auth.uid();
$$;

create or replace function public.accept_privacy_policy()
returns timestamptz
language plpgsql
security definer
set search_path = public
as $$
declare
  accepted_at timestamptz;
begin
  if auth.uid() is null then
    raise exception 'Authentication required';
  end if;

  update public.profiles
  set privacy_accepted_at = coalesce(privacy_accepted_at, now())
  where id = auth.uid()
  returning privacy_accepted_at into accepted_at;

  if accepted_at is null then
    raise exception 'Account profile is unavailable';
  end if;
  return accepted_at;
end;
$$;

create or replace function public.cast_votes(p_picks jsonb)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  pick record;
  settings public.election_settings;
begin
  if auth.uid() is null then
    raise exception 'Authentication required';
  end if;
  if not exists (
    select 1 from public.profiles
    where id = auth.uid() and role = 'student'
  ) then
    raise exception 'Student account required';
  end if;
  select * into settings from public.election_settings where id = true;
  if settings.id is null or now() < settings.start_at or now() > settings.end_at then
    raise exception 'Voting is not currently open';
  end if;
  if p_picks is null or jsonb_typeof(p_picks) <> 'array' or jsonb_array_length(p_picks) = 0 then
    raise exception 'At least one vote is required';
  end if;

  for pick in
    select * from jsonb_to_recordset(p_picks)
    as x(position_id uuid, candidate_id uuid)
  loop
    if pick.position_id is null or pick.candidate_id is null then
      raise exception 'Invalid vote';
    end if;
    if not exists (
      select 1 from public.candidates
      where id = pick.candidate_id and position_id = pick.position_id
    ) then
      raise exception 'Candidate does not belong to this position';
    end if;
    if exists (
      select 1 from public.votes
      where voter_id = auth.uid() and position_id = pick.position_id
    ) then
      raise exception 'A vote was already recorded for this position';
    end if;
    insert into public.votes(voter_id, position_id, candidate_id)
    values (auth.uid(), pick.position_id, pick.candidate_id);
  end loop;
end;
$$;

create or replace function public.get_results()
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  settings public.election_settings;
begin
  select * into settings from public.election_settings where id = true;
  if settings.id is null or (now() <= settings.end_at and not public.is_admin()) then
    return '[]'::jsonb;
  end if;

  return (
    select coalesce(jsonb_agg(
      jsonb_build_object(
        'id', p.id,
        'name', p.name,
        'candidates', (
          select coalesce(jsonb_agg(
            jsonb_build_object(
              'id', c.id,
              'name', c.name,
              'manifesto', c.manifesto,
              'votes', (
                select count(*)::integer
                from public.votes v
                where v.candidate_id = c.id
              )
            )
            order by c.name
          ), '[]'::jsonb)
          from public.candidates c
          where c.position_id = p.id
        )
      )
      order by p.sort_order, p.name
    ), '[]'::jsonb)
    from public.positions p
  );
end;
$$;

alter table public.profiles enable row level security;
alter table public.positions enable row level security;
alter table public.candidates enable row level security;
alter table public.election_settings enable row level security;
alter table public.votes enable row level security;

create policy "profiles select own" on public.profiles
for select using (auth.uid() = id or public.is_admin());
create policy "profiles admin update" on public.profiles
for update using (public.is_admin()) with check (public.is_admin());

create policy "positions public read" on public.positions
for select using (true);
create policy "positions admin write" on public.positions
for all using (public.is_admin()) with check (public.is_admin());

create policy "candidates public read" on public.candidates
for select using (true);
create policy "candidates admin write" on public.candidates
for all using (public.is_admin()) with check (public.is_admin());

create policy "settings public read" on public.election_settings
for select using (true);
create policy "settings admin write" on public.election_settings
for all using (public.is_admin()) with check (public.is_admin());

create policy "votes own read" on public.votes
for select using (auth.uid() = voter_id);
create policy "votes admin read" on public.votes
for select using (public.is_admin());
create policy "votes admin delete" on public.votes
for delete using (public.is_admin());

grant execute on function public.lookup_login_identifier(text) to anon, authenticated;
grant execute on function public.complete_password_reset() to authenticated;
revoke all on function public.accept_privacy_policy() from public;
grant execute on function public.accept_privacy_policy() to authenticated;
grant execute on function public.cast_votes(jsonb) to authenticated;
grant execute on function public.get_results() to anon, authenticated;
grant select on public.profiles to authenticated;
grant select on public.positions to anon, authenticated;
grant select on public.candidates to anon, authenticated;
grant select on public.election_settings to anon, authenticated;
grant select on public.votes to authenticated;
grant insert, update, delete on public.positions to authenticated;
grant insert, update, delete on public.candidates to authenticated;
grant insert, update, delete on public.election_settings to authenticated;
grant delete on public.votes to authenticated;
