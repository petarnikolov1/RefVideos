-- What happened in each First and Second League match (goals, cards, substitutions, VAR reviews, each with its
-- minute), read by stats-sync from bulgarian-football.com's statistics; where each half starts in a club's
-- full-match recording on ebfu.net, marked by members, so the minutes lead to the right moment of the recording;
-- the events members mark themselves (the Third League) and admins' corrections of any match's events; and the
-- site's wording of the statistics' card reasons. Applied as the migration members_events_and_sheets_leagues.

create table if not exists public.match_events (
  match_id   text primary key references public.football_matches(id) on delete cascade,
  league     text not null,
  round      int,
  source     text,                       -- the statistics page and the match's anchor
  events     jsonb not null default '[]', -- [{ k, min, m, x, h, side, n, p, p2, s, why, v, what, first, final, … }]
  stop       int[],                      -- each half's added time, in minutes
  codes      text[],                     -- the statistics' codes for the home and away team
  updated_at timestamptz not null default now()
);
alter table public.match_events enable row level security;
drop policy if exists "match events: public read" on public.match_events;
create policy "match events: public read" on public.match_events for select using (true);
revoke insert, update, delete, truncate on public.match_events from anon, authenticated;

create table if not exists public.recording_marks (
  rec        text primary key,            -- '<league>|<match id>|home' or '…|away': whose recording
  match_id   text not null references public.football_matches(id) on delete cascade,
  k1         real check (k1 is null or k1 >= 0),   -- seconds into the recording where the first half starts
  k2         real check (k2 is null or k2 >= 0),   -- … and the second half
  e1         real check (e1 is null or e1 >= 0),   -- where the first half ends (its final whistle)
  e2         real check (e2 is null or e2 >= 0),   -- … and the second half
  set_by     uuid default auth.uid() references auth.users(id) on delete set null,
  updated_at timestamptz not null default now()
);
-- (added later: migration recording_marks_half_ends)
alter table public.recording_marks add column if not exists e1 real check (e1 is null or e1 >= 0), add column if not exists e2 real check (e2 is null or e2 >= 0);
alter table public.recording_marks enable row level security;
drop policy if exists "recording marks: approved members read" on public.recording_marks;
drop policy if exists "recording marks: approved members add" on public.recording_marks;
drop policy if exists "recording marks: approved members change" on public.recording_marks;
create policy "recording marks: approved members read" on public.recording_marks for select to authenticated using (private.is_approved());
create policy "recording marks: approved members add" on public.recording_marks for insert to authenticated with check (private.is_approved());
create policy "recording marks: approved members change" on public.recording_marks for update to authenticated using (private.is_approved()) with check (private.is_approved());
revoke delete, truncate on public.recording_marks from anon, authenticated;

-- stats-sync every 15 minutes (the rounds of the last four days, and finished matches still without events), and once a
-- night every round of the season again (the site fills in older matches late)
select cron.unschedule(jobid) from cron.job where jobname in ('stats-sync', 'stats-sync-all');
select cron.schedule('stats-sync', '9-59/15 * * * *', $job$
  select net.http_post(
    url := 'https://zinuspouctowujhocevy.supabase.co/functions/v1/stats-sync',
    headers := jsonb_build_object('Content-Type', 'application/json', 'x-sync-key', (select decrypted_secret from vault.decrypted_secrets where name = 'football_sync_key')),
    body := '{}'::jsonb,
    timeout_milliseconds := 120000)
$job$);
select cron.schedule('stats-sync-all', '17 4 * * *', $job$
  select net.http_post(
    url := 'https://zinuspouctowujhocevy.supabase.co/functions/v1/stats-sync',
    headers := jsonb_build_object('Content-Type', 'application/json', 'x-sync-key', (select decrypted_secret from vault.decrypted_secrets where name = 'football_sync_key')),
    body := '{"all": true}'::jsonb,
    timeout_milliseconds := 150000)
$job$);

-- Events members add themselves (the Third League, from its recordings: the moment in the recording, and the minute if
-- the halves are marked) and the admins' corrections of the statistics' events (base_sig: the event corrected; deleted:
-- hidden). Members change and delete their own; admins anyone's.
create table if not exists public.match_user_events (
  id         bigint generated always as identity primary key,
  match_id   text not null references public.football_matches(id) on delete cascade,
  base_sig   text,
  deleted    boolean not null default false,
  rec        text,
  t          real check (t is null or t >= 0),
  k          text not null check (k in ('goal','pen','og','miss','y','yr','r','sub','var','void','other')),
  min        text check (min is null or length(min) <= 12),
  h          smallint, m smallint, x smallint not null default 0,
  side       text not null default '' check (side in ('h','a','')),
  p          text check (p is null or length(p) <= 80),
  p2         text check (p2 is null or length(p2) <= 80),
  why        text check (why is null or length(why) <= 200),
  s          text check (s is null or length(s) <= 9),
  created_by uuid default auth.uid() references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (match_id, base_sig)
);
create index if not exists match_user_events_match on public.match_user_events(match_id);
alter table public.match_user_events enable row level security;
drop policy if exists "match user events: public read" on public.match_user_events;
drop policy if exists "match user events: approved members add" on public.match_user_events;
drop policy if exists "match user events: own or admin change" on public.match_user_events;
drop policy if exists "match user events: own or admin delete" on public.match_user_events;
create policy "match user events: public read" on public.match_user_events for select using (true);
create policy "match user events: approved members add" on public.match_user_events for insert to authenticated
  with check (private.is_approved() and created_by = (select auth.uid()) and (base_sig is null or private.is_admin()));
create policy "match user events: own or admin change" on public.match_user_events for update to authenticated
  using (private.is_admin() or created_by = (select auth.uid()))
  with check (private.is_admin() or (created_by = (select auth.uid()) and base_sig is null));
create policy "match user events: own or admin delete" on public.match_user_events for delete to authenticated
  using (private.is_admin() or created_by = (select auth.uid()));
revoke insert, update, delete, truncate on public.match_user_events from anon;

-- an admin's wording of a card's reason, for every match ("реплика" → "несъгласие с решение")
create table if not exists public.event_reason_names (
  src        text primary key check (length(src) <= 200),
  dst        text not null check (length(dst) between 1 and 200),
  set_by     uuid default auth.uid() references auth.users(id) on delete set null,
  updated_at timestamptz not null default now()
);
alter table public.event_reason_names enable row level security;
drop policy if exists "event reason names: public read" on public.event_reason_names;
drop policy if exists "event reason names: admins set" on public.event_reason_names;
create policy "event reason names: public read" on public.event_reason_names for select using (true);
create policy "event reason names: admins set" on public.event_reason_names for all to authenticated
  using (private.is_admin()) with check (private.is_admin());
revoke insert, update, delete, truncate on public.event_reason_names from anon;

-- ───────── members' own (private) events, shirt numbers, and sharing one's notes of a match (migration match_notes_sharing) ─────────
-- A private event is seen only by its author and the members they share that match's notes with (match_note_shares);
-- members find each other by name only (member_search, member_names: approved members, no addresses).
alter table public.match_user_events add column if not exists private boolean not null default false;   -- seen only by its author and whom they share with
alter table public.match_user_events add column if not exists n text check (n is null or length(n) <= 3);   -- the player's shirt number
alter table public.match_user_events drop constraint if exists match_user_events_k_check;
alter table public.match_user_events add constraint match_user_events_k_check
  check (k in ('goal','pen','og','miss','y','yr','r','sub','var','void','other','dispute','warn'));
create index if not exists match_user_events_private on public.match_user_events(match_id, created_by) where private;

-- a member's notes of a match, shared with other members (one row a recipient; the notes added later are shared too)
create table if not exists public.match_note_shares (
  match_id   text not null references public.football_matches(id) on delete cascade,
  owner      uuid not null default auth.uid() references auth.users(id) on delete cascade,
  to_user    uuid not null references auth.users(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (match_id, owner, to_user),
  check (owner <> to_user)
);
create index if not exists match_note_shares_to on public.match_note_shares(to_user, created_at desc);

-- is this an approved member (or an admin)? (for the rules below; true or false only)
create or replace function private.is_member(p_id uuid) returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.profiles where id = p_id and (approved or role = 'admin'));
$$;

alter table public.match_note_shares enable row level security;
drop policy if exists "note shares: owner or recipient read" on public.match_note_shares;
drop policy if exists "note shares: owner shares with members" on public.match_note_shares;
drop policy if exists "note shares: owner or recipient remove" on public.match_note_shares;
create policy "note shares: owner or recipient read" on public.match_note_shares for select to authenticated
  using (owner = (select auth.uid()) or to_user = (select auth.uid()));
create policy "note shares: owner shares with members" on public.match_note_shares for insert to authenticated
  with check (owner = (select auth.uid()) and private.is_approved() and private.is_member(to_user));
create policy "note shares: owner or recipient remove" on public.match_note_shares for delete to authenticated
  using (owner = (select auth.uid()) or to_user = (select auth.uid()));
revoke all on public.match_note_shares from anon;
revoke update, truncate on public.match_note_shares from authenticated;

-- the events: everyone sees the public ones; a private one only its author and the members it is shared with
drop policy if exists "match user events: public read" on public.match_user_events;
drop policy if exists "match user events: read" on public.match_user_events;
create policy "match user events: read" on public.match_user_events for select using (
  not private or created_by = (select auth.uid())
  or exists (select 1 from public.match_note_shares s where s.match_id = match_user_events.match_id and s.owner = match_user_events.created_by and s.to_user = (select auth.uid())));
drop policy if exists "match user events: approved members add" on public.match_user_events;
create policy "match user events: approved members add" on public.match_user_events for insert to authenticated
  with check (private.is_approved() and created_by = (select auth.uid()) and (base_sig is null or (private.is_admin() and not private)));
drop policy if exists "match user events: own or admin change" on public.match_user_events;
create policy "match user events: own or admin change" on public.match_user_events for update to authenticated
  using (created_by = (select auth.uid()) or (private.is_admin() and not private))
  with check (created_by = (select auth.uid()) and (base_sig is null or private.is_admin()) or (private.is_admin() and not private));
drop policy if exists "match user events: own or admin delete" on public.match_user_events;
create policy "match user events: own or admin delete" on public.match_user_events for delete to authenticated
  using (created_by = (select auth.uid()) or (private.is_admin() and not private));

-- finding members to share with: approved members only, by name (no addresses), not oneself
drop function if exists public.member_search(text);
create function public.member_search(p_q text)
returns table (id uuid, display_name text, avatar_url text) language sql stable security definer set search_path = public as $$
  select p.id, p.display_name, p.avatar_url from public.profiles p
  where private.is_approved() and (p.approved or p.role = 'admin') and p.id <> auth.uid()
    and (coalesce(trim(p_q), '') = '' or p.display_name ilike '%' || replace(replace(replace(trim(p_q), '\', '\\'), '%', '\%'), '_', '\_') || '%')
  order by lower(p.display_name) limit 30;
$$;
-- members' names and photos by id, for wherever a member's name is shown (migration member_photos_by_name)
drop function if exists public.member_names(uuid[]);
create function public.member_names(p_ids uuid[])
returns table (id uuid, display_name text, avatar_url text) language sql stable security definer set search_path = public as $$
  select p.id, p.display_name, p.avatar_url from public.profiles p where private.is_approved() and p.id = any(p_ids) limit 200;
$$;
revoke all on function public.member_search(text) from public, anon;
revoke all on function public.member_names(uuid[]) from public, anon;
grant execute on function public.member_search(text) to authenticated;
grant execute on function public.member_names(uuid[]) to authenticated;

-- (migration match_notes_read_fix) visitors read the public events without any access to the shares: the share check is a
-- function of its own
create or replace function private.note_shared(p_match text, p_owner uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select auth.uid() is not null and exists (select 1 from public.match_note_shares s where s.match_id = p_match and s.owner = p_owner and s.to_user = auth.uid());
$$;
grant usage on schema private to anon, authenticated;
revoke all on function private.note_shared(text, uuid) from public;
grant execute on function private.note_shared(text, uuid) to anon, authenticated;
drop policy if exists "match user events: read" on public.match_user_events;
create policy "match user events: read" on public.match_user_events for select using (
  not private or created_by = (select auth.uid()) or private.note_shared(match_id, created_by));

-- match_user_events_offside: an offside (Засада) as an event a member marks
alter table public.match_user_events drop constraint if exists match_user_events_k_check;
alter table public.match_user_events add constraint match_user_events_k_check check (k = any (array['goal','pen','og','miss','y','yr','r','sub','var','void','other','dispute','warn','off']));

-- match_user_events_members_edit_public: every approved member may change or delete a public event (a member's or a fix of the
-- statistics'); the site asks first that the change is for everyone. Nobody makes another member's event private.
drop policy if exists "match user events: approved members add" on public.match_user_events;
drop policy if exists "match user events: own or admin change" on public.match_user_events;
drop policy if exists "match user events: own or admin delete" on public.match_user_events;
drop policy if exists "match user events: own or public change" on public.match_user_events;
drop policy if exists "match user events: own or public delete" on public.match_user_events;
create policy "match user events: approved members add" on public.match_user_events for insert to authenticated
  with check (private.is_approved() and created_by = (select auth.uid()) and (base_sig is null or not private));
create policy "match user events: own or public change" on public.match_user_events for update to authenticated
  using (created_by = (select auth.uid()) or (private.is_approved() and not private))
  with check ((created_by = (select auth.uid()) and (base_sig is null or not private)) or (private.is_approved() and not private));
create policy "match user events: own or public delete" on public.match_user_events for delete to authenticated
  using (created_by = (select auth.uid()) or (private.is_approved() and not private));

-- recording_marks_auto: a half's start found by the site itself (the recording's match clock read), not marked by hand
alter table public.recording_marks add column if not exists auto boolean not null default false;

-- recording_auto: what the automatic halves found for each recording: 'ok' (both starts read and saved), 'check' (read
-- unclearly or only one start: to be checked), 'none' (no match clock: for a member); a recording with no clock isn't read again
create table if not exists public.recording_auto (
  rec text primary key check (length(rec) between 3 and 300),
  match_id text not null,
  status text not null check (status in ('ok', 'check', 'none')),
  k1 real, k2 real,
  note text check (note is null or length(note) <= 300),
  checked_by uuid references auth.users(id) on delete set null,
  updated_at timestamptz not null default now()
);
create index if not exists recording_auto_status on public.recording_auto (status);
alter table public.recording_auto enable row level security;
drop policy if exists "recording auto: approved read" on public.recording_auto;
drop policy if exists "recording auto: admins write" on public.recording_auto;
create policy "recording auto: approved read" on public.recording_auto for select to authenticated using (private.is_approved());
create policy "recording auto: admins write" on public.recording_auto for all to authenticated using (private.is_admin()) with check (private.is_admin());
grant select, insert, update, delete on public.recording_auto to authenticated;
