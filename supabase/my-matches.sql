-- The matches a member adds to their statistics themselves (Профил → Статистика: „Добави мач“, „Качи файл“), beside those read from
-- ebfu.net: years ebfu.net doesn't have, matches abroad. Each member reads and changes only their own. Safe to run again.
create table if not exists public.my_matches (
  id         bigint generated always as identity primary key,
  user_id    uuid not null default auth.uid() references auth.users(id) on delete cascade,
  day        date,                                    -- null: not known
  time       text not null default '' check (time ~ '^(\d\d:\d\d)?$'),
  home       text not null check (length(home) between 1 and 120),
  away       text not null check (length(away) between 1 and 120),
  score      text not null default '' check (score ~ '^(\d{1,2}-\d{1,2})?$'),
  comp       text not null default '' check (length(comp) <= 160),
  venue      text not null default '' check (length(venue) <= 160),
  role       text not null default '' check (length(role) <= 60),
  crew       jsonb not null default '[]' check (jsonb_typeof(crew) = 'array' and length(crew::text) <= 4000),   -- the others: [{ r: role, n: name }]
  batch      uuid,                                    -- the file they came with (added, and taken back, together)
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists my_matches_user on public.my_matches (user_id, day);
alter table public.my_matches enable row level security;
drop policy if exists "my matches: own read" on public.my_matches;
drop policy if exists "my matches: own add" on public.my_matches;
drop policy if exists "my matches: own change" on public.my_matches;
drop policy if exists "my matches: own remove" on public.my_matches;
create policy "my matches: own read" on public.my_matches for select to authenticated using (user_id = (select auth.uid()));
create policy "my matches: own add" on public.my_matches for insert to authenticated
  with check (user_id = (select auth.uid()) and (select private.is_approved()));
create policy "my matches: own change" on public.my_matches for update to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()) and (select private.is_approved()));
create policy "my matches: own remove" on public.my_matches for delete to authenticated using (user_id = (select auth.uid()));
revoke all on public.my_matches from anon, authenticated;
grant select, insert, update, delete on public.my_matches to authenticated;
