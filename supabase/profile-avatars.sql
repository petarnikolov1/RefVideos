-- profile_avatars: a member's profile photo, from ebfu.net for a member connected with it, or uploaded by a member with an
-- e-mail login (a member who signs in with ebfu.net changes it only in ebfu.net). Public bucket "avatars", <uid>/<file>.
alter table public.profiles add column if not exists avatar_url text;
alter table public.profiles add column if not exists avatar_src text;
alter table public.profiles drop constraint if exists profiles_avatar_src_check;
alter table public.profiles add constraint profiles_avatar_src_check check (avatar_src is null or avatar_src in ('ebfu', 'upload'));

create or replace function public.set_my_avatar(p_url text, p_src text) returns void
language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null then raise exception 'Влезте в сайта.'; end if;
  if p_url is not null and p_url !~ ('^https://zinuspouctowujhocevy\.supabase\.co/storage/v1/object/public/avatars/' || auth.uid()::text || '/[A-Za-z0-9._-]+(\?v=\d+)?$') then
    raise exception 'Неправилен адрес на снимката.'; end if;
  if p_src is null or p_src not in ('ebfu', 'upload') then raise exception 'Неправилен източник на снимката.'; end if;
  if p_src = 'upload' and exists (select 1 from auth.users where id = auth.uid() and email ilike '%@ebfu.invalid') then
    raise exception 'Снимката на профил с вход през ebfu.net се сменя само в ebfu.net.'; end if;
  update public.profiles set avatar_url = p_url, avatar_src = case when p_url is null then null else p_src end where id = auth.uid();
end $$;
revoke all on function public.set_my_avatar(text, text) from public, anon;
grant execute on function public.set_my_avatar(text, text) to authenticated;

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('avatars', 'avatars', true, 524288, array['image/jpeg', 'image/png', 'image/webp'])
on conflict (id) do update set public = true, file_size_limit = 524288, allowed_mime_types = array['image/jpeg', 'image/png', 'image/webp'];
drop policy if exists "avatars: own folder add" on storage.objects;
drop policy if exists "avatars: own folder change" on storage.objects;
drop policy if exists "avatars: own folder delete" on storage.objects;
create policy "avatars: own folder add" on storage.objects for insert to authenticated
  with check (bucket_id = 'avatars' and (storage.foldername(name))[1] = (select auth.uid())::text);
create policy "avatars: own folder change" on storage.objects for update to authenticated
  using (bucket_id = 'avatars' and (storage.foldername(name))[1] = (select auth.uid())::text)
  with check (bucket_id = 'avatars' and (storage.foldername(name))[1] = (select auth.uid())::text);
create policy "avatars: own folder delete" on storage.objects for delete to authenticated
  using (bucket_id = 'avatars' and (storage.foldername(name))[1] = (select auth.uid())::text);
