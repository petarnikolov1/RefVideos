// shows-sync: finds Gong.bg's shows about the Premier League ("Обзор на кръга във Висшата лига", "Неделен обзор на
// Висшата лига", "Премиър лийг токшоу") and the Bundesliga ("Бундеслига токшоу", "Седмично в Бундеслигата") on gong.bg
// (with their vbox7 player) and saves every episode of this season in public.football_shows. Results shows each with the round it follows.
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

async function page(url: string) {
  const r = await fetch(url, { headers: { 'User-Agent': S.UA, 'Accept-Language': 'bg-BG,bg;q=0.9' }, signal: AbortSignal.timeout(20000) });
  if (!r.ok) { await r.body?.cancel(); throw new Error(`${url} → HTTP ${r.status}`); }
  return await r.text();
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
      let items: any[];
      try { items = S.parseSearch(await page('https://gong.bg/search?q=' + encodeURIComponent(show.q))); }
      catch (e) { out.errors.push(`${show.key}: ${(e as Error).message}`); break; }
      s.results = items.length;
      // what gong.bg answered, to see why a show isn't found
      s.top = items.slice(0, 6).map(v => `${v.title} | ${v.length}`);
      const eps = S.pickEpisodes(show, items, now);
      s.episodes = eps.length;
      const rows = [];
      for (const ep of eps) {
        if (known.has(ep.video_id)) continue;
        let info = { vbox: null as string | null, descr: null as string | null };
        try { info = S.parseEpisode(await page(ep.url)); } catch (e) { out.errors.push(`${ep.url}: ${(e as Error).message}`); continue; }
        if (!info.vbox) continue;                                    // no player yet: looked at again next time
        rows.push({ ...ep, vbox: info.vbox, descr: info.descr, round: ep.round ?? S.roundIn(info.descr), embed: true, found_at: new Date().toISOString() });
        s.saved.push(`${ep.aired} ${ep.title}`);
        await sleep(400);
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
