-- BG Referee Watch — telling the admins that a new member waits for approval (migration notify_admin). Safe to run again.
-- A new profile not approved sends the Edge Function "notify-admin" a request (pg_net, after the sign-up is saved; a failed
-- request never stops a sign-up). The function waits a few seconds — a member signing in with ebfu.net is approved right
-- after their account is made — and emails the admins (and Telegram / WhatsApp when set up). See its header for the secrets.
-- the notification channels' keys, from the vault, for the notify-admin function only (the service role). The keys are put
-- in the vault by hand (select vault.create_secret('<key>', 'resend_api_key');), never in files.
create or replace function public.notify_secrets()
returns jsonb language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_object_agg(name, decrypted_secret), '{}'::jsonb) from vault.decrypted_secrets
  where name in ('resend_api_key', 'notify_from', 'telegram_bot_token', 'telegram_chat_id', 'callmebot_apikey', 'admin_whatsapp');
$$;
revoke all on function public.notify_secrets() from public, anon, authenticated;
grant execute on function public.notify_secrets() to service_role;

create or replace function private.notify_new_member() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if not new.approved and coalesce(new.role, 'user') <> 'admin' then
    perform net.http_post(
      url := 'https://zinuspouctowujhocevy.supabase.co/functions/v1/notify-admin',
      headers := jsonb_build_object('Content-Type', 'application/json',
        'x-sync-key', (select decrypted_secret from vault.decrypted_secrets where name = 'football_sync_key')),
      body := jsonb_build_object('kind', 'approval', 'id', new.id),
      timeout_milliseconds := 30000);
  end if;
  return new;
exception when others then
  return new;   -- (never stop a sign-up for a notification)
end $$;
drop trigger if exists profiles_notify_admin on public.profiles;
create trigger profiles_notify_admin after insert on public.profiles for each row execute function private.notify_new_member();
