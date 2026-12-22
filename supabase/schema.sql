-- Food Map — Supabase Free schema (personalised friend-graph model)
-- Run this once in a FRESH Supabase project: Dashboard > SQL Editor.
-- Browser clients must only use the anon/publishable key; RLS below is the
-- security boundary. There is deliberately no shared-group model: every user
-- sees their own recommendations plus friends-visible recommendations from
-- their accepted friends only.

create extension if not exists pgcrypto;

-- ---------------------------------------------------------------------------
-- Tables
-- ---------------------------------------------------------------------------

create table if not exists public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  username text not null
    check (username ~ '^[a-z0-9][a-z0-9._]{2,29}$'),
  display_name text not null default 'Food explorer'
    check (char_length(trim(display_name)) between 1 and 80),
  avatar_url text,
  home_city text not null default '',
  home_state text not null default '',
  home_country text not null default '',
  onboarded_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
-- Usernames are unique case-insensitively; stored lowercase by check + client.
create unique index if not exists profiles_username_lower_uidx
  on public.profiles (lower(username));

create table if not exists public.friendships (
  id uuid primary key default gen_random_uuid(),
  requester_id uuid not null references public.profiles(id) on delete cascade,
  addressee_id uuid not null references public.profiles(id) on delete cascade,
  status text not null default 'pending'
    check (status in ('pending', 'accepted', 'blocked')),
  blocked_by uuid references public.profiles(id) on delete cascade,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  responded_at timestamptz,
  check (requester_id <> addressee_id),
  check (
    (status = 'blocked' and blocked_by in (requester_id, addressee_id))
    or (status <> 'blocked' and blocked_by is null)
  )
);
-- One row per unordered pair: prevents duplicates and reverse duplicates,
-- and means a block cannot be bypassed by sending a fresh request.
create unique index if not exists friendships_pair_uidx
  on public.friendships ((least(requester_id, addressee_id)), (greatest(requester_id, addressee_id)));
create index if not exists friendships_requester_status_idx
  on public.friendships (requester_id, status);
create index if not exists friendships_addressee_status_idx
  on public.friendships (addressee_id, status);

create table if not exists public.friend_invites (
  id uuid primary key default gen_random_uuid(),
  inviter_id uuid not null references public.profiles(id) on delete cascade,
  code text not null unique,
  expires_at timestamptz not null default (now() + interval '30 days'),
  max_uses integer not null default 25 check (max_uses > 0),
  uses integer not null default 0 check (uses >= 0),
  revoked_at timestamptz,
  created_at timestamptz not null default now()
);
create index if not exists friend_invites_inviter_idx on public.friend_invites (inviter_id);

create table if not exists public.places (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(trim(name)) between 1 and 120),
  -- Free-form location. Launch seed is Delhi/Noida/Gurgaon; any city works.
  city text not null check (char_length(trim(city)) between 1 and 80),
  state text not null default '' check (char_length(state) <= 80),
  country text not null default '' check (char_length(country) <= 80),
  area text not null default '' check (char_length(area) <= 120),
  cuisine text[] not null default '{}',
  tags text[] not null default '{}',
  price_level integer not null default 2 check (price_level between 1 and 4),
  lat double precision not null check (lat between -90 and 90),
  lng double precision not null check (lng between -180 and 180),
  source_url text not null default '',
  added_by uuid not null references public.profiles(id) on delete cascade,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists places_city_idx
  on public.places (lower(city), lower(state), lower(country));
create index if not exists places_lat_lng_idx on public.places (lat, lng);
create index if not exists places_added_by_idx on public.places (added_by);
create index if not exists places_created_at_idx on public.places (created_at desc);
create index if not exists places_cuisine_gin_idx on public.places using gin (cuisine);
create index if not exists places_tags_gin_idx on public.places using gin (tags);

create table if not exists public.place_entries (
  id uuid primary key default gen_random_uuid(),
  place_id uuid not null references public.places(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  status text not null check (status in ('want_to_visit', 'visited')),
  rating integer check (rating between 1 and 10),
  must_order text not null default '',
  notes text not null default '',
  -- 'public' is reserved for a future discovery feature and intentionally
  -- not allowed yet, so nothing can accidentally become world-visible.
  visibility text not null default 'friends'
    check (visibility in ('private', 'friends')),
  visited_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (place_id, user_id)
);
create index if not exists place_entries_place_idx on public.place_entries (place_id);
create index if not exists place_entries_user_visibility_idx
  on public.place_entries (user_id, visibility);
create index if not exists place_entries_updated_at_idx on public.place_entries (updated_at desc);

-- Minimal moderation hook: users can report a place/entry/profile. Reports
-- are write-only for app users; review them in the Supabase dashboard.
create table if not exists public.reports (
  id uuid primary key default gen_random_uuid(),
  reporter_id uuid not null references public.profiles(id) on delete cascade,
  target_type text not null check (target_type in ('place', 'entry', 'profile')),
  target_id uuid not null,
  reason text not null default '' check (char_length(reason) <= 500),
  created_at timestamptz not null default now()
);
create index if not exists reports_created_at_idx on public.reports (created_at desc);

-- ---------------------------------------------------------------------------
-- Triggers
-- ---------------------------------------------------------------------------

create or replace function public.touch_updated_at()
returns trigger language plpgsql as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

drop trigger if exists profiles_touch_updated_at on public.profiles;
create trigger profiles_touch_updated_at before update on public.profiles
for each row execute function public.touch_updated_at();

drop trigger if exists friendships_touch_updated_at on public.friendships;
create trigger friendships_touch_updated_at before update on public.friendships
for each row execute function public.touch_updated_at();

drop trigger if exists places_touch_updated_at on public.places;
create trigger places_touch_updated_at before update on public.places
for each row execute function public.touch_updated_at();

drop trigger if exists place_entries_touch_updated_at on public.place_entries;
create trigger place_entries_touch_updated_at before update on public.place_entries
for each row execute function public.touch_updated_at();

-- Create a profile with a unique username automatically on sign-up.
-- The email itself is never copied into profiles or exposed to other users.
create or replace function public.handle_new_user()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  base text;
  candidate text;
  suffix integer := 0;
begin
  base := regexp_replace(lower(coalesce(nullif(new.raw_user_meta_data->>'username', ''), split_part(coalesce(new.email, 'foodie'), '@', 1))), '[^a-z0-9._]', '.', 'g');
  base := trim(both '.' from base);
  if char_length(base) < 3 then base := 'foodie.' || base; end if;
  base := left(base, 24);
  candidate := base;
  while exists (select 1 from public.profiles where lower(username) = candidate) loop
    suffix := suffix + 1;
    candidate := left(base, 24) || '.' || suffix::text;
  end loop;
  insert into public.profiles(id, username, display_name, home_city, onboarded_at)
  values (
    new.id,
    candidate,
    coalesce(nullif(trim(new.raw_user_meta_data->>'display_name'), ''), nullif(trim(split_part(coalesce(new.email, ''), '@', 1)), ''), 'Food explorer'),
    coalesce(new.raw_user_meta_data->>'home_city', ''),
    case when nullif(new.raw_user_meta_data->>'username', '') is not null then now() else null end
  )
  on conflict (id) do nothing;
  return new;
end;
$$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created after insert on auth.users
for each row execute function public.handle_new_user();

-- ---------------------------------------------------------------------------
-- Visibility helpers (security definer, fixed search_path).
-- These bypass RLS internally, so policies that call them cannot recurse.
-- ---------------------------------------------------------------------------

create or replace function public.is_friend(viewer_id uuid, other_id uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select viewer_id is not null and other_id is not null and exists (
    select 1 from public.friendships f
    where f.status = 'accepted'
      and ((f.requester_id = viewer_id and f.addressee_id = other_id)
        or (f.requester_id = other_id and f.addressee_id = viewer_id))
  );
$$;

create or replace function public.is_friend(other_id uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select public.is_friend(auth.uid(), other_id);
$$;

create or replace function public.is_blocked_between(a uuid, b uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select a is not null and b is not null and exists (
    select 1 from public.friendships f
    where f.status = 'blocked'
      and ((f.requester_id = a and f.addressee_id = b)
        or (f.requester_id = b and f.addressee_id = a))
  );
$$;

create or replace function public.can_view_entry(target_entry_id uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from public.place_entries e
    where e.id = target_entry_id
      and (
        e.user_id = auth.uid()
        or (
          e.visibility = 'friends'
          and public.is_friend(auth.uid(), e.user_id)
          and not public.is_blocked_between(auth.uid(), e.user_id)
        )
      )
  );
$$;

-- A place is visible only to its creator or to someone with a visible entry
-- on it. A non-friend's place therefore stays hidden even if you guess its id.
create or replace function public.can_view_place(target_place_id uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from public.places p
    where p.id = target_place_id
      and (
        p.added_by = auth.uid()
        or exists (
          select 1 from public.place_entries e
          where e.place_id = p.id and public.can_view_entry(e.id)
        )
      )
  );
$$;

-- Profiles are visible to self, to anyone you have a friendship row with
-- (pending/accepted/blocked, so request lists can render), and to viewers of
-- your visible recommendations. Emails live only in auth.users, never here.
create or replace function public.can_view_profile(target_profile_id uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select auth.uid() is not null and (
    target_profile_id = auth.uid()
    or exists (
      select 1 from public.friendships f
      where (f.requester_id = auth.uid() and f.addressee_id = target_profile_id)
         or (f.requester_id = target_profile_id and f.addressee_id = auth.uid())
    )
    or exists (
      select 1 from public.place_entries e
      where e.user_id = target_profile_id and public.can_view_entry(e.id)
    )
  );
$$;

-- ---------------------------------------------------------------------------
-- RPCs: all friendship writes go through these so blocked/duplicate/reverse
-- cases are handled in one place. Direct table writes are not granted by RLS.
-- ---------------------------------------------------------------------------

-- Exact/prefix username search. Returns no email, excludes blocked pairs,
-- caps results. Requires at least 3 characters to avoid directory scraping.
create or replace function public.search_profiles(search_query text)
returns table (id uuid, username text, display_name text, relationship text)
language plpgsql stable security definer set search_path = public as $$
declare
  q text := lower(trim(coalesce(search_query, '')));
begin
  if auth.uid() is null then raise exception 'Not authenticated'; end if;
  if char_length(q) < 3 then return; end if;
  return query
  select p.id, p.username, p.display_name,
    case
      when f.id is null then 'none'
      when f.status = 'accepted' then 'friends'
      when f.status = 'blocked' then 'blocked'
      when f.requester_id = auth.uid() then 'outgoing'
      else 'incoming'
    end
  from public.profiles p
  left join public.friendships f
    on (f.requester_id = auth.uid() and f.addressee_id = p.id)
    or (f.requester_id = p.id and f.addressee_id = auth.uid())
  where p.id <> auth.uid()
    and lower(p.username) like q || '%'
    and not public.is_blocked_between(auth.uid(), p.id)
  order by (lower(p.username) = q) desc, p.username
  limit 10;
end;
$$;

create or replace function public.send_friend_request(target_username text)
returns text language plpgsql security definer set search_path = public as $$
declare
  target public.profiles%rowtype;
  existing public.friendships%rowtype;
begin
  if auth.uid() is null then raise exception 'Not authenticated'; end if;
  select * into target from public.profiles
  where lower(username) = lower(trim(coalesce(target_username, '')));
  if not found then raise exception 'No user with that username'; end if;
  if target.id = auth.uid() then raise exception 'You cannot add yourself'; end if;

  select * into existing from public.friendships
  where (requester_id = auth.uid() and addressee_id = target.id)
     or (requester_id = target.id and addressee_id = auth.uid())
  for update;

  if found then
    if existing.status = 'blocked' then raise exception 'This user is not available'; end if;
    if existing.status = 'accepted' then return 'already_friends'; end if;
    if existing.requester_id = auth.uid() then return 'already_requested'; end if;
    -- They already requested you: sending one back accepts theirs.
    update public.friendships
    set status = 'accepted', responded_at = now()
    where id = existing.id;
    return 'accepted';
  end if;

  insert into public.friendships(requester_id, addressee_id, status)
  values (auth.uid(), target.id, 'pending');
  return 'requested';
end;
$$;

create or replace function public.respond_friend_request(target_friendship_id uuid, accept boolean)
returns text language plpgsql security definer set search_path = public as $$
declare
  row_found public.friendships%rowtype;
begin
  select * into row_found from public.friendships where id = target_friendship_id for update;
  if not found then raise exception 'Friend request not found'; end if;
  if row_found.addressee_id <> auth.uid() or row_found.status <> 'pending' then
    raise exception 'Only the recipient can respond to a pending request';
  end if;
  if accept then
    update public.friendships set status = 'accepted', responded_at = now()
    where id = target_friendship_id;
    return 'accepted';
  end if;
  delete from public.friendships where id = target_friendship_id;
  return 'declined';
end;
$$;

-- Removes an accepted friendship or cancels your own outgoing request.
-- Their recommendations disappear from your map immediately (RLS re-checks
-- the friendship on every read).
create or replace function public.remove_friendship(target_friendship_id uuid)
returns text language plpgsql security definer set search_path = public as $$
declare
  row_found public.friendships%rowtype;
begin
  select * into row_found from public.friendships where id = target_friendship_id for update;
  if not found then raise exception 'Friendship not found'; end if;
  if auth.uid() not in (row_found.requester_id, row_found.addressee_id) then
    raise exception 'Not your friendship';
  end if;
  if row_found.status = 'blocked' then
    raise exception 'Use unblock to remove a block';
  end if;
  if row_found.status = 'pending' and row_found.requester_id <> auth.uid() then
    raise exception 'Use respond_friend_request to decline';
  end if;
  delete from public.friendships where id = target_friendship_id;
  return 'removed';
end;
$$;

create or replace function public.block_user(target_user_id uuid)
returns text language plpgsql security definer set search_path = public as $$
declare
  existing public.friendships%rowtype;
begin
  if auth.uid() is null then raise exception 'Not authenticated'; end if;
  if target_user_id = auth.uid() then raise exception 'You cannot block yourself'; end if;
  if not exists (select 1 from public.profiles where id = target_user_id) then
    raise exception 'User not found';
  end if;
  select * into existing from public.friendships
  where (requester_id = auth.uid() and addressee_id = target_user_id)
     or (requester_id = target_user_id and addressee_id = auth.uid())
  for update;
  if found then
    if existing.status = 'blocked' and existing.blocked_by = auth.uid() then
      return 'already_blocked';
    end if;
    update public.friendships
    set status = 'blocked', blocked_by = auth.uid(), responded_at = now()
    where id = existing.id;
  else
    insert into public.friendships(requester_id, addressee_id, status, blocked_by)
    values (auth.uid(), target_user_id, 'blocked', auth.uid());
  end if;
  return 'blocked';
end;
$$;

create or replace function public.unblock_user(target_user_id uuid)
returns text language plpgsql security definer set search_path = public as $$
begin
  delete from public.friendships
  where status = 'blocked' and blocked_by = auth.uid()
    and ((requester_id = auth.uid() and addressee_id = target_user_id)
      or (requester_id = target_user_id and addressee_id = auth.uid()));
  if not found then raise exception 'You have not blocked this user'; end if;
  return 'unblocked';
end;
$$;

-- Friend invite links identify the inviter. Redeeming one after sign-in
-- creates a friend request from the inviter; the redeemer accepts it in
-- the Friends tab, so nobody is added without an explicit accept.
create or replace function public.create_friend_invite()
returns text language plpgsql security definer set search_path = public as $$
declare
  new_code text;
begin
  if auth.uid() is null then raise exception 'Not authenticated'; end if;
  new_code := upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 12));
  insert into public.friend_invites(inviter_id, code) values (auth.uid(), new_code);
  return new_code;
end;
$$;

create or replace function public.redeem_friend_invite(invite_code text)
returns text language plpgsql security definer set search_path = public as $$
declare
  invite_row public.friend_invites%rowtype;
  existing public.friendships%rowtype;
begin
  if auth.uid() is null then raise exception 'Not authenticated'; end if;
  select * into invite_row from public.friend_invites
  where code = upper(trim(coalesce(invite_code, '')))
    and revoked_at is null
    and expires_at > now()
    and uses < max_uses
  for update;
  if not found then raise exception 'Invite is invalid, expired, or fully used'; end if;
  if invite_row.inviter_id = auth.uid() then
    raise exception 'That is your own invite link';
  end if;
  if public.is_blocked_between(auth.uid(), invite_row.inviter_id) then
    raise exception 'This invite is not available';
  end if;

  select * into existing from public.friendships
  where (requester_id = auth.uid() and addressee_id = invite_row.inviter_id)
     or (requester_id = invite_row.inviter_id and addressee_id = auth.uid())
  for update;

  if found and existing.status = 'accepted' then
    return 'already_friends';
  end if;
  if found and existing.status = 'pending' then
    if existing.requester_id = auth.uid() then
      -- Redeemer had already requested the inviter; redeeming accepts it.
      update public.friendships
      set status = 'accepted', responded_at = now()
      where id = existing.id;
      update public.friend_invites set uses = uses + 1 where id = invite_row.id;
      return 'accepted';
    end if;
    return 'already_requested';
  end if;

  insert into public.friendships(requester_id, addressee_id, status)
  values (invite_row.inviter_id, auth.uid(), 'pending');
  update public.friend_invites set uses = uses + 1 where id = invite_row.id;
  return 'requested';
end;
$$;

-- ---------------------------------------------------------------------------
-- Row-level security
-- ---------------------------------------------------------------------------

alter table public.profiles enable row level security;
alter table public.friendships enable row level security;
alter table public.friend_invites enable row level security;
alter table public.places enable row level security;
alter table public.place_entries enable row level security;
alter table public.reports enable row level security;

drop policy if exists profiles_select_visible on public.profiles;
create policy profiles_select_visible on public.profiles
for select to authenticated using (public.can_view_profile(id));
drop policy if exists profiles_insert_own on public.profiles;
create policy profiles_insert_own on public.profiles
for insert to authenticated with check (id = auth.uid());
drop policy if exists profiles_update_own on public.profiles;
create policy profiles_update_own on public.profiles
for update to authenticated using (id = auth.uid()) with check (id = auth.uid());

-- Friendships: participants can read; all writes go through the RPCs above.
drop policy if exists friendships_select_participant on public.friendships;
create policy friendships_select_participant on public.friendships
for select to authenticated using (auth.uid() in (requester_id, addressee_id));

-- Invites: only the inviter can see/revoke their own; creation/redemption via RPC.
drop policy if exists friend_invites_select_own on public.friend_invites;
create policy friend_invites_select_own on public.friend_invites
for select to authenticated using (inviter_id = auth.uid());
drop policy if exists friend_invites_update_own on public.friend_invites;
create policy friend_invites_update_own on public.friend_invites
for update to authenticated
using (inviter_id = auth.uid())
with check (inviter_id = auth.uid());

-- Places: readable only via can_view_place; only the creator edits/deletes
-- the place record itself. Friends add their own entry instead.
drop policy if exists places_select_visible on public.places;
create policy places_select_visible on public.places
for select to authenticated using (public.can_view_place(id));
drop policy if exists places_insert_own on public.places;
create policy places_insert_own on public.places
for insert to authenticated with check (added_by = auth.uid());
drop policy if exists places_update_own on public.places;
create policy places_update_own on public.places
for update to authenticated
using (added_by = auth.uid())
with check (added_by = auth.uid());
drop policy if exists places_delete_own on public.places;
create policy places_delete_own on public.places
for delete to authenticated using (added_by = auth.uid());

-- Entries: the personalised-map boundary. Own entries always visible;
-- friends' entries only when friends-visible and the friendship is accepted.
drop policy if exists place_entries_select_visible on public.place_entries;
create policy place_entries_select_visible on public.place_entries
for select to authenticated using (public.can_view_entry(id));
drop policy if exists place_entries_insert_own on public.place_entries;
create policy place_entries_insert_own on public.place_entries
for insert to authenticated
with check (user_id = auth.uid() and public.can_view_place(place_id));
drop policy if exists place_entries_update_own on public.place_entries;
create policy place_entries_update_own on public.place_entries
for update to authenticated
using (user_id = auth.uid())
with check (user_id = auth.uid() and public.can_view_place(place_id));
drop policy if exists place_entries_delete_own on public.place_entries;
create policy place_entries_delete_own on public.place_entries
for delete to authenticated using (user_id = auth.uid());

-- Reports: write-only for app users.
drop policy if exists reports_insert_own on public.reports;
create policy reports_insert_own on public.reports
for insert to authenticated with check (reporter_id = auth.uid());

-- ---------------------------------------------------------------------------
-- Function grants (authenticated only; nothing for anon)
-- ---------------------------------------------------------------------------

revoke all on function public.is_friend(uuid, uuid) from public;
revoke all on function public.is_friend(uuid) from public;
revoke all on function public.is_blocked_between(uuid, uuid) from public;
revoke all on function public.can_view_entry(uuid) from public;
revoke all on function public.can_view_place(uuid) from public;
revoke all on function public.can_view_profile(uuid) from public;
revoke all on function public.search_profiles(text) from public;
revoke all on function public.send_friend_request(text) from public;
revoke all on function public.respond_friend_request(uuid, boolean) from public;
revoke all on function public.remove_friendship(uuid) from public;
revoke all on function public.block_user(uuid) from public;
revoke all on function public.unblock_user(uuid) from public;
revoke all on function public.create_friend_invite() from public;
revoke all on function public.redeem_friend_invite(text) from public;

grant execute on function public.is_friend(uuid, uuid) to authenticated;
grant execute on function public.is_friend(uuid) to authenticated;
grant execute on function public.is_blocked_between(uuid, uuid) to authenticated;
grant execute on function public.can_view_entry(uuid) to authenticated;
grant execute on function public.can_view_place(uuid) to authenticated;
grant execute on function public.can_view_profile(uuid) to authenticated;
grant execute on function public.search_profiles(text) to authenticated;
grant execute on function public.send_friend_request(text) to authenticated;
grant execute on function public.respond_friend_request(uuid, boolean) to authenticated;
grant execute on function public.remove_friendship(uuid) to authenticated;
grant execute on function public.block_user(uuid) to authenticated;
grant execute on function public.unblock_user(uuid) to authenticated;
grant execute on function public.create_friend_invite() to authenticated;
grant execute on function public.redeem_friend_invite(text) to authenticated;


-- Explicit table privileges (RLS policies above still decide row access).
revoke all on public.profiles, public.friendships, public.friend_invites,
  public.places, public.place_entries, public.reports from anon;
grant select, insert, update on public.profiles to authenticated;
grant select on public.friendships to authenticated;
grant select, update on public.friend_invites to authenticated;
grant select, insert, update, delete on public.places to authenticated;
grant select, insert, update, delete on public.place_entries to authenticated;
grant insert on public.reports to authenticated;
