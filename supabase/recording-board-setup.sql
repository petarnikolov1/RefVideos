-- recording_board: whether a match recording shows a scoreboard of its own in a top corner (the TV's, or one a club
-- added), found once in a member's browser by reading the match clock on two frames; the site's own scoreboard stays
-- off on those. Anyone can read it (a visitor's player too); approved members add what their browser found.
create table if not exists public.recording_board (
  rec text primary key check (length(rec) between 3 and 300),
  match_id text not null,
  has boolean not null,
  updated_at timestamptz not null default now()
);
alter table public.recording_board enable row level security;
drop policy if exists "recording board: read" on public.recording_board;
drop policy if exists "recording board: approved add" on public.recording_board;
drop policy if exists "recording board: approved change" on public.recording_board;
create policy "recording board: read" on public.recording_board for select to anon, authenticated using (true);
create policy "recording board: approved add" on public.recording_board for insert to authenticated with check (private.is_approved());
create policy "recording board: approved change" on public.recording_board for update to authenticated using (private.is_approved()) with check (private.is_approved());
grant select on public.recording_board to anon, authenticated;
grant insert, update on public.recording_board to authenticated;
