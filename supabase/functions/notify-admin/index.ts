// notify-admin: tells the site's admins that a new member waits for approval — by email, and by Telegram or WhatsApp
// when those are set up. Called by the database (a trigger on public.profiles, notify-setup.sql) with the key stored
// in the vault as football_sync_key, a few seconds after someone registers.
//
// POST { kind: 'approval', id }   a new profile: waits 6 seconds (a member signing in with ebfu.net is approved right after
//                                 their account is made, and is not news), then sends if they still wait
// POST { kind: 'test' }           sends a test message on every channel that is set up
//
// Channels (each used when its keys are set — in the vault, read through public.notify_secrets() which only the service
// role may call, or as Edge Function secrets of the same names in capitals; never in files):
//   email     resend_api_key (resend.com; free up to 100 emails a day). From notify_from, else "eRefBG <onboarding@resend.dev>",
//             which Resend lets send only to the address of its own account: sign up there with the admin's address.
//             To: every admin's address (profiles.role = 'admin').
//   telegram  telegram_bot_token and telegram_chat_id (a bot made with @BotFather, free)
//   whatsapp  callmebot_apikey and admin_whatsapp (callmebot.com's free personal API, when it takes new numbers)
import { createClient } from 'npm:@supabase/supabase-js@2';

const SB_URL = Deno.env.get('SUPABASE_URL') ?? '';
const SECRET = (() => { try { return JSON.parse(Deno.env.get('SUPABASE_SECRET_KEYS') ?? '{}').default; } catch { return undefined; } })();
const SB_KEY = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') || SECRET || '';
const SITE = (Deno.env.get('SITE_URL') || 'https://refvideos.pages.dev').replace(/\/$/, '');
// the channels' keys: the vault's (notify_secrets), else the function's own secrets
let VAULT: Record<string, string> = {};
const env = (k: string) => (VAULT[k.toLowerCase()] || Deno.env.get(k) || '').trim();
const db = createClient(SB_URL, SB_KEY, { auth: { persistSession: false, autoRefreshToken: false } });
const sleep = (ms: number) => new Promise(r => setTimeout(r, ms));
const escHtml = (s: string) => s.replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]!));

async function send(subject: string, text: string, to: string[]) {
  const sent: Record<string, string> = {};
  const tries: Promise<void>[] = [];
  if (env('RESEND_API_KEY') && to.length) tries.push((async () => {
    const r = await fetch('https://api.resend.com/emails', { method: 'POST', signal: AbortSignal.timeout(15000),
      headers: { Authorization: 'Bearer ' + env('RESEND_API_KEY'), 'Content-Type': 'application/json' },
      body: JSON.stringify({ from: env('NOTIFY_FROM') || 'eRefBG <onboarding@resend.dev>', to, subject, text,
        html: `<div style="font-family:system-ui,sans-serif;font-size:15px;line-height:1.5">${escHtml(text).replace(/\n/g, '<br>').replace(/(https:\/\/\S+)/g, '<a href="$1">$1</a>')}</div>` }) });
    sent.email = r.ok ? 'sent' : `failed ${r.status} ${(await r.text()).slice(0, 200)}`;
  })().catch(e => { sent.email = 'failed ' + e.message; }));
  if (env('TELEGRAM_BOT_TOKEN') && env('TELEGRAM_CHAT_ID')) tries.push((async () => {
    const r = await fetch(`https://api.telegram.org/bot${env('TELEGRAM_BOT_TOKEN')}/sendMessage`, { method: 'POST', signal: AbortSignal.timeout(15000),
      headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ chat_id: env('TELEGRAM_CHAT_ID'), text: subject + '\n\n' + text, disable_web_page_preview: true }) });
    sent.telegram = r.ok ? 'sent' : `failed ${r.status}`;
  })().catch(e => { sent.telegram = 'failed ' + e.message; }));
  if (env('CALLMEBOT_APIKEY') && env('ADMIN_WHATSAPP')) tries.push((async () => {
    const u = `https://api.callmebot.com/whatsapp.php?phone=${encodeURIComponent(env('ADMIN_WHATSAPP'))}&text=${encodeURIComponent('*' + subject + '*\n' + text)}&apikey=${encodeURIComponent(env('CALLMEBOT_APIKEY'))}`;
    const r = await fetch(u, { signal: AbortSignal.timeout(20000) });
    sent.whatsapp = r.ok ? 'sent' : `failed ${r.status}`;
  })().catch(e => { sent.whatsapp = 'failed ' + e.message; }));
  await Promise.all(tries);
  return sent;
}

Deno.serve(async (req) => {
  const k = req.headers.get('x-sync-key') ?? '';
  const { data: okKey } = await db.rpc('football_sync_key_ok', { k });
  if (!k || okKey !== true) return Response.json({ ok: false, error: 'forbidden' }, { status: 403 });
  const body = await req.json().catch(() => ({}));
  const { data: sec } = await db.rpc('notify_secrets');
  VAULT = sec && typeof sec === 'object' ? sec : {};
  const { data: admins } = await db.from('profiles').select('email').eq('role', 'admin');
  const to = (admins || []).map(a => a.email).filter((e: string) => e && !/@ebfu\.invalid$/i.test(e));
  const channels = { email: !!env('RESEND_API_KEY'), telegram: !!(env('TELEGRAM_BOT_TOKEN') && env('TELEGRAM_CHAT_ID')), whatsapp: !!(env('CALLMEBOT_APIKEY') && env('ADMIN_WHATSAPP')) };

  if (body.kind === 'test') {
    const sent = await send('eRefBG: проба на известията', `Така ще идват известията, когато нов член чака одобрение.\nОдобрявате от ${SITE}/#admin`, to);
    return Response.json({ ok: true, channels, to: to.length, sent });
  }

  if (body.kind !== 'approval' || !body.id) return Response.json({ ok: false, error: 'kind: approval with an id, or test' }, { status: 400 });
  await sleep(6000);   // (signing in with ebfu.net approves the new account right after it is made)
  const { data: p } = await db.from('profiles').select('id,email,display_name,approved,role,created_at').eq('id', body.id).maybeSingle();
  if (!p) return Response.json({ ok: true, skipped: 'no such profile' });
  if (p.approved || p.role === 'admin' || /@ebfu\.invalid$/i.test(p.email || '')) return Response.json({ ok: true, skipped: 'approved' });
  const { count } = await db.from('profiles').select('id', { count: 'exact', head: true }).eq('approved', false).neq('role', 'admin');
  const name = (p.display_name || '').trim() || (p.email || '').split('@')[0];
  const subject = `eRefBG: ${name} чака одобрение`;
  const text = `${name}${p.email ? ` (${p.email})` : ''} се регистрира в eRefBG и чака одобрение.` +
    `${(count ?? 0) > 1 ? `\nЧакащи общо: ${count}.` : ''}\n\nОдобрете от ${SITE}/#admin`;
  const sent = await send(subject, text, to);
  return Response.json({ ok: true, channels, to: to.length, sent });
});
