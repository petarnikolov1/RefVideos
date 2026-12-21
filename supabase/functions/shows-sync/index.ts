// shows-sync: finds Gong.bg's shows about the Premier League ("Обзор на кръга във Висшата лига", "Неделен обзор на
// Висшата лига", "Премиър лийг токшоу") and the Bundesliga ("Бундеслига токшоу", "Седмично в Бундеслигата") on YouTube
// and saves every episode of this season in public.football_shows. Results shows each with the round it follows.
//   {}            the shows not searched for 3 hours (at most `n`, default 2)   — pg_cron every 30 minutes
//   { all: true } every show now
//   { dry: true } search, save nothing, and say what was found
import * as S from './shows.js';

const SB_URL = Deno.env.get('SUPABASE_URL') ?? '';
const SECRET = (() => { try { return JSON.parse(Deno.env.get('SUPABASE_SECRET_KEYS') ?? '{}').default; } catch { return undefined; } })();
const SB_KEY = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') || SECRET || '';
const AUTH: Record<string, string> = SB_KEY.startsWith('sb_secret_') ? { apikey: SB_KEY } : { apikey: SB_KEY, Authorization: `Bearer ${SB_KEY}` };

async function rest(path: string, init: RequestInit = {}) {
  const r = await fetch(`${SB_URL}/rest/v1/${path}`, { ...init, headers: { ...AUTH, 'Content-Type': 'application/json', ...(init.headers ?? {}) } });
  const text = await r.text();
  if (!r.ok) throw new Error(`${path.split('?')[0]} → ${r.status} ${text.slice(0, 200)}`);
  return text ? JSON.parse(text) : null;
}
const rpc = (fn: string, args: unknown) => rest(`rpc/${fn}`, { method: 'POST', body: JSON.stringify(args) });
const upsert = (table: string, conflict: string, rows: unknown[]) => rest(`${table}?on_conflict=${conflict}`,
  { method: 'POST', body: JSON.stringify(rows), headers: { Prefer: 'resolution=merge-duplicates,return=minimal' } });
const sleep = (ms: number) => new Promise(r => setTimeout(r, ms));

async function youtube(q: string) {
  const r = await fetch('https://www.youtube.com/results?search_query=' + encodeURIComponent(q) + '&hl=bg&gl=BG', {
    headers: { 'User-Agent': S.UA, 'Accept-Language': 'bg-BG,bg;q=0.9', Cookie: 'SOCS=CAI; CONSENT=YES+cb' }, signal: AbortSignal.timeout(15000) });
  if (!r.ok) throw new Error('YouTube HTTP ' + r.status);
  const html = await r.text();
  if (!/ytInitialData/.test(html)) throw new Error('YouTube answered without search results (busy or consent page)');
  return S.parseYouTube(html);
}
// true = plays on other sites, false = only on YouTube, 'gone' = deleted / private; unknown counts as playable
async function embeddable(id: string): Promise<boolean | 'gone'> {
  try {
    const r = await fetch('https://www.youtube.com/oembed?format=json&url=' + encodeURIComponent('https://www.youtube.com/watch?v=' + id),
      { headers: { 'User-Agent': S.UA }, signal: AbortSignal.timeout(8000) });
    await r.body?.cancel();
    if (r.status === 401) return false;
    if (r.status === 400 || r.status === 403 || r.status === 404) return 'gone';
  } catch { /* unknown */ }
  return true;
}

Deno.serve(async (req) => {
  const key = req.headers.get('x-sync-key') ?? '';
  if (!key || !(await rpc('football_sync_key_ok', { k: key }).catch(() => false)))
    return Response.json({ ok: false, error: 'forbidden' }, { status: 403 });
  const body = await req.json().catch(() => ({}));
  const dry = !!body.dry, now = Date.now();
  const out: Record<string, any> = { ok: true, job: 'shows-sync', dry, at: new Date().toISOString(), searched: {}, errors: [] as string[] };
  try {
    const checks: any[] = await rest('football_show_checks?select=show,checked_at');
    const last = Object.fromEntries(checks.map(c => [c.show, Date.parse(c.checked_at) || 0]));
    const due = S.SHOWS.filter(s => body.all || dry || now - (last[s.key] ?? 0) >= 3 * 3600e3)
      .sort((a, b) => (last[a.key] ?? 0) - (last[b.key] ?? 0))
      .slice(0, body.all || dry ? S.SHOWS.length : Math.max(1, Math.min(Number(body.n ?? 2), S.SHOWS.length)));
    const known = new Set((await rest('football_shows?select=video_id')).map((x: any) => x.video_id));
    for (const [i, show] of due.entries()) {
      if (i) await sleep(1500 + Math.random() * 1000);
      const s: Record<string, any> = out.searched[show.key] = { results: 0, episodes: 0, saved: [] as string[] };
      let vids: any[];
      try { vids = await youtube(show.q); } catch (e) { out.errors.push(`${show.key}: ${(e as Error).message}`); break; }
      s.results = vids.length;
      // what YouTube answered, to see why a show isn't found
      s.top = vids.slice(0, 6).map(v => `${v.title} | ${v.channel} | ${v.length} | ${v.published}`);
      const eps = S.pickEpisodes(show, vids, now);
      s.episodes = eps.length;
      const rows = [];
      for (const ep of eps) {
        if (known.has(ep.video_id)) continue;
        const e = await embeddable(ep.video_id);
        if (e === 'gone') continue;
        rows.push({ ...ep, embed: e, found_at: new Date().toISOString() });
        s.saved.push(`${ep.aired} ${ep.title}`);
      }
      if (!dry) {
        if (rows.length) await upsert('football_shows', 'video_id', rows);
        await upsert('football_show_checks', 'show', [{ show: show.key, checked_at: new Date().toISOString(), found: eps.length }]);
      }
    }
  } catch (e) { out.ok = false; out.errors.push(String((e as Error).message ?? e)); }
  if (!dry) await rpc('football_log', { details: out }).catch(() => {});
  return Response.json(out);
});
