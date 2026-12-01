-- BG Referee Watch — the history of where the halves start and end in a recording (migration marks_history). Safe to run again.
-- Every change of a half's mark (recording_marks: k1, e1, k2, e2, in seconds into the recording) is written down by a
-- trigger: which recording, which half, the old and the new moment, who, when, and how many events follow that mark (the
-- statistics', the members' typed minutes, and the members' moments whose minute follows the marks). The members read it;
-- an admin puts any earlier moment back from the match page or the player (and the member who made a change can take it
-- back for 15 minutes). Nobody writes the history by hand.
-- A member (not an admin) who moves a mark that was there (not the first marking), by 10 seconds or more, or deletes it,
-- when 10 events or more follow it, sends the admins an email (notify-admin, kind "marks"; a burst of changes is one email).

-- the members' moments whose minute follows the marks (marked in the player, the minute as the marks give it): their minute
-- is worked out again when a mark moves. A minute typed by hand stays as typed.
alter table public.match_user_events add column if not exists min_auto boolean not null default false;
update public.match_user_events set min_auto = true where rec is not null and t is not null and base_sig is null and not min_auto;

create table if not exists public.recording_mark_log (
  id bigserial primary key,
  rec text not null,
  match_id text not null,
  half text not null check (half in ('k1', 'e1', 'k2', 'e2')),
  old real,                  -- (null: the first marking)
  new real,                  -- (null: deleted)
  set_by uuid,
  at timestamptz not null default now(),
  moved integer not null default 0,     -- the events that follow this mark
  alert boolean not null default false, -- told to the admins
  emailed_at timestamptz
);
create index if not exists recording_mark_log_match on public.recording_mark_log (match_id, at desc);
create index if not exists recording_mark_log_alert on public.recording_mark_log (rec) where alert and emailed_at is null;
alter table public.recording_mark_log enable row level security;
drop policy if exists "recording mark log: approved members read" on public.recording_mark_log;
create policy "recording mark log: approved members read" on public.recording_mark_log for select to authenticated using (private.is_approved());
revoke all on public.recording_mark_log from anon;
grant select on public.recording_mark_log to authenticated;

-- how many events follow the marks of these halves (1 the first half, 0 the break, 2 the second, 3 extra time)
create or replace function private.mark_moved(p_match text, p_rec text, p_halves int[]) returns integer
language sql stable security definer set search_path = public as $$
  select (
    (select count(*) from public.match_events me, jsonb_array_elements(coalesce(me.events, '[]'::jsonb)) e
      where me.match_id = p_match and coalesce(e->>'h', '') ~ '^\d+$' and (e->>'h')::int = any(p_halves))
    + (select count(*) from public.match_user_events u
      where u.match_id = p_match and u.base_sig is null and not coalesce(u.deleted, false)
        and ((u.h = any(p_halves) and (u.rec is null or u.t is null or (u.rec = p_rec and u.min_auto)))
          or (u.h is null and u.rec = p_rec and u.min_auto)))
  )::int;
$$;
revoke all on function private.mark_moved(text, text, int[]) from public, anon, authenticated;

create or replace function private.log_recording_marks() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  k text; o real; n real; hv int[]; mv int; who uuid := coalesce(auth.uid(), new.set_by);
  admin boolean := exists (select 1 from public.profiles where id = auth.uid() and role = 'admin');
  big boolean; tell boolean := false;
begin
  foreach k in array array['k1', 'e1', 'k2', 'e2'] loop
    o := case when tg_op = 'UPDATE' then (to_jsonb(old) ->> k)::real end;
    n := (to_jsonb(new) ->> k)::real;
    continue when o is not distinct from n;
    -- (a first half's mark also places the second half while it isn't marked, and the other way round)
    hv := case when k in ('k1', 'e1') then array[1, 0] || case when new.k2 is null then array[2, 3] else '{}'::int[] end
               else array[2, 3] || case when new.k1 is null then array[1, 0] else '{}'::int[] end end;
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
drop trigger if exists recording_marks_log on public.recording_marks;
create trigger recording_marks_log after insert or update on public.recording_marks for each row execute function private.log_recording_marks();
