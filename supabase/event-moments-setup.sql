-- An event's exact stretch in a recording, set by a member who shortened its moment (in Кадри): its start and end.
-- The event (event_ref: 'u:<match_user_events.id>' or 's:<match id>:<signature of the statistics' event>') then leads
-- there everywhere: in Кадри, in the whole match's events and in „➕ Момент във Видео“. Approved members set and change
-- them; the last change is kept with who made it.
create table if not exists public.event_moments (
  event_ref  text primary key check (length(event_ref) <= 300),
  match_id   text not null references public.football_matches(id) on delete cascade,
  rec        text not null check (length(rec) <= 200),
  a          real not null check (a >= 0),
  b          real not null,
  set_by     uuid default auth.uid() references auth.users(id) on delete set null,
  updated_at timestamptz not null default now(),
  check (b - a >= 2 and b - a <= 1800)
);
create index if not exists event_moments_match on public.event_moments(match_id);
alter table public.event_moments enable row level security;
drop policy if exists "event moments: approved members read" on public.event_moments;
drop policy if exists "event moments: approved members add" on public.event_moments;
drop policy if exists "event moments: approved members change" on public.event_moments;
drop policy if exists "event moments: admins delete" on public.event_moments;
create policy "event moments: approved members read" on public.event_moments for select to authenticated using (private.is_approved());
create policy "event moments: approved members add" on public.event_moments for insert to authenticated
  with check (private.is_approved() and set_by = (select auth.uid()));
create policy "event moments: approved members change" on public.event_moments for update to authenticated
  using (private.is_approved()) with check (private.is_approved() and set_by = (select auth.uid()));
create policy "event moments: admins delete" on public.event_moments for delete to authenticated using (private.is_admin());
revoke all on public.event_moments from anon;
