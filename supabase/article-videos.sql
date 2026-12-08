-- article_videos: a video of the archive (an upload or a match's moment from ebfu.net) added to an article by a member: a
-- video can go with several articles, apart from the article it was uploaded for (videos.article_key)
create table if not exists public.article_videos (
  article_key text not null check (length(article_key) between 1 and 300),
  video_id bigint not null references public.videos(id) on delete cascade,
  added_by uuid not null default auth.uid() references auth.users(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (article_key, video_id)
);
create index if not exists article_videos_video on public.article_videos (video_id);
alter table public.article_videos enable row level security;
drop policy if exists "article videos: approved read" on public.article_videos;
drop policy if exists "article videos: approved add" on public.article_videos;
drop policy if exists "article videos: own or admin remove" on public.article_videos;
create policy "article videos: approved read" on public.article_videos for select to authenticated using (private.is_approved());
create policy "article videos: approved add" on public.article_videos for insert to authenticated
  with check (private.is_approved() and added_by = (select auth.uid()));
create policy "article videos: own or admin remove" on public.article_videos for delete to authenticated
  using (added_by = (select auth.uid()) or private.is_admin());
grant select, insert, delete on public.article_videos to authenticated;
