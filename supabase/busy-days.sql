-- The days a member can't referee („Отбележи заетост“ in Профил). Each member reads and changes only their own.
-- They stay on the site: nothing is sent to ebfu.net. Safe to run again.
create table if not exists public.busy_days (
  user_id    uuid not null default auth.uid() references auth.users(id) on delete cascade,
  day        date not null,
  created_at timestamptz not null default now(),
  primary key (user_id, day)
);
alter table public.busy_days enable row level security;
drop policy if exists "busy days: own read" on public.busy_days;
drop policy if exists "busy days: own add" on public.busy_days;
drop policy if exists "busy days: own remove" on public.busy_days;
create policy "busy days: own read" on public.busy_days for select to authenticated using (user_id = (select auth.uid()));
create policy "busy days: own add" on public.busy_days for insert to authenticated
  with check (user_id = (select auth.uid()) and (select private.is_approved()));
create policy "busy days: own remove" on public.busy_days for delete to authenticated using (user_id = (select auth.uid()));
revoke all on public.busy_days from anon, authenticated;
grant select, insert, delete on public.busy_days to authenticated;
