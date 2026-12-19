-- BG Referee Watch — results of the Third League and the youth groups from ebfu.net's video archive
-- Run after football-setup.sql. Safe to run again.
--
-- bulgarian-football.com, where these leagues' results came from, has answered our server 403 since 30 Nov 2026.
-- ebfu.net's video archive (seen only by a member signed in with their own ebfu.net account) shows each match's score.
-- When an approved member's browser reads a round of the archive (to play a recording), it passes the scores of that
-- round's matches still without a result here: only those are filled in, only in these leagues, never one that has a
-- result already (a result from another source is never replaced).
create or replace function public.ebfu_scores(p_rows jsonb)
returns int
language plpgsql security definer set search_path = public as $$
declare n int := 0; r jsonb;
begin
  if not private.is_approved() then raise exception 'approved members only'; end if;
  if jsonb_typeof(p_rows) <> 'array' or jsonb_array_length(p_rows) > 40 then raise exception 'a list of at most 40'; end if;
  for r in select * from jsonb_array_elements(p_rows) loop
    if (r->>'h') !~ '^\d{1,2}$' or (r->>'a') !~ '^\d{1,2}$' then continue; end if;
    update public.football_matches m
       set home_score = (r->>'h')::int, away_score = (r->>'a')::int, status = 'finished', updated_at = now()
     where m.id = r->>'id' and m.home_score is null
       and m.league in ('sw3', 'nw3', 'ne3', 'se3', 'u18', 'u17', 'u16', 'u15')
       and m.kickoff < now() - interval '90 minutes';
    if found then n := n + 1; end if;
  end loop;
  return n;
end $$;
revoke all on function public.ebfu_scores(jsonb) from public, anon;
grant execute on function public.ebfu_scores(jsonb) to authenticated;
