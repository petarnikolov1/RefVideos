-- BG Referee Watch — Gong.bg's shows about the Premier League and the Bundesliga, with their rounds on Results
-- Already applied to the RefVideos Supabase project. Run after world-setup.sql. Safe to run again.
--
-- Gong doesn't put these shows on YouTube, only on gong.bg (each with a vbox7 player that plays on other sites too).
-- The Edge Function "shows-sync" (supabase/functions/shows-sync) searches gong.bg for "Обзор на кръга във Висшата лига",
-- "Неделен обзор на Висшата лига", "Премиър лийг токшоу", "Бундеслига токшоу" and "Седмично в Бундеслигата"
-- (each at most every 3 hours, two a run) and saves every episode of this season here. The page puts an episode
-- with the last round that began before the day it aired (the round its title names only when the days say nothing).

create table if not exists public.football_shows (
  video_id  text primary key,                 -- gong:<gong.bg's article id>
  league    text not null,                    -- eng.1 | ger.1
  show      text not null,                    -- eng-review | eng-sunday | eng-talk | ger-talk | ger-weekly
  title     text not null,
  channel   text,
  seconds   int,
  length    text,
  aired     date not null,                    -- the date in the title, else the day YouTube says it was posted
  dated     boolean not null default false,   -- aired came from the title
  embed     boolean not null default true,    -- false: the owner allows playing only on YouTube
  found_at  timestamptz not null default now()
);
alter table public.football_shows add column if not exists url   text;   -- the episode's page on gong.bg
alter table public.football_shows add column if not exists vbox  text;   -- its vbox7 video id
alter table public.football_shows add column if not exists descr text;   -- gong.bg's description of the episode
alter table public.football_shows add column if not exists round int;    -- the round its title or description names
create index if not exists football_shows_league on public.football_shows (league, aired);
alter table public.football_shows enable row level security;
drop policy if exists "football_shows: public read" on public.football_shows;
create policy "football_shows: public read" on public.football_shows for select using (true);

-- when each show was last searched (only the function reads it)
create table if not exists public.football_show_checks (
  show       text primary key,
  checked_at timestamptz not null,
  found      int not null default 0
);
alter table public.football_show_checks enable row level security;

select cron.unschedule('football-shows') where exists (select 1 from cron.job where jobname = 'football-shows');
select cron.schedule('football-shows', '17,47 * * * *', $$
  select net.http_post(
    url := 'https://zinuspouctowujhocevy.supabase.co/functions/v1/shows-sync',
    headers := jsonb_build_object('Content-Type', 'application/json', 'x-sync-key', (select decrypted_secret from vault.decrypted_secrets where name = 'football_sync_key')),
    body := '{}'::jsonb,
    timeout_milliseconds := 90000);
$$);
