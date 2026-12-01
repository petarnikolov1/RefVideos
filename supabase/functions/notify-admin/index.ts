// notify-admin: tells the site's admins that a new member waits for approval — by email, and by Telegram or WhatsApp
// when those are set up. Called by the database (a trigger on public.profiles, notify-setup.sql) with the key stored
// in the vault as football_sync_key, a few seconds after someone registers.
//
// POST { kind: 'approval', id }   a new profile: waits 6 seconds (a member signing in with ebfu.net is approved right after
//                                 their account is made, and is not news), then sends if they still wait
// POST { kind: 'marks', rec }     a member moved (or deleted) where a half starts or ends in a recording that many events
//                                 follow (recording_mark_log rows with alert, marks-history-setup.sql): waits 30 seconds, so
//                                 a few changes one after another are one email, then emails the admins what moved, who
//                                 moved it, and where to put it back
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

// ── a member moved a half's mark that many events follow
const HALF: Record<string, string> = { k1: 'началото на 1-во полувреме', e1: 'края на 1-во полувреме', k2: 'началото на 2-ро полувреме', e2: 'края на 2-ро полувреме' };
const LEAGUE: Record<string, string> = { efbet: 'Първа лига', mrbit: 'Втора лига', sw3: 'Трета лига Югозапад', nw3: 'Трета лига Северозапад', ne3: 'Трета лига Североизток',
  se3: 'Трета лига Югоизток', u18: 'U18', u17: 'U17', u16: 'U16', u15: 'U15' };
const hms = (s: number) => { s = Math.max(0, Math.round(s)); const h = Math.floor(s / 3600), m = Math.floor(s % 3600 / 60), x = s % 60;
  return (h ? h + ':' + String(m).padStart(2, '0') : m) + ':' + String(x).padStart(2, '0'); };
async function marksMoved(rec: string, to: string[], channels: Record<string, boolean>) {
  await sleep(30000);   // (a few marks moved one after another: one email)
  // the changes not told yet, taken at once: a second call for the same burst finds none
  const { data: rows, error } = await db.from('recording_mark_log').update({ emailed_at: new Date().toISOString() })
    .eq('rec', rec).eq('alert', true).is('emailed_at', null).select('*');
  if (error) return { ok: false, error: error.message };
  if (!rows || !rows.length) return { ok: true, skipped: 'already told' };
  rows.sort((a, b) => String(a.at).localeCompare(String(b.at)));
  const mid = rows[0].match_id;
  const [{ data: m }, { data: who }] = await Promise.all([
    db.from('football_matches').select('id,league,round,home_name,away_name').eq('id', mid).maybeSingle(),
    db.from('profiles').select('id,display_name,email').in('id', [...new Set(rows.map(r => r.set_by).filter(Boolean))])]);
  const name = (id: string) => { const p = (who || []).find(x => x.id === id); return p ? (p.display_name || '').trim() || (p.email || '').split('@')[0] : 'член'; };
  const team = (s: string) => String(s || '').replace(/\s*\(.*\)\s*$/, '');
  const game = m ? `${team(m.home_name)} – ${team(m.away_name)}` : mid;
  const where = m ? ` (${LEAGUE[m.league] || m.league}${m.round ? `, ${m.round} кръг` : ''})` : '';
  const by = [...new Set(rows.map(r => name(r.set_by)))].join(', ');
  const lines = rows.map(r => {
    const d = r.new != null && r.old != null ? r.new - r.old : null;
    const what = r.new == null ? `изтри ${HALF[r.half]} (беше ${hms(r.old)})`
      : `премести ${HALF[r.half]} от ${hms(r.old)} на ${hms(r.new)} (${hms(Math.abs(d!))} ${d! > 0 ? 'по-късно' : 'по-рано'})`;
    return `• ${name(r.set_by)} ${what} — следват го ${r.moved} събития`;
  });
  const link = m ? `${SITE}/#match/${m.league}/${encodeURIComponent(m.id)}` : `${SITE}/#matches`;
  const subject = `eRefBG: ${by} премести отбелязване в записа на ${game}`;
  const text = `В записа на ${game}${where}:\n${lines.join('\n')}\n\nМинутите на тези събития вече водят до новите моменти в записа.` +
    `\nАко е грешка, върнете предишното от „История на отбелязването“ под събитията: ${link}`;
  const sent = await send(subject, text, to);
  return { ok: true, channels, to: to.length, rows: rows.length, sent };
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

  if (body.kind === 'marks' && body.rec) return Response.json(await marksMoved(String(body.rec), to, channels));
  if (body.kind !== 'approval' || !body.id) return Response.json({ ok: false, error: 'kind: approval with an id, marks with a rec, or test' }, { status: 400 });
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
