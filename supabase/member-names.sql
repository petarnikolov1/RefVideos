-- NOT RUN YET (2026-12-26): waits for Petar to allow it in Supabase. Until then only a name typed at registration is put right (personName).
-- A member's name always has a capital first letter in each word and small letters after it, however it was typed
-- („иван петров“, „ИВАН ПЕТРОВ“ → „Иван Петров“; „петрова-иванова“ → „Петрова-Иванова“), with single spaces. Safe to run again.
create or replace function private.person_name(p text) returns text
language sql immutable set search_path = '' as $$
  select nullif(btrim(regexp_replace(initcap(p), '\s+', ' ', 'g')), '');
$$;
create or replace function private.profiles_name() returns trigger
language plpgsql set search_path = '' as $$
begin
  new.display_name := coalesce(private.person_name(new.display_name), new.display_name);
  return new;
end $$;
revoke all on function private.profiles_name() from public, anon, authenticated;
grant execute on function private.person_name(text) to public;
drop trigger if exists profiles_name on public.profiles;
create trigger profiles_name before insert or update of display_name on public.profiles
  for each row execute function private.profiles_name();
-- the names already there
update public.profiles set display_name = display_name where display_name is distinct from private.person_name(display_name);
