-- MeetUp MVP: schema, RLS, helper functions, cron jobs.

-- ---------------------------------------------------------------------------
-- Tables
-- ---------------------------------------------------------------------------

create table if not exists profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  username text not null,
  avatar_url text,
  push_token text,
  created_at timestamptz not null default now()
);

create table if not exists groups (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  invite_code text not null unique,
  owner_id uuid not null references profiles (id) on delete cascade,
  accept_window_minutes int not null default 3 check (accept_window_minutes between 1 and 30),
  created_at timestamptz not null default now()
);

create table if not exists group_members (
  group_id uuid not null references groups (id) on delete cascade,
  user_id uuid not null references profiles (id) on delete cascade,
  role text not null default 'member' check (role in ('owner', 'member')),
  location_sharing boolean not null default false,
  joined_at timestamptz not null default now(),
  primary key (group_id, user_id)
);

create table if not exists member_locations (
  group_id uuid not null references groups (id) on delete cascade,
  user_id uuid not null references profiles (id) on delete cascade,
  lat double precision not null,
  lng double precision not null,
  accuracy_m double precision,
  updated_at timestamptz not null default now(),
  primary key (group_id, user_id)
);

create table if not exists meets (
  id uuid primary key default gen_random_uuid(),
  group_id uuid not null references groups (id) on delete cascade,
  started_by uuid not null references profiles (id) on delete cascade,
  status text not null default 'awaiting_accept'
    check (status in ('awaiting_accept', 'confirmed', 'cancelled', 'active', 'completed')),
  deadline_at timestamptz not null,
  destination_lat double precision,
  destination_lng double precision,
  route_variants jsonb,
  venue_id uuid,
  winner_id uuid,
  accepted_count int not null default 0,
  cancel_reason text,
  created_at timestamptz not null default now(),
  resolved_at timestamptz,
  completed_at timestamptz
);

create table if not exists meet_attendees (
  meet_id uuid not null references meets (id) on delete cascade,
  user_id uuid not null references profiles (id) on delete cascade,
  response text not null default 'pending' check (response in ('pending', 'yes', 'no')),
  accepted_at timestamptz,
  arrived_at timestamptz,
  route_choice text,
  is_winner boolean not null default false,
  primary key (meet_id, user_id)
);

create table if not exists venues (
  id uuid primary key default gen_random_uuid(),
  provider_place_id text not null unique,
  name text not null,
  type text not null check (type in ('parking', 'rest_area')),
  lat double precision not null,
  lng double precision not null,
  cache_cell text not null,
  cached_at timestamptz not null default now()
);

create table if not exists meet_stats (
  meet_id uuid not null references meets (id) on delete cascade,
  user_id uuid not null references profiles (id) on delete cascade,
  avg_speed_mph double precision,
  max_speed_mph double precision,
  stop_count int,
  elevation_gain_m double precision,
  distance_m double precision,
  duration_s double precision,
  primary key (meet_id, user_id)
);

create table if not exists telemetry_points (
  meet_id uuid not null references meets (id) on delete cascade,
  user_id uuid not null references profiles (id) on delete cascade,
  ts timestamptz not null,
  lat double precision not null,
  lng double precision not null,
  speed_mph double precision,
  elevation_m double precision,
  primary key (meet_id, user_id, ts)
);

create index if not exists idx_meets_group_status on meets (group_id, status);
create index if not exists idx_meets_deadline on meets (status, deadline_at);
create index if not exists idx_meet_attendees_user on meet_attendees (user_id);
create index if not exists idx_telemetry_meet on telemetry_points (meet_id, user_id, ts);

-- ---------------------------------------------------------------------------
-- Helper functions (security definer to avoid recursive RLS policies)
-- ---------------------------------------------------------------------------

create or replace function is_group_member(g uuid, u uuid)
returns boolean
language sql
security definer
set search_path = public
as $$
  select exists (
    select 1 from group_members gm where gm.group_id = g and gm.user_id = u
  );
$$;

create or replace function is_group_owner(g uuid, u uuid)
returns boolean
language sql
security definer
set search_path = public
as $$
  select exists (
    select 1 from groups gr where gr.id = g and gr.owner_id = u
  );
$$;

-- ---------------------------------------------------------------------------
-- RLS
-- ---------------------------------------------------------------------------

alter table profiles enable row level security;
alter table groups enable row level security;
alter table group_members enable row level security;
alter table member_locations enable row level security;
alter table meets enable row level security;
alter table meet_attendees enable row level security;
alter table venues enable row level security;
alter table meet_stats enable row level security;
alter table telemetry_points enable row level security;

-- profiles
create policy profiles_select on profiles
  for select using (auth.uid() = id);
create policy profiles_insert on profiles
  for insert with check (auth.uid() = id);
create policy profiles_update on profiles
  for update using (auth.uid() = id) with check (auth.uid() = id);

-- groups
create policy groups_select on groups
  for select using (is_group_member(id, auth.uid()));
create policy groups_insert on groups
  for insert with check (auth.uid() = owner_id);
create policy groups_update on groups
  for update using (is_group_owner(id, auth.uid()));

-- group_members
create policy members_select on group_members
  for select using (is_group_member(group_id, auth.uid()));
create policy members_insert_self on group_members
  for insert with check (user_id = auth.uid());
create policy members_update_own on group_members
  for update using (user_id = auth.uid()) with check (user_id = auth.uid());
create policy members_delete_own on group_members
  for delete using (user_id = auth.uid());

-- member_locations (members only; writes via service role)
create policy locations_select on member_locations
  for select using (is_group_member(group_id, auth.uid()));

-- meets
create policy meets_select on meets
  for select using (is_group_member(group_id, auth.uid()));
create policy meets_insert on meets
  for insert with check (auth.uid() = started_by and is_group_member(group_id, auth.uid()));

-- meet_attendees
create policy attendees_select on meet_attendees
  for select using (
    exists (select 1 from meets m where m.id = meet_id and is_group_member(m.group_id, auth.uid()))
  );
create policy attendees_insert_self on meet_attendees
  for insert with check (user_id = auth.uid());
create policy attendees_update_self on meet_attendees
  for update using (user_id = auth.uid()) with check (user_id = auth.uid());

-- venues (read-only for members; written by service role)
create policy venues_select on venues
  for select using (true);

-- meet_stats
create policy stats_select on meet_stats
  for select using (
    exists (select 1 from meet_attendees ma where ma.meet_id = meet_id and ma.user_id = auth.uid())
  );

-- telemetry_points (members only; writes via service role)
create policy telemetry_select on telemetry_points
  for select using (
    exists (
      select 1 from meet_attendees ma
      where ma.meet_id = telemetry_points.meet_id and ma.user_id = auth.uid()
    )
  );

-- ---------------------------------------------------------------------------
-- Realtime
-- ---------------------------------------------------------------------------

alter publication supabase_realtime add table meets;
alter publication supabase_realtime add table meet_attendees;
alter publication supabase_realtime add table member_locations;

-- ---------------------------------------------------------------------------
-- Triggers
-- ---------------------------------------------------------------------------

-- Winner resolution: called by clients (service role) on arrival.
-- Records arrived_at in receive order; first arrival wins. The meet stays
-- 'active' until every accepted attendee has arrived (or a grace timeout).
create or replace function record_arrival(p_meet_id uuid, p_user_id uuid, p_grace_interval interval default interval '5 minutes')
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  m meets%rowtype;
  att record;
  winner uuid;
begin
  select * into m from meets where id = p_meet_id for update;
  if not found or m.status not in ('confirmed', 'active') then
    return jsonb_build_object('ok', false, 'reason', 'meet_not_active');
  end if;

  select * into att
  from meet_attendees
  where meet_id = p_meet_id and user_id = p_user_id and response = 'yes'
  for update;
  if not found then
    return jsonb_build_object('ok', false, 'reason', 'not_an_accepted_attendee');
  end if;
  if att.arrived_at is not null then
    return jsonb_build_object('ok', true, 'already_arrived', true);
  end if;

  update meet_attendees
  set arrived_at = now()
  where meet_id = p_meet_id and user_id = p_user_id;

  -- First arrival wins.
  update meets
  set winner_id = coalesce(winner_id, p_user_id)
  where id = p_meet_id;

  -- Complete once every accepted attendee has arrived, or the grace window
  -- since the first arrival has passed (late/absent users excluded).
  if exists (
    select 1
    from meet_attendees ma
    where ma.meet_id = p_meet_id and ma.response = 'yes' and ma.arrived_at is null
  )
  and exists (
    select 1
    from meet_attendees ma
    where ma.meet_id = p_meet_id and ma.response = 'yes'
      and ma.arrived_at < now() - p_grace_interval
  ) then
    update meets
    set status = 'completed', completed_at = now()
    where id = p_meet_id;
  elsif not exists (
    select 1
    from meet_attendees ma
    where ma.meet_id = p_meet_id and ma.response = 'yes' and ma.arrived_at is null
  ) then
    update meets
    set status = 'completed', completed_at = now()
    where id = p_meet_id;
  end if;

  return jsonb_build_object('ok', true, 'winner', (select winner_id from meets where id = p_meet_id));
end;
$$;

-- Auto-create profile row on signup.
create or replace function handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  insert into profiles (id, username)
  values (new.id, coalesce(new.raw_user_meta_data->>'username', split_part(new.email, '@', 1)))
  on conflict (id) do nothing;
  return new;
end;
$$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function handle_new_user();

-- Maintain accepted_count + pre-insert attendees when a meet is created.
create or replace function sync_meet_attendees()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if tg_op = 'INSERT' then
    insert into meet_attendees (meet_id, user_id, response)
    select new.id, gm.user_id, 'pending'
    from group_members gm
    where gm.group_id = new.group_id
    on conflict (meet_id, user_id) do nothing;

    update meets
    set accepted_count = (
      select count(*) from meet_attendees
      where meet_id = new.id and response = 'yes'
    )
    where id = new.id;
  end if;
  return new;
end;
$$;

drop trigger if exists meet_attendees_sync on meets;
create trigger meet_attendees_sync
  after insert on meets
  for each row execute function sync_meet_attendees();

-- ---------------------------------------------------------------------------
-- Resolve logic (called from Edge Function / cron)
-- ---------------------------------------------------------------------------

create or replace function resolve_meet(p_meet_id uuid, p_actor uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  m meets%rowtype;
  centroid_lat double precision;
  centroid_lng double precision;
  accepted_cnt int;
begin
  select * into m from meets where id = p_meet_id for update;
  if not found or m.status <> 'awaiting_accept' then
    return;
  end if;

  select count(*) into accepted_cnt
  from meet_attendees ma
  where ma.meet_id = p_meet_id and ma.response = 'yes';

  update meets
  set accepted_count = accepted_cnt
  where id = p_meet_id;

  if accepted_cnt < 2 then
    update meets
    set status = 'cancelled',
        cancel_reason = 'not_enough_accepts',
        resolved_at = now()
    where id = p_meet_id;
    return;
  end if;

  select avg(ml.lat), avg(ml.lng)
  into centroid_lat, centroid_lng
  from member_locations ml
  where ml.group_id = m.group_id
    and ml.user_id in (
      select ma.user_id from meet_attendees ma
      where ma.meet_id = p_meet_id and ma.response = 'yes'
    );

  if centroid_lat is null then
    update meets
    set status = 'cancelled',
        cancel_reason = 'no_locations',
        resolved_at = now()
    where id = p_meet_id;
    return;
  end if;

  update meets
  set status = 'confirmed',
      destination_lat = centroid_lat,
      destination_lng = centroid_lng,
      resolved_at = now()
  where id = p_meet_id;
end;
$$;

-- Sweep expired/early-resolved meets.
create or replace function resolve_due_meets()
returns int
language plpgsql
security definer
set search_path = public
as $$
declare
  n int;
  r record;
begin
  for r in
    select m.id from meets m
    where m.status = 'awaiting_accept'
      and (
        m.deadline_at <= now()
        or exists (
          select 1 from meet_attendees ma
          where ma.meet_id = m.id and ma.response in ('yes', 'no')
          having count(*) = (
            select count(*) from group_members gm where gm.group_id = m.group_id
          )
        )
      )
  loop
    perform resolve_meet(r.id, null);
    n := n + 1;
  end loop;
  return n;
end;
$$;

-- ---------------------------------------------------------------------------
-- Function permissions: internal functions are not callable by clients.
-- (Triggers, pg_cron, and the service role bypass these restrictions.)
-- ---------------------------------------------------------------------------

revoke execute on function public.handle_new_user() from public, anon, authenticated;
revoke execute on function public.is_group_member(uuid, uuid) from public, anon, authenticated;
revoke execute on function public.is_group_owner(uuid, uuid) from public, anon, authenticated;
revoke execute on function public.record_arrival(uuid, uuid, interval) from public, anon, authenticated;
revoke execute on function public.resolve_due_meets() from public, anon, authenticated;
revoke execute on function public.resolve_meet(uuid, uuid) from public, anon, authenticated;
revoke execute on function public.sync_meet_attendees() from public, anon, authenticated;

