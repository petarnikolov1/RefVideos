-- Articles an admin removed from the site (migration `news_removed`).
-- news_remove(aids) takes them out of news_articles and keeps each one, as it was, in news_removed: the searches
-- (news_upsert: news-sync's every run) never bring an article in that list back, and news_restore(aids) puts it back.
-- Only the admins call them; only the admins read the list. An article's aid is its normalised headline and outlet, so
-- the same article found again by another search is the same aid, and stays out.

create table if not exists public.news_removed (
  aid        text primary key,
  title      text,
  src        text,
  link       text,
  row        jsonb not null,                       -- the article as it was, for „Върни“
  removed_by uuid default auth.uid(),
  removed_at timestamptz not null default now()
);
alter table public.news_removed enable row level security;
drop policy if exists "news removed: admins read" on public.news_removed;
create policy "news removed: admins read" on public.news_removed for select using (private.is_admin());

create or replace function public.news_remove(p_aids text[]) returns int
language plpgsql security definer set search_path = '' as $$
declare n int;
begin
  if not private.is_admin() then raise exception 'Only admins remove articles' using errcode = '42501'; end if;
  insert into public.news_removed (aid, title, src, link, row)
    select a.aid, a.title, a.src, a.link, to_jsonb(a) from public.news_articles a where a.aid = any(p_aids)
    on conflict (aid) do nothing;
  delete from public.news_articles where aid = any(p_aids);
  get diagnostics n = row_count;
  return n;
end $$;

create or replace function public.news_restore(p_aids text[]) returns int
language plpgsql security definer set search_path = '' as $$
declare n int;
begin
  if not private.is_admin() then raise exception 'Only admins bring articles back' using errcode = '42501'; end if;
  insert into public.news_articles
    select (jsonb_populate_record(null::public.news_articles, r.row)).* from public.news_removed r where r.aid = any(p_aids)
    on conflict (aid) do nothing;
  get diagnostics n = row_count;
  delete from public.news_removed where aid = any(p_aids);
  return n;
end $$;

revoke execute on function public.news_remove(text[]) from public, anon;
revoke execute on function public.news_restore(text[]) from public, anon;
grant execute on function public.news_remove(text[]) to authenticated;
grant execute on function public.news_restore(text[]) to authenticated;

-- the searches: an article an admin removed is not saved again
-- a headline about an earlier season (2023/2024, 2024/25, 2024-2025: a season that ended before this one, which starts in July)
create or replace function public.news_past_season(t text) returns boolean language sql stable set search_path = '' as $$
  select exists (select 1 from regexp_matches(coalesce(t, ''), '(?:^|\D)(20\d\d)\s*[/–-]\s*(?:20)?(\d\d)(?!\d)', 'g') m
    where (m[2])::int + 2000 = (m[1])::int + 1
      and (m[1])::int < extract(year from now() - interval '6 months')::int)
$$;

-- an old article under a new address comes back from Google News with today's date (bta.bg/…/1253464?download=1): when the
-- same headline (six words or more) was already saved from any outlet more than a week earlier, it takes that date
-- (migration `news_same_headline_date`)
create index if not exists news_articles_title_idx on public.news_articles (md5(lower(title)));
create or replace function public.news_first_date(t text, d timestamptz) returns timestamptz language sql stable set search_path = '' as $$
  -- (materialized: otherwise min() walks the whole date index for every article)
  with same as materialized (select a.published_at p from public.news_articles a where md5(lower(a.title)) = md5(lower(t)))
  select case when array_length(regexp_split_to_array(btrim(t), '\s+'), 1) >= 6
    then coalesce((select min(p) from same where p < d - interval '7 days'), d) else d end
$$;
revoke execute on function public.news_first_date(text, timestamptz) from public, anon, authenticated;
grant execute on function public.news_first_date(text, timestamptz) to service_role;

create or replace function public.news_upsert(p_rows jsonb) returns int
language plpgsql security definer set search_path = '' as $$
declare n int;
begin
  with src as (
    select distinct on (r->>'aid')
      r->>'aid' aid, r->>'title' title, r->>'link' link, coalesce(r->>'descr', '') descr, r->>'src' src,
      public.news_first_date(r->>'title', (r->>'published_at')::timestamptz) published_at, r->>'scope' scope,
      array(select jsonb_array_elements_text(coalesce(r->'divs', '[]'))) divs,
      array(select jsonb_array_elements_text(coalesce(r->'comps', '[]'))) comps,
      array(select jsonb_array_elements_text(coalesce(r->'cats', '[]'))) cats,
      array(select jsonb_array_elements_text(coalesce(r->'clubs', '[]'))) clubs,
      coalesce((r->>'score')::int, 1) score, coalesce((r->>'hinted')::boolean, false) hinted, coalesce((r->>'vh')::boolean, false) vh,
      nullif(r->>'lang', '') lang,
      case when r->>'kind' = 'match' then 'match' else 'ref' end kind, nullif(r->>'match_id', '') match_id
    from jsonb_array_elements(p_rows) r
    where coalesce(r->>'aid', '') <> '' and coalesce(r->>'title', '') <> '' and r->>'scope' in ('bg', 'world')
      and not exists (select 1 from public.news_removed x where x.aid = r->>'aid')
      and not public.news_past_season(r->>'title')
    order by r->>'aid', (coalesce(r->>'kind', 'ref') = 'match'), (r->>'published_at')::timestamptz
  ), ins as (
    insert into public.news_articles as a (aid, title, link, descr, src, published_at, scope, divs, comps, cats, score, hinted, clubs, vh, lang, kind, match_id)
    select aid, title, link, descr, src, published_at, scope, divs, comps, cats, score, hinted, clubs, vh, lang, kind, match_id from src
    on conflict (aid) do update set
      descr = case when a.descr = '' then excluded.descr else a.descr end,
      published_at = least(a.published_at, excluded.published_at),
      divs = case when a.scope = 'bg' and not excluded.hinted and excluded.divs <> '{unk}'
               then (case when a.hinted then excluded.divs
                     else coalesce(nullif(array(select distinct x from unnest(a.divs || excluded.divs) x where x <> 'unk'), '{}'), '{unk}') end)
               else a.divs end,
      hinted = a.hinted and (excluded.hinted or excluded.divs = '{unk}'),
      comps = array(select distinct x from unnest(a.comps || excluded.comps) x),
      cats = coalesce(nullif(array(select distinct x from unnest(a.cats || excluded.cats) x where x <> 'other'
               and (x <> 'match' or (a.kind = 'match' and excluded.kind = 'match'))), '{}'), '{other}'),
      clubs = array(select distinct x from unnest(a.clubs || excluded.clubs) x),
      score = greatest(a.score, excluded.score),
      vh = a.vh or excluded.vh,
      lang = coalesce(a.lang, excluded.lang),
      kind = case when a.kind = 'ref' or excluded.kind = 'ref' then 'ref' else 'match' end,
      match_id = coalesce(a.match_id, excluded.match_id),
      updated_at = now()
    returning (xmax = 0) as inserted
  )
  select count(*) filter (where inserted) into n from ins;
  return n;
end; $$;

-- Old articles (migration `news_old_articles`): Google News sometimes shows an article from earlier years with a new
-- date. news-age (every 10 minutes) opens each article through the site's /extract, reads the date the page itself
-- gives (page_at) and takes out the ones published more than 30 days before the date we have (7 to 30 days: the article
-- takes the page's date), with a reason the admins see in „Премахнати статии“ (and can bring back: a checked article is not checked again).
alter table public.news_articles add column if not exists page_at timestamptz;
alter table public.news_articles add column if not exists age_checked_at timestamptz;
-- a page that didn't open or gave no date is tried again (news-age): how many times it was tried, and when next
-- (migration `news_age_retry`)
alter table public.news_articles add column if not exists age_tries smallint not null default 0;
alter table public.news_articles add column if not exists age_next_at timestamptz;
create index if not exists news_articles_age_retry on public.news_articles (age_next_at) where age_next_at is not null;
create index if not exists news_articles_age_todo on public.news_articles (published_at desc) where age_checked_at is null;
alter table public.news_removed add column if not exists reason text;

create or replace function public.news_remove_auto(p_aids text[], p_reason text) returns int
language plpgsql security definer set search_path = '' as $$
declare n int;
begin
  insert into public.news_removed (aid, title, src, link, row, removed_by, reason)
    select a.aid, a.title, a.src, a.link, to_jsonb(a), null, p_reason from public.news_articles a where a.aid = any(p_aids)
    on conflict (aid) do nothing;
  delete from public.news_articles where aid = any(p_aids);
  get diagnostics n = row_count;
  return n;
end $$;
revoke execute on function public.news_remove_auto(text[], text) from public, anon, authenticated;
grant execute on function public.news_remove_auto(text[], text) to service_role;

-- news-age every 10 minutes, 30 articles a run (newest first; the whole season in about 3 days, then only the new ones)
select cron.schedule('news-age', '4-59/10 * * * *', $job$
  select net.http_post(
    url := 'https://zinuspouctowujhocevy.supabase.co/functions/v1/news-age',
    headers := jsonb_build_object('Content-Type', 'application/json', 'x-sync-key', (select decrypted_secret from vault.decrypted_secrets where name = 'football_sync_key')),
    body := '{"n": 30}'::jsonb,
    timeout_milliseconds := 150000);
$job$);
