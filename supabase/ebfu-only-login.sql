-- ebfu_only_login: once a member with an e-mail login connects ebfu.net, they sign in only with ebfu.net and their photo is
-- ebfu.net's. The ebfu-auth function changes their address to the placeholder; the one they had is kept here, so that an
-- administrator can give it back. (ebfu_accounts is read by the functions only.) Safe to run again.
alter table public.ebfu_accounts add column if not exists email_before text;

create or replace function public.set_my_avatar(p_url text, p_src text) returns void
language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null then raise exception 'Влезте в сайта.'; end if;
  if p_url is not null and p_url !~ ('^https://zinuspouctowujhocevy\.supabase\.co/storage/v1/object/public/avatars/' || auth.uid()::text || '/[A-Za-z0-9._-]+(\?v=\d+)?$') then
    raise exception 'Неправилен адрес на снимката.'; end if;
  if p_src is null or p_src not in ('ebfu', 'upload') then raise exception 'Неправилен източник на снимката.'; end if;
  if p_src = 'upload' and (exists (select 1 from auth.users where id = auth.uid() and email ilike '%@ebfu.invalid')
    or exists (select 1 from public.ebfu_accounts where user_id = auth.uid())
    or exists (select 1 from public.profiles where id = auth.uid() and avatar_src = 'ebfu')) then
    raise exception 'Снимката на профил, свързан с ebfu.net, се сменя само в ebfu.net.'; end if;
  update public.profiles set avatar_url = p_url, avatar_src = case when p_url is null then null else p_src end where id = auth.uid();
end $$;
revoke all on function public.set_my_avatar(text, text) from public, anon;
grant execute on function public.set_my_avatar(text, text) to authenticated;
