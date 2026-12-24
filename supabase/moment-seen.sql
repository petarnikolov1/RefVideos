-- The moments each member has watched (Видео → Моменти): a row per member and event, theirs alone.
create table if not exists public.moment_seen (
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  event_ref text not null check (char_length(event_ref) between 3 and 300),
  match_id text not null check (char_length(match_id) between 1 and 120),
  seen_at timestamptz not null default now(),
  primary key (user_id, event_ref)
);
alter table public.moment_seen enable row level security;
create policy "moment seen: own read" on public.moment_seen for select to authenticated using (user_id = (select auth.uid()));
create policy "moment seen: own add" on public.moment_seen for insert to authenticated with check (private.is_approved() and user_id = (select auth.uid()));
create policy "moment seen: own remove" on public.moment_seen for delete to authenticated using (user_id = (select auth.uid()));
revoke all on public.moment_seen from anon;
grant select, insert, delete on public.moment_seen to authenticated;
