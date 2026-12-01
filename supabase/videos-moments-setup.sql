-- Moments of the matches' recordings in Videos (migration `videos_match_moments`).
-- A moment is a row of `videos` with no file of its own: the recording it is in (ebfu_rec, as the page names a club's
-- recording of a match: "<league>|<match id>|<home|away|index>") and the stretch to play (clip_start–clip_end, seconds
-- into the recording). Each member plays it from the recording their own ebfu.net session finds; no address of a
-- recording is kept here. Only the admins add or change moments. event_ref names the match event it was made from
-- ("u:<id>" a member's event, "s:<match id>:<signature>" the statistics'), once per event.
-- (The first guard below kept moments to the admins; the last one, further down, lets every approved member add them.)

alter table public.videos
  add column if not exists ebfu_rec text,
  add column if not exists clip_start real,
  add column if not exists clip_end real,
  add column if not exists event_ref text;

alter table public.videos drop constraint if exists video_source;
alter table public.videos add constraint video_source
  check (storage_path is not null or video_url is not null or ebfu_rec is not null);

alter table public.videos drop constraint if exists videos_moment_check;
alter table public.videos add constraint videos_moment_check check (
  ebfu_rec is null or (
    ebfu_rec ~ '^[a-z0-9]+\|[^|]{1,120}\|[^|]{1,20}$'
    and clip_start is not null and clip_end is not null
    and clip_start >= 0 and clip_end > clip_start and clip_end - clip_start <= 1800));

alter table public.videos drop constraint if exists videos_event_ref_check;
alter table public.videos add constraint videos_event_ref_check check (event_ref is null or char_length(event_ref) <= 300);

create unique index if not exists videos_event_ref_key on public.videos (event_ref) where event_ref is not null;

-- the guard as before, and: a moment is the admins' (a member can neither add one nor turn a clip into one)
create or replace function public.videos_guard()
returns trigger
language plpgsql
security definer
set search_path to 'public'
as $function$
begin
  if tg_op = 'UPDATE' then
    new.uploaded_by := old.uploaded_by; new.uploader_name := old.uploader_name; new.created_at := old.created_at;
  end if;
  if not private.is_admin() then
    if tg_op = 'INSERT' then
      if new.ebfu_rec is not null or new.event_ref is not null then
        raise exception 'Only admins add moments of the matches' using errcode = '42501';
      end if;
      new.review_status := 'unchecked'; new.committee_note := null; new.reviewed_at := null; new.reviewed_by_name := null;
    else
      new.ebfu_rec := old.ebfu_rec; new.clip_start := old.clip_start; new.clip_end := old.clip_end; new.event_ref := old.event_ref;
      new.review_status := old.review_status; new.committee_note := old.committee_note;
      new.reviewed_at := old.reviewed_at; new.reviewed_by_name := old.reviewed_by_name;
    end if;
  elsif tg_op = 'INSERT' or new.review_status is distinct from old.review_status or new.committee_note is distinct from old.committee_note then
    if new.review_status = 'approved' or new.committee_note is not null then
      new.reviewed_at := now(); new.reviewed_by_name := (select display_name from public.profiles where id = auth.uid());
    else
      new.reviewed_at := null; new.reviewed_by_name := null;
    end if;
  end if;
  return new;
end; $function$;

-- A picture for each moment (migration `videos_moment_thumbs`): a frame of the stretch, made in an admin's browser from
-- the recording and kept in the videos bucket ("<uid>/thumbs/mom-<id>-<start>-<n>.jpg"), so every member sees it.
alter table public.videos add column if not exists thumb_path text;
alter table public.videos drop constraint if exists videos_thumb_path_check;
alter table public.videos add constraint videos_thumb_path_check
  check (thumb_path is null or thumb_path ~ '^[0-9a-f-]{36}/thumbs/[A-Za-z0-9._-]{1,120}\.(jpg|webp)$');
update storage.buckets
  set allowed_mime_types = array['video/mp4', 'video/webm', 'video/quicktime', 'image/jpeg', 'image/webp']
  where id = 'videos';

-- Every approved member adds moments, and changes or deletes only their own (migration `videos_moments_for_members`):
-- the guard no longer keeps moments to the admins; a moment stays the moment of its recording and event; one situation
-- once — an event once (event_ref, unique), and no moment of the same recording that is mostly (60% of the shorter) the
-- same stretch as another. And the events a member doesn't want suggested (moment_dismissals, their own rows).
create or replace function public.videos_guard()
returns trigger
language plpgsql
security definer
set search_path to 'public'
as $function$
declare dup text;
begin
  if tg_op = 'UPDATE' then
    new.uploaded_by := old.uploaded_by; new.uploader_name := old.uploader_name; new.created_at := old.created_at;
    new.ebfu_rec := old.ebfu_rec; new.event_ref := old.event_ref;
  end if;
  if new.ebfu_rec is not null and (tg_op = 'INSERT' or new.clip_start is distinct from old.clip_start or new.clip_end is distinct from old.clip_end) then
    select o.title into dup from public.videos o
      where o.ebfu_rec = new.ebfu_rec and o.id is distinct from new.id
        and least(o.clip_end, new.clip_end) - greatest(o.clip_start, new.clip_start) >= 0.6 * least(o.clip_end - o.clip_start, new.clip_end - new.clip_start)
      limit 1;
    if found then raise exception 'Този момент вече е във Видео: „%“', dup using errcode = '23505'; end if;
  end if;
  if not private.is_admin() then
    if tg_op = 'INSERT' then
      new.review_status := 'unchecked'; new.committee_note := null; new.reviewed_at := null; new.reviewed_by_name := null;
    else
      new.review_status := old.review_status; new.committee_note := old.committee_note;
      new.reviewed_at := old.reviewed_at; new.reviewed_by_name := old.reviewed_by_name;
    end if;
  elsif tg_op = 'INSERT' or new.review_status is distinct from old.review_status or new.committee_note is distinct from old.committee_note then
    if new.review_status = 'approved' or new.committee_note is not null then
      new.reviewed_at := now(); new.reviewed_by_name := (select display_name from public.profiles where id = auth.uid());
    else
      new.reviewed_at := null; new.reviewed_by_name := null;
    end if;
  end if;
  return new;
end; $function$;

create table if not exists public.moment_dismissals (
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  event_ref text not null check (char_length(event_ref) <= 300),
  created_at timestamptz not null default now(),
  primary key (user_id, event_ref)
);
alter table public.moment_dismissals enable row level security;
drop policy if exists "moment dismissals: own read" on public.moment_dismissals;
create policy "moment dismissals: own read" on public.moment_dismissals for select using (user_id = (select auth.uid()));
drop policy if exists "moment dismissals: own add" on public.moment_dismissals;
create policy "moment dismissals: own add" on public.moment_dismissals for insert with check (user_id = (select auth.uid()) and private.is_approved());
drop policy if exists "moment dismissals: own delete" on public.moment_dismissals;
create policy "moment dismissals: own delete" on public.moment_dismissals for delete using (user_id = (select auth.uid()));
