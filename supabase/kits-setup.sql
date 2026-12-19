-- The shirts each team wears in a First and Second League match, from KitManager (kitmanager.app), read by kits-sync
-- every hour. The site tints the two halves of a round's event line (Results) in them. Applied as the migration match_kits.
create table if not exists public.match_kits (
  match_id   text primary key references public.football_matches(id) on delete cascade,
  league     text not null,
  km_id      text,                -- KitManager's match
  home_shirt text,                -- KitManager's colour name ("Зелено", "Бяло", "Тъмно синьо")
  away_shirt text,
  home_kit   text,                -- the whole kit, as KitManager names it ("Зелено – Бяло – Зелено")
  away_kit   text,
  updated_at timestamptz not null default now()
);
alter table public.match_kits enable row level security;
drop policy if exists "match kits: public read" on public.match_kits;
create policy "match kits: public read" on public.match_kits for select using (true);
revoke insert, update, delete, truncate on public.match_kits from anon, authenticated;

select cron.unschedule(jobid) from cron.job where jobname = 'kits-sync';
select cron.schedule('kits-sync', '41 * * * *', $job$
  select net.http_post(
    url := 'https://zinuspouctowujhocevy.supabase.co/functions/v1/kits-sync',
    headers := jsonb_build_object('Content-Type', 'application/json', 'x-sync-key', (select decrypted_secret from vault.decrypted_secrets where name = 'football_sync_key')),
    body := '{}'::jsonb,
    timeout_milliseconds := 60000)
$job$);
