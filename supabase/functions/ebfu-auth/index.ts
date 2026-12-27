// ebfu-auth: signing in to the site with an ebfu.net account, and connecting one to the account a member is logged in to.
//
// POST { username, password }                     → sign in: the member whose ebfu.net account this is, or a new member,
//                                                    approved (ebfu.net vouches for them). Answers { ok, token_hash,
//                                                    created, ebfu: { session, name, width } }; the browser turns the
//                                                    token into its session (auth.verifyOtp) and keeps the ebfu.net session.
// POST { username, password, link: true }         → with the member's Authorization: connects this ebfu.net account to
//   their account and, the first time, approves them. Answers { ok, linked, approved, other, only, ebfu }. From then on
//   they sign in only with ebfu.net (only: true): their address becomes the placeholder, so the e-mail and password no
//   longer open the site; the session they have stays. The address they had is kept in ebfu_accounts.email_before.
//   Not for an administrator (their address gets the site's notices, and is the way in when ebfu.net is down).
//
// ebfu.net is logged in to by the site's worker (/ebfu/login), the same way Profile has always connected it; this function
// sends it a one-time ticket (ebfu_signin_nonces) instead of a member's login. The password goes to ebfu.net once and is
// not stored or logged anywhere. ebfu.net locks an account after 5 wrong passwords, so a username gets 2 refused tries in
// 30 minutes here (and a network 10 tries), counted in ebfu_signin_attempts (kept a day). Only a hash of the username is
// kept, in ebfu_accounts, to find the member again. A new member's address is a placeholder (ebfu-…@ebfu.invalid) that no
// mail is ever sent to; their name on the site is the name ebfu.net shows, else the username.
//
// The name on ebfu.net is the member's name on the site: every sign-in and connection puts it in place of the one they had
// (named: true when it changed).
// POST { rename: true, session }                 → with the member's Authorization: the same for a member connected earlier,
//                                                    whose browser still holds an ebfu.net session: the site's worker
//                                                    reads the name from ebfu.net with it. Answers { ok, named }.
//
// POST { selftest: true } with the x-sync-key header: creates a placeholder user, makes its sign-in token and deletes it.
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
const placeholder = (key: string) => `ebfu-${key.slice(0, 24)}@ebfu.invalid`;

// the worker logs in to ebfu.net with a ticket from here
async function workerLogin(username: string, password: string) {
  const nonce = hex(crypto.getRandomValues(new Uint8Array(32)));
  const { error } = await db.from('ebfu_signin_nonces').insert({ nonce });
  if (error) throw new Error('ticket: ' + error.message);
  const r = await fetch(SITE + '/ebfu/login', { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Ebfu-Nonce': nonce },
    body: JSON.stringify({ username, password }), signal: AbortSignal.timeout(45000) });
  if (!(r.headers.get('content-type') || '').includes('json')) throw new Error(`the site answered ${r.status}`);
  return await r.json();
}

// a sign-in token for a user (the browser exchanges it for a session); no mail is sent
async function tokenFor(email: string) {
  const { data, error } = await db.auth.admin.generateLink({ type: 'magiclink', email });
  if (error || !data?.properties?.hashed_token) throw new Error('sign-in link: ' + (error?.message || 'no token'));
  return data.properties.hashed_token;
}

// a member with an e-mail login, connected with ebfu.net: signs in only with ebfu.net from now on
async function ebfuOnly(user: { id: string; email?: string }, key: string) {
  if (!user.email || /@ebfu\.invalid$/i.test(user.email)) return true;
  const { data: prof } = await db.from('profiles').select('role').eq('id', user.id).maybeSingle();
  if (!prof || prof.role === 'admin') return false;
  const { error: ke } = await db.from('ebfu_accounts').update({ email_before: user.email }).eq('ebfu_key', key);   // (first: never lose the address)
  if (ke) throw new Error('address: ' + ke.message);
  const { error } = await db.auth.admin.updateUserById(user.id, { email: placeholder(key), email_confirm: true });
  if (error) throw new Error('address: ' + error.message);
  await db.from('profiles').update({ email: placeholder(key) }).eq('id', user.id);
  return true;
}

// the member's name, as ebfu.net has it (two or more words; nothing read, or the same: left as it is)
async function setName(id: string, name: unknown) {
  const n = String(name ?? '').trim().replace(/\s+/g, ' ').slice(0, 60);
  if (!/^\p{L}[\p{L}'-]+(?: \p{L}[\p{L}'-]+)+$/u.test(n)) return false;
  const { data, error } = await db.from('profiles').update({ display_name: n }).eq('id', id).neq('display_name', n).select('id');
  if (error) { console.error('name: ' + error.message); return false; }   // (never a reason to refuse the sign-in)
  return !!data?.length;
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS });
  if (req.method !== 'POST') return out({ ok: false, error: 'POST only' }, 405);
  const body = await req.json().catch(() => ({}));

  if (body.selftest) {
    const k = req.headers.get('x-sync-key') ?? '';
    const { data: okKey } = await db.rpc('football_sync_key_ok', { k });
    if (!k || okKey !== true) return out({ ok: false, error: 'forbidden' }, 403);
    const email = placeholder(await sha256('selftest-' + crypto.randomUUID()));
    const steps: string[] = [];
    let id = '', id2 = '';
    try {
      const { data, error } = await db.auth.admin.createUser({ email, email_confirm: true, user_metadata: { display_name: 'selftest', via: 'ebfu' } });
      if (error) throw new Error('create: ' + error.message);
      id = data.user.id; steps.push('created ' + email);
      steps.push('token ' + ((await tokenFor(email)) ? 'made' : 'missing'));
      // the same for a member who had an e-mail login: the address changes, the session and the member stay
      const k2 = await sha256('selftest-' + crypto.randomUUID()), mail = `selftest-${k2.slice(0, 12)}@selftest.invalid`, pass = crypto.randomUUID();
      const anon = () => createClient(SB_URL, Deno.env.get('SUPABASE_ANON_KEY') || SB_KEY, { auth: { persistSession: false, autoRefreshToken: false } });
      const { data: m, error: me } = await db.auth.admin.createUser({ email: mail, password: pass, email_confirm: true, user_metadata: { display_name: 'selftest' } });
      if (me) throw new Error('create 2: ' + me.message);
      id2 = m.user.id;
      await db.from('profiles').update({ approved: true }).eq('id', id2);   // (so that no notice goes to the administrators)
      await db.from('ebfu_accounts').insert({ ebfu_key: k2, user_id: id2, approved_by_ebfu: false });
      const c = anon(), { data: s1, error: se } = await c.auth.signInWithPassword({ email: mail, password: pass });
      if (se) throw new Error('sign in: ' + se.message);
      steps.push('only ' + await ebfuOnly(m.user, k2));
      const { data: kept } = await db.from('ebfu_accounts').select('email_before').eq('ebfu_key', k2).maybeSingle();
      steps.push('address kept ' + (kept?.email_before === mail));
      const { data: s2, error: re } = await c.auth.refreshSession({ refresh_token: s1.session!.refresh_token });
      steps.push('session stays ' + (!re && s2.user?.id === id2 && s2.user?.email === placeholder(k2)));
      steps.push('old login refused ' + !!(await anon().auth.signInWithPassword({ email: mail, password: pass })).error);
      const { data: v, error: ve } = await anon().auth.verifyOtp({ type: 'magiclink', token_hash: await tokenFor(placeholder(k2)) });
      steps.push('ebfu.net login opens the same member ' + (!ve && v.user?.id === id2));
      return out({ ok: true, steps });
    } catch (e) { return out({ ok: false, steps, error: String((e as Error).message ?? e) }); }
    finally { for (const x of [id, id2]) if (x) await db.auth.admin.deleteUser(x); }
  }

  if (body.rename) {
    const auth = req.headers.get('Authorization') ?? '', jwt = auth.replace(/^Bearer\s+/i, '');
    const { data, error } = jwt ? await db.auth.getUser(jwt) : { data: null, error: true };
    if (error || !data?.user) return out({ ok: false, error: 'Влезте отново в сайта.' }, 401);
    const { data: linked } = await db.from('ebfu_accounts').select('user_id').eq('user_id', data.user.id).limit(1);
    if (!linked?.length) return out({ ok: true, named: false });
    try {
      const r = await fetch(SITE + '/ebfu/photo', { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: auth },
        body: JSON.stringify({ session: String(body.session ?? '').slice(0, 4000) }), signal: AbortSignal.timeout(30000) });
      return out({ ok: true, named: await setName(data.user.id, (await r.json()).name) });
    } catch (e) { return out({ ok: false, error: String((e as Error).message ?? e) }, 502); }
  }

  const username = String(body.username ?? '').trim(), password = String(body.password ?? '');
  if (!username || !password) return out({ ok: false, error: 'Въведете потребителското име и паролата си в ebfu.net.' }, 400);
  if (username.length > 80 || password.length > 200) return out({ ok: false, error: 'Твърде дълго потребителско име или парола.' }, 400);
  const key = await sha256(username.toLowerCase());
  const ip = (req.headers.get('cf-connecting-ip') || req.headers.get('x-forwarded-for') || '').split(',')[0].trim().slice(0, 64) || null;

  // connecting from a logged-in account: who
  let caller: { id: string; email?: string } | null = null;
  if (body.link) {
    const jwt = (req.headers.get('Authorization') ?? '').replace(/^Bearer\s+/i, '');
    const { data, error } = jwt ? await db.auth.getUser(jwt) : { data: null, error: true };
    if (error || !data?.user) return out({ ok: false, error: 'Влезте отново в сайта.' }, 401);
    caller = data.user;
  }

  try {
    // the limits: 2 refused tries for a username, 10 tries from a network, in 30 minutes
    const since = new Date(Date.now() - 30 * MIN).toISOString();
    const { data: mine } = await db.from('ebfu_signin_attempts').select('ok').eq('ebfu_key', key).gte('at', since);
    if ((mine || []).filter(x => !x.ok).length >= 2)
      return out({ ok: false, limited: true, error: 'Два неуспешни опита с това потребителско име за последните 30 минути. ebfu.net заключва профила след 5 грешни пароли — проверете паролата в самия ebfu.net и опитайте по-късно.' }, 429);
    if (ip) {
      const { count } = await db.from('ebfu_signin_attempts').select('id', { count: 'exact', head: true }).eq('ip', ip).gte('at', since);
      if ((count ?? 0) >= 10) return out({ ok: false, limited: true, error: 'Твърде много опити от тази мрежа. Опитайте след половин час.' }, 429);
    }

    const j = await workerLogin(username, password);
    const refused = !j.ok && /ebfu\.net says|did not accept/.test(j.error || '');
    if (j.ok || refused) await db.from('ebfu_signin_attempts').insert({ ebfu_key: key, ip, ok: !!j.ok });
    if (Math.random() < 0.05) await db.from('ebfu_signin_attempts').delete().lt('at', new Date(Date.now() - 24 * 60 * MIN).toISOString());
    if (!j.ok) return out({ ok: false, refused, error: j.error || 'ebfu.net did not accept the login.', inspect: j.inspect, diag: j.diag });
    const ebfu = { session: j.session, name: j.name || '', width: j.width || '' };

    const { data: row } = await db.from('ebfu_accounts').select('user_id').eq('ebfu_key', key).maybeSingle();
    const now = new Date().toISOString();

    if (caller) {
      // connecting: the first link approves a member not yet approved (an admin's later "Отнеми" stays: no second time)
      if (row && row.user_id !== caller.id) return out({ ok: true, other: true, linked: false, approved: false, ebfu });
      if (row) { await db.from('ebfu_accounts').update({ last_login_at: now }).eq('ebfu_key', key); return out({ ok: true, linked: true, approved: false, named: await setName(caller.id, j.name), only: await ebfuOnly(caller, key), ebfu }); }
      const { data: prof } = await db.from('profiles').select('approved,role').eq('id', caller.id).maybeSingle();
      const approve = !!prof && !prof.approved && prof.role !== 'admin';
      const { error: le } = await db.from('ebfu_accounts').insert({ ebfu_key: key, user_id: caller.id, approved_by_ebfu: approve });
      if (le) throw new Error('link: ' + le.message);
      if (approve) { const { error } = await db.from('profiles').update({ approved: true }).eq('id', caller.id); if (error) throw new Error('approve: ' + error.message); }
      return out({ ok: true, linked: true, approved: approve, named: await setName(caller.id, j.name), only: await ebfuOnly(caller, key), ebfu });
    }

    // signing in: the member this account belongs to, or a new one
    let email = '', created = false;
    if (row) {
      const { data, error } = await db.auth.admin.getUserById(row.user_id);
      if (error || !data?.user?.email) throw new Error('member: ' + (error?.message || 'no address'));
      email = data.user.email;
      if (!/@ebfu\.invalid$/i.test(email) && await ebfuOnly(data.user, key)) email = placeholder(key);   // (connected before the e-mail login was closed for such members)
      await db.from('ebfu_accounts').update({ last_login_at: now }).eq('ebfu_key', key);
      await setName(row.user_id, j.name);
    } else {
      email = placeholder(key);
      const name = String(j.name || username).trim().slice(0, 60);
      let uid = '';
      const { data, error } = await db.auth.admin.createUser({ email, email_confirm: true, user_metadata: { display_name: name, via: 'ebfu' } });
      if (data?.user) { uid = data.user.id; created = true; }
      else {
        // (the address is taken: a member made earlier whose link was lost) the sign-in link names them
        const { data: l, error: le } = await db.auth.admin.generateLink({ type: 'magiclink', email });
        if (le || !l?.user) throw new Error('new member: ' + (error?.message || le?.message));
        uid = l.user.id;
      }
      const { error: pe } = await db.from('profiles').update({ approved: true }).eq('id', uid);
      if (pe) throw new Error('approve: ' + pe.message);
      const { error: ie } = await db.from('ebfu_accounts').insert({ ebfu_key: key, user_id: uid, approved_by_ebfu: true });
      if (ie) throw new Error('link: ' + ie.message);
    }
    return out({ ok: true, created, token_hash: await tokenFor(email), ebfu });
  } catch (e) {
    return out({ ok: false, error: 'Входът с ebfu.net не успя: ' + String((e as Error).message ?? e) }, 500);
  }
});
