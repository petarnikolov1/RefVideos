// eafl-auth: signing in to the site with an Е-АФЛ (eafl.bg) account — for referees with no ebfu.net account.
//
// POST { email, password } → the site's worker logs in to eafl.bg (/eafl/login, with a one-time ticket from
// ebfu_signin_nonces). When eafl.bg accepts: the member with that address (approved the first time it is linked; an
// admin's later "Отнеми" stays), or a new member, approved, named as eafl.bg shows the person. Answers { ok, created,
// token_hash }; the browser turns the token into its session (auth.verifyOtp). The password goes to eafl.bg once and is
// not stored or logged. 2 refused tries for an address in 30 minutes, 10 from a network (ebfu_signin_attempts).
import { createClient } from 'npm:@supabase/supabase-js@2';

const SB_URL = Deno.env.get('SUPABASE_URL') ?? '';
const SECRET = (() => { try { return JSON.parse(Deno.env.get('SUPABASE_SECRET_KEYS') ?? '{}').default; } catch { return undefined; } })();
const SB_KEY = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') || SECRET || '';
const SITE = (Deno.env.get('SITE_URL') || 'https://refvideos.pages.dev').replace(/\/$/, '');
const db = createClient(SB_URL, SB_KEY, { auth: { persistSession: false, autoRefreshToken: false } });
const CORS = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'authorization, apikey, content-type, x-client-info', 'Access-Control-Allow-Methods': 'POST, OPTIONS' };
const out = (body: unknown, status = 200) => Response.json(body, { status, headers: CORS });
const MIN = 60e3;
const hex = (b: ArrayBuffer | Uint8Array) => [...new Uint8Array(b)].map(x => x.toString(16).padStart(2, '0')).join('');
const sha256 = async (s: string) => hex(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s)));

async function workerLogin(email: string, password: string) {
  const nonce = hex(crypto.getRandomValues(new Uint8Array(32)));
  const { error } = await db.from('ebfu_signin_nonces').insert({ nonce });
  if (error) throw new Error('ticket: ' + error.message);
  const r = await fetch(SITE + '/eafl/login', { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Ebfu-Nonce': nonce },
    body: JSON.stringify({ email, password }), signal: AbortSignal.timeout(45000) });
  if (!(r.headers.get('content-type') || '').includes('json')) throw new Error(`the site answered ${r.status}`);
  return await r.json();
}
async function tokenFor(email: string) {
  const { data, error } = await db.auth.admin.generateLink({ type: 'magiclink', email });
  if (error || !data?.properties?.hashed_token) throw new Error('sign-in link: ' + (error?.message || 'no token'));
  return data.properties.hashed_token;
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS });
  if (req.method !== 'POST') return out({ ok: false, error: 'POST only' }, 405);
  const body = await req.json().catch(() => ({}));
  const email = String(body.email ?? '').trim().toLowerCase(), password = String(body.password ?? '');
  if (!email || !password) return out({ ok: false, error: 'Въведете имейла и паролата си в eafl.bg.' }, 400);
  if (email.length > 120 || password.length > 200 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return out({ ok: false, error: 'Невалиден имейл или твърде дълга парола.' }, 400);
  const key = await sha256('eafl:' + email);
  const ip = (req.headers.get('cf-connecting-ip') || req.headers.get('x-forwarded-for') || '').split(',')[0].trim().slice(0, 64) || null;
  try {
    const since = new Date(Date.now() - 30 * MIN).toISOString();
    const { data: mine } = await db.from('ebfu_signin_attempts').select('ok').eq('ebfu_key', key).gte('at', since);
    if ((mine || []).filter(x => !x.ok).length >= 2)
      return out({ ok: false, limited: true, error: 'Два неуспешни опита с този имейл за последните 30 минути. Проверете паролата в самия eafl.bg и опитайте по-късно.' }, 429);
    if (ip) {
      const { count } = await db.from('ebfu_signin_attempts').select('id', { count: 'exact', head: true }).eq('ip', ip).gte('at', since);
      if ((count ?? 0) >= 10) return out({ ok: false, limited: true, error: 'Твърде много опити от тази мрежа. Опитайте след половин час.' }, 429);
    }
    const j = await workerLogin(email, password);
    const refused = !j.ok && !!j.refused;
    if (j.ok || refused) await db.from('ebfu_signin_attempts').insert({ ebfu_key: key, ip, ok: !!j.ok });
    if (!j.ok) return out({ ok: false, refused, error: j.error || 'eafl.bg did not accept the login.', diag: j.diag });

    const now = new Date().toISOString();
    const { data: row } = await db.from('ebfu_accounts').select('user_id').eq('ebfu_key', key).maybeSingle();
    let created = false, addr = email;
    if (row) {
      const { data, error } = await db.auth.admin.getUserById(row.user_id);
      if (error || !data?.user?.email) throw new Error('member: ' + (error?.message || 'no address'));
      addr = data.user.email;
      await db.from('ebfu_accounts').update({ last_login_at: now }).eq('ebfu_key', key);
    } else {
      let { data: uid } = await db.rpc('auth_user_id_by_email', { p_email: email });
      if (!uid) {
        const name = String(j.name || email.split('@')[0]).trim().slice(0, 60);
        const { data, error } = await db.auth.admin.createUser({ email, email_confirm: true, user_metadata: { display_name: name, via: 'eafl' } });
        if (error || !data?.user) throw new Error('new member: ' + (error?.message || 'not made'));
        uid = data.user.id; created = true;
      }
      const { data: prof } = await db.from('profiles').select('approved,role').eq('id', uid).maybeSingle();
      const approve = !prof || (!prof.approved && prof.role !== 'admin');
      if (approve) { const { error } = await db.from('profiles').update({ approved: true }).eq('id', uid); if (error) throw new Error('approve: ' + error.message); }
      const { error: ie } = await db.from('ebfu_accounts').insert({ ebfu_key: key, user_id: uid, approved_by_ebfu: approve });
      if (ie) throw new Error('link: ' + ie.message);
    }
    return out({ ok: true, created, token_hash: await tokenFor(addr) });
  } catch (e) {
    return out({ ok: false, error: 'Входът с eafl.bg не успя: ' + String((e as Error).message ?? e) }, 500);
  }
});
