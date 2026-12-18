-- BG Referee Watch — a cup match's extra time (2×15) and penalty shootout in its recordings (migration cup_extra_time).
-- Safe to run again. Where extra time's two halves start and end (k3, e3, k4, e4) and where the shootout starts (kp), in
-- seconds into the recording, marked like the halves; the members' events of extra time are h 3 and 4, of the shootout h 6.
alter table public.recording_marks
  add column if not exists k3 real check (k3 is null or k3 >= 0), add column if not exists e3 real check (e3 is null or e3 >= 0),
  add column if not exists k4 real check (k4 is null or k4 >= 0), add column if not exists e4 real check (e4 is null or e4 >= 0),
  add column if not exists kp real check (kp is null or kp >= 0);

alter table public.recording_mark_log drop constraint if exists recording_mark_log_half_check;
alter table public.recording_mark_log add constraint recording_mark_log_half_check check (half in ('k1', 'e1', 'k2', 'e2', 'k3', 'e3', 'k4', 'e4', 'kp'));

create or replace function private.log_recording_marks() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  k text; o real; n real; hv int[]; mv int; who uuid := coalesce(auth.uid(), new.set_by);
  admin boolean := exists (select 1 from public.profiles where id = auth.uid() and role = 'admin');
  big boolean; tell boolean := false;
begin
  foreach k in array array['k1', 'e1', 'k2', 'e2', 'k3', 'e3', 'k4', 'e4', 'kp'] loop
    o := case when tg_op = 'UPDATE' then (to_jsonb(old) ->> k)::real end;
    n := (to_jsonb(new) ->> k)::real;
    continue when o is not distinct from n;
    -- (a first half's mark also places the second half while it isn't marked, and the other way round; extra time's
    -- and the shootout's marks move only their own events)
    hv := case when k in ('k1', 'e1') then array[1, 0] || case when new.k2 is null then array[2] || case when new.k3 is null and new.k4 is null then array[3, 4, 6] else '{}'::int[] end else '{}'::int[] end
               when k in ('k2', 'e2') then array[2] || case when new.k1 is null then array[1, 0] else '{}'::int[] end || case when new.k3 is null and new.k4 is null then array[3, 4, 6] else '{}'::int[] end
               when k in ('k3', 'e3') then array[3] || case when new.k4 is null then array[4] else '{}'::int[] end
               when k in ('k4', 'e4') then array[4] || case when new.k3 is null then array[3] else '{}'::int[] end
               else array[6] end;
    mv := private.mark_moved(new.match_id, new.rec, hv);
    big := not admin and o is not null and (n is null or abs(n - o) >= 10) and mv >= 10;
    insert into public.recording_mark_log (rec, match_id, half, old, new, set_by, moved, alert)
      values (new.rec, new.match_id, k, o, n, who, mv, big);
    tell := tell or big;
  end loop;
  if tell then
    perform net.http_post(
      url := 'https://zinuspouctowujhocevy.supabase.co/functions/v1/notify-admin',
      headers := jsonb_build_object('Content-Type', 'application/json',
        'x-sync-key', (select decrypted_secret from vault.decrypted_secrets where name = 'football_sync_key')),
      body := jsonb_build_object('kind', 'marks', 'rec', new.rec),
      timeout_milliseconds := 90000);
  end if;
  return new;
exception when others then
  return new;   -- (never stop a mark for its history)
end $$;
