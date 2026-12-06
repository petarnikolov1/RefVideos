-- BG Referee Watch — signing in with ebfu.net (migration ebfu_signin). Safe to run again.
--
-- A member can sign in with their ebfu.net username and password instead of an email and a password. The Edge Function
-- "ebfu-auth" (supabase/functions/ebfu-auth) asks the site's worker to log in to ebfu.net with them, exactly as
-- connecting ebfu.net from Profile does; when ebfu.net accepts them it finds the member's account by the username (only
-- its hash is kept) or creates one, approved, and signs the browser in. Connecting ebfu.net from Profile goes the same
-- way and approves a member not yet approved (once: an admin's later "Отнеми" stays). The password is never stored.
--
-- The worker logs in only for a member (as before) or for the function: the function writes a one-time ticket here and
-- sends it along; the worker spends it through ebfu_signin_nonce_take.

-- which ebfu.net account (only a hash of its username) belongs to which member
create table if not exists public.ebfu_accounts (
  ebfu_key      text primary key check (ebfu_key ~ '^[0-9a-f]{64}$'),   -- sha256 of the lower-cased ebfu.net username
  user_id       uuid not null references auth.users(id) on delete cascade,
  approved_by_ebfu boolean not null default false,                       -- the member was approved by this link (once)
  created_at    timestamptz not null default now(),
  last_login_at timestamptz not null default now()
);
create index if not exists ebfu_accounts_user on public.ebfu_accounts(user_id);
alter table public.ebfu_accounts enable row level security;
drop policy if exists "ebfu accounts: own or admin read" on public.ebfu_accounts;
create policy "ebfu accounts: own or admin read" on public.ebfu_accounts for select to authenticated
  using (user_id = (select auth.uid()) or private.is_admin());
revoke insert, update, delete, truncate on public.ebfu_accounts from anon, authenticated;

-- tries, to stop guessing (and ebfu.net's 5-try lock): kept a day; read and written only by the ebfu-auth function
create table if not exists public.ebfu_signin_attempts (
  id       bigint generated always as identity primary key,
  ebfu_key text not null,
  ip       text,
  ok       boolean not null,
  at       timestamptz not null default now()
);
create index if not exists ebfu_signin_attempts_key on public.ebfu_signin_attempts(ebfu_key, at);
create index if not exists ebfu_signin_attempts_ip on public.ebfu_signin_attempts(ip, at);
alter table public.ebfu_signin_attempts enable row level security;
revoke all on public.ebfu_signin_attempts from anon, authenticated;

-- one-time tickets: the ebfu-auth function's request to the site's worker to log in to ebfu.net
create table if not exists public.ebfu_signin_nonces (
  nonce      text primary key check (length(nonce) = 64),
  created_at timestamptz not null default now()
);
alter table public.ebfu_signin_nonces enable row level security;
revoke all on public.ebfu_signin_nonces from anon, authenticated;

-- the worker spends a ticket (true once, within two minutes); anyone may call it, only the function makes tickets
create or replace function public.ebfu_signin_nonce_take(p_nonce text)
returns boolean language plpgsql security definer set search_path = public as $$
declare hit boolean;
begin
  delete from public.ebfu_signin_nonces where created_at < now() - interval '10 minutes';
  delete from public.ebfu_signin_nonces where nonce = p_nonce and created_at > now() - interval '2 minutes' returning true into hit;
  return coalesce(hit, false);
end $$;
revoke all on function public.ebfu_signin_nonce_take(text) from public;
grant execute on function public.ebfu_signin_nonce_take(text) to anon, authenticated;

-- Signing in with eafl.bg (Е-АФЛ; migration eafl_signin): many referees of the amateur leagues have no ebfu.net
-- account. The eafl-auth function asks the worker (/eafl/login, with a ticket from ebfu_signin_nonces) to log in to
-- eafl.bg; when eafl.bg accepts, the member is the site account with that address (approved the first time), or a new
-- one, approved. The link is kept in ebfu_accounts under sha256('eafl:' + the address), the tries in ebfu_signin_attempts.
create or replace function public.auth_user_id_by_email(p_email text) returns uuid
language sql stable security definer set search_path = '' as $$
  select id from auth.users where lower(email) = lower(p_email) limit 1
$$;
revoke execute on function public.auth_user_id_by_email(text) from public, anon, authenticated;
grant execute on function public.auth_user_id_by_email(text) to service_role;

-- Removed (migration eafl_signin_removed): eafl.bg blocks the site's server (Cloudflare: "Sorry, you have been blocked")
-- and its robots.txt disallows AI agents, so signing in with eafl.bg is not offered.
drop function if exists public.auth_user_id_by_email(text);

-- recording_marks_k1_before_recording: a recording that starts after the kick-off (the first half's start before it, down to −60 min)
alter table public.recording_marks drop constraint if exists recording_marks_k1_check;
alter table public.recording_marks add constraint recording_marks_k1_check check (k1 is null or k1 >= -3600);
