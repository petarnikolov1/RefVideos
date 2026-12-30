-- Moments kept by a member for themselves (Моменти → „Запази“), and moments shared with everyone (migration moment_saves).
-- A row per member and moment, theirs alone: no one else reads it, admins included. event_ref: the match's event (s:… / u:…),
-- or c:<recording>:<start> for a stretch chosen by hand in the whole match.
create table if not exists public.moment_saves (
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  event_ref text not null check (char_length(event_ref) between 3 and 300),
  match_id text not null check (char_length(match_id) between 1 and 120),
  rec text not null check (char_length(rec) between 3 and 200),
  a real not null check (a >= 0),
  b real not null,
  title text not null check (char_length(title) between 1 and 200),
  minutes text check (minutes is null or char_length(minutes) <= 20),
  created_at timestamptz not null default now(),
  primary key (user_id, event_ref),
  check (b - a >= 1 and b - a <= 1800)
);
alter table public.moment_saves enable row level security;
create policy "moment saves: own read" on public.moment_saves for select to authenticated using (user_id = (select auth.uid()));
create policy "moment saves: own add" on public.moment_saves for insert to authenticated with check (private.is_approved() and user_id = (select auth.uid()));
create policy "moment saves: own remove" on public.moment_saves for delete to authenticated using (user_id = (select auth.uid()));
revoke all on public.moment_saves from anon, authenticated;
grant select, insert, delete on public.moment_saves to authenticated;

-- A moment of the matches' statistics shows among the clips only when a member shared it. (Those added before, in bulk,
-- stay under Моменти, unless someone shares them now: videos_share_moment.)
alter table public.videos add column if not exists shared boolean not null default false;

-- „Сподели“ on a moment that is in Videos already, but only under Моменти: it comes among the clips
create or replace function public.videos_share_moment(p_id bigint) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not private.is_approved() then raise exception 'not allowed' using errcode = '42501'; end if;
  update public.videos set shared = true where id = p_id and ebfu_rec is not null and not shared;
end; $$;
revoke all on function public.videos_share_moment(bigint) from public, anon;
grant execute on function public.videos_share_moment(bigint) to authenticated;
