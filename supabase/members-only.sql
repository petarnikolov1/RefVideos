-- eRefBG — the site is for referees with an approved profile (migration members_only). Safe to run again.
-- What was open to everyone (the news, the matches, the appointments, the tables, the events, the sheets) is read by
-- approved members only; without a profile the database answers nothing. The sync functions use the service role, which
-- row-level security doesn't touch. Run it after the other *-setup.sql files: they made these policies „public read“.
do $$
declare t text; p record;
begin
  foreach t in array array['event_reason_names','football_competitions','football_discipline','football_matches','football_officials',
    'football_rounds','football_shows','football_standings','match_events','match_kits','match_sheets','news_articles','recording_board','match_user_events'] loop
    for p in select policyname from pg_policies where schemaname = 'public' and tablename = t and cmd = 'SELECT' loop
      execute format('drop policy %I on public.%I', p.policyname, t);
    end loop;
    execute format('create policy %I on public.%I for select to authenticated using (%s)', t || ': approved members read', t,
      case t
        when 'news_articles' then '(select private.is_approved()) and kind = ''ref'''
        when 'match_user_events' then '(select private.is_approved()) and (not private or created_by = (select auth.uid()) or private.note_shared(match_id, created_by))'
        else '(select private.is_approved())' end);
  end loop;
end $$;

-- a match's articles (kind 'match'), asked for by the page
create or replace function public.news_for_matches(p_ids text[]) returns setof public.news_articles
language sql stable security definer set search_path to '' as $$
  select * from public.news_articles where (select private.is_approved()) and kind = 'match' and match_id = any(p_ids) order by published_at limit 3000;
$$;
revoke all on function public.news_for_matches(text[]) from public, anon;
grant execute on function public.news_for_matches(text[]) to authenticated;
