-- Apply once in the Supabase SQL Editor after confirming the existing
-- public.users, public.events, and public.registrations columns match this app.
-- Roles are stored in protected tables, never in user-editable metadata.

create schema if not exists private;
revoke all on schema private from public, anon, authenticated;

create table if not exists public.campuses (
  id uuid primary key default gen_random_uuid(),
  name text not null check (length(btrim(name)) > 0),
  created_at timestamptz not null default now()
);

create table if not exists public.campus_memberships (
  id uuid primary key default gen_random_uuid(),
  campus_id uuid not null references public.campuses(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  role text not null check (role in ('campus_admin', 'organizer', 'student')),
  created_at timestamptz not null default now(),
  unique (campus_id, user_id)
);

create index if not exists campus_memberships_user_campus_idx
  on public.campus_memberships (user_id, campus_id);

create table if not exists public.platform_roles (
  user_id uuid primary key references auth.users(id) on delete cascade,
  role text not null check (role = 'platform_admin'),
  created_at timestamptz not null default now()
);

alter table public.events
  add column if not exists campus_id uuid references public.campuses(id) on delete set null;

create index if not exists events_campus_id_idx
  on public.events (campus_id);

alter table public.users enable row level security;
alter table public.events enable row level security;
alter table public.registrations enable row level security;
alter table public.campuses enable row level security;
alter table public.campus_memberships enable row level security;
alter table public.platform_roles enable row level security;

do $$
declare
  existing_policy record;
begin
  for existing_policy in
    select policyname, tablename
    from pg_policies
    where schemaname = 'public'
      and tablename in (
        'users', 'events', 'registrations', 'campuses',
        'campus_memberships', 'platform_roles'
      )
  loop
    execute format(
      'drop policy %I on public.%I',
      existing_policy.policyname,
      existing_policy.tablename
    );
  end loop;
end
$$;

revoke all on public.users, public.events, public.registrations,
  public.campuses, public.campus_memberships, public.platform_roles
  from public, anon, authenticated;

grant select on public.events to anon, authenticated;
grant select on public.users, public.registrations, public.campuses,
  public.campus_memberships, public.platform_roles to authenticated;
grant insert, delete on public.registrations to authenticated;
grant insert, update, delete on public.events to authenticated;

drop policy if exists users_read_self_or_event_staff on public.users;
create policy users_read_self_or_event_staff
on public.users for select to authenticated
using (
  id = (select auth.uid())
  or exists (
    select 1
    from public.registrations r
    join public.events e on e.id = r.event_id
    where r.user_id = users.id
      and (
        e.organizer_id = (select auth.uid())
        or exists (
          select 1 from public.campus_memberships cm
          where cm.user_id = (select auth.uid())
            and cm.campus_id = e.campus_id
            and cm.role = 'campus_admin'
        )
        or exists (
          select 1 from public.platform_roles pr
          where pr.user_id = (select auth.uid())
        )
      )
  )
);

drop policy if exists events_read_public on public.events;
create policy events_read_public
on public.events for select to anon, authenticated
using (true);

drop policy if exists events_insert_authorized on public.events;
create policy events_insert_authorized
on public.events for insert to authenticated
with check (
  exists (
    select 1 from public.campus_memberships cm
    where cm.user_id = (select auth.uid())
      and cm.campus_id = events.campus_id
      and (
        cm.role = 'campus_admin'
        or (cm.role = 'organizer' and events.organizer_id = (select auth.uid()))
      )
  )
  or exists (
    select 1 from public.platform_roles pr
    where pr.user_id = (select auth.uid())
  )
);

drop policy if exists events_update_authorized on public.events;
create policy events_update_authorized
on public.events for update to authenticated
using (
  exists (
    select 1 from public.campus_memberships cm
    where cm.user_id = (select auth.uid())
      and cm.campus_id = events.campus_id
      and (
        cm.role = 'campus_admin'
        or (cm.role = 'organizer' and events.organizer_id = (select auth.uid()))
      )
  )
  or exists (
    select 1 from public.platform_roles pr
    where pr.user_id = (select auth.uid())
  )
)
with check (
  exists (
    select 1 from public.campus_memberships cm
    where cm.user_id = (select auth.uid())
      and cm.campus_id = events.campus_id
      and (
        cm.role = 'campus_admin'
        or (cm.role = 'organizer' and events.organizer_id = (select auth.uid()))
      )
  )
  or exists (
    select 1 from public.platform_roles pr
    where pr.user_id = (select auth.uid())
  )
);

drop policy if exists events_delete_authorized on public.events;
create policy events_delete_authorized
on public.events for delete to authenticated
using (
  exists (
    select 1 from public.campus_memberships cm
    where cm.user_id = (select auth.uid())
      and cm.campus_id = events.campus_id
      and (
        cm.role = 'campus_admin'
        or (cm.role = 'organizer' and events.organizer_id = (select auth.uid()))
      )
  )
  or exists (
    select 1 from public.platform_roles pr
    where pr.user_id = (select auth.uid())
  )
);

drop policy if exists registrations_read_self_or_event_staff on public.registrations;
create policy registrations_read_self_or_event_staff
on public.registrations for select to authenticated
using (
  user_id = (select auth.uid())
  or exists (
    select 1 from public.events e
    where e.id = registrations.event_id
      and (
        e.organizer_id = (select auth.uid())
        or exists (
          select 1 from public.campus_memberships cm
          where cm.user_id = (select auth.uid())
            and cm.campus_id = e.campus_id
            and cm.role = 'campus_admin'
        )
        or exists (
          select 1 from public.platform_roles pr
          where pr.user_id = (select auth.uid())
        )
      )
  )
);

drop policy if exists registrations_insert_self on public.registrations;
create policy registrations_insert_self
on public.registrations for insert to authenticated
with check (user_id = (select auth.uid()));

drop policy if exists registrations_delete_self on public.registrations;
create policy registrations_delete_self
on public.registrations for delete to authenticated
using (user_id = (select auth.uid()));

drop policy if exists campuses_read_member on public.campuses;
create policy campuses_read_member
on public.campuses for select to authenticated
using (
  exists (
    select 1 from public.campus_memberships cm
    where cm.campus_id = campuses.id and cm.user_id = (select auth.uid())
  )
  or exists (
    select 1 from public.platform_roles pr
    where pr.user_id = (select auth.uid())
  )
);

drop policy if exists campus_memberships_read_self on public.campus_memberships;
create policy campus_memberships_read_self
on public.campus_memberships for select to authenticated
using (
  user_id = (select auth.uid())
  or exists (
    select 1 from public.platform_roles pr
    where pr.user_id = (select auth.uid())
  )
);

drop policy if exists platform_roles_read_self on public.platform_roles;
create policy platform_roles_read_self
on public.platform_roles for select to authenticated
using (user_id = (select auth.uid()));

create or replace function public.handle_new_auth_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.users (id, email, role)
  values (new.id, new.email, 'student')
  on conflict (id) do update
    set email = excluded.email;
  return new;
end;
$$;

revoke all on function public.handle_new_auth_user() from public, anon, authenticated;
drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
after insert on auth.users
for each row execute function public.handle_new_auth_user();

create or replace function private.guard_event_registration()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  event_capacity integer;
  registration_count bigint;
begin
  if auth.uid() is null or new.user_id is distinct from auth.uid() then
    raise exception 'registration user must match the authenticated user'
      using errcode = '42501';
  end if;

  select e.capacity into event_capacity
  from public.events e
  where e.id = new.event_id
  for update;

  if not found then
    raise exception 'event not found' using errcode = '23503';
  end if;

  if exists (
    select 1 from public.registrations r
    where r.event_id = new.event_id and r.user_id = new.user_id
  ) then
    raise exception 'user is already registered for this event'
      using errcode = '23505';
  end if;

  select count(*) into registration_count
  from public.registrations r
  where r.event_id = new.event_id;

  if event_capacity is not null and registration_count >= event_capacity then
    raise exception 'event is full' using errcode = '23514';
  end if;

  return new;
end;
$$;

revoke all on function private.guard_event_registration() from public, anon, authenticated;
drop trigger if exists guard_event_registration on public.registrations;
create trigger guard_event_registration
before insert on public.registrations
for each row execute function private.guard_event_registration();
