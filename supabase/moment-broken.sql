-- A moment whose recording is corrupted (the picture is broken for its whole stretch), as an approved member marked it.
-- Кадри then show it as two lines ("the video is corrupted" and what happened); it is not offered in Видео → Моменти
-- and is not added to Видео. The member who marked it, or an admin, takes the mark off.
create table if not exists public.moment_broken (
  event_ref  text primary key check (length(event_ref) <= 300),
  match_id   text not null references public.football_matches(id) on delete cascade,
  rec        text check (length(rec) <= 200),
  set_by     uuid not null default auth.uid() references auth.users(id) on delete cascade,
  created_at timestamptz not null default now()
);
create index if not exists moment_broken_match on public.moment_broken(match_id);
alter table public.moment_broken enable row level security;
drop policy if exists "moment broken: approved members read" on public.moment_broken;
drop policy if exists "moment broken: approved members mark" on public.moment_broken;
drop policy if exists "moment broken: own or admin unmark" on public.moment_broken;
create policy "moment broken: approved members read" on public.moment_broken for select to authenticated using (private.is_approved());
create policy "moment broken: approved members mark" on public.moment_broken for insert to authenticated
  with check (private.is_approved() and set_by = (select auth.uid()));
create policy "moment broken: own or admin unmark" on public.moment_broken for delete to authenticated
  using (set_by = (select auth.uid()) or private.is_admin());
revoke all on public.moment_broken from anon;
grant select, insert, delete on public.moment_broken to authenticated;
