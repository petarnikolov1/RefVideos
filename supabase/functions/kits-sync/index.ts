// kits-sync: the shirts each team wears in a First and Second League match, from KitManager (kitmanager.app), into
// public.match_kits — the site tints the two halves of a round's event line in them. KitManager lists only the coming
// round's matches, so they are read every hour and kept here for good (an earlier reading is kept when KitManager says
// nothing any more). Called by pg_cron with the key stored in the vault as football_sync_key (kits-setup.sql).
// Body (JSON, all optional): { dry: false (read and show, don't save) }.
import * as K from './kits.js';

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

Deno.serve(async (req) => {
  const key = req.headers.get('x-sync-key') ?? '';
  if (!key || !(await rpc('football_sync_key_ok', { k: key }).catch(() => false)))
    return Response.json({ ok: false, error: 'forbidden' }, { status: 403 });
  const body = await req.json().catch(() => ({}));
  const dry = !!body.dry, out: Record<string, any> = { ok: true, dry, at: new Date().toISOString(), mode: 'kits-sync' };
  try {
    for (const [lg, comp] of Object.entries(K.COMPS)) {
      const o: Record<string, any> = out[lg] = { listed: 0, paired: 0, saved: 0, unpaired: [] as string[] };
      const r = await fetch(`${K.API}/api/competitions/${comp}/matches`, { headers: { Accept: 'application/json' }, signal: AbortSignal.timeout(20000) });
      if (!r.ok) { o.error = `KitManager ${r.status}`; continue; }
      const j = await r.json();
      const list = Array.isArray(j && j.matches) ? j.matches : [];
      o.listed = list.length;
      if (!list.length) continue;
      const ts = list.map((k: any) => K.kmTime(k.date_time)).filter((t: number) => isFinite(t));
      const from = new Date((ts.length ? Math.min(...ts) : Date.now()) - 3 * 864e5).toISOString(), to = new Date((ts.length ? Math.max(...ts) : Date.now()) + 3 * 864e5).toISOString();
      const ours = await rest(`football_matches?select=id,kickoff,home_name,away_name&league=eq.${lg}&kickoff=gte.${from}&kickoff=lte.${to}&limit=200`);
      const pairs = K.pair(list, ours);
      o.paired = pairs.length;
      o.unpaired = list.filter((k: any) => !pairs.some(p => p.km === k)).map((k: any) => `${k.home && k.home.name} – ${k.away && k.away.name}`);
      const rows = pairs.map(p => K.row(p, lg)).filter(Boolean);
      if (dry) { o.rows = rows; continue; }
      if (rows.length) await rest('match_kits?on_conflict=match_id', { method: 'POST', body: JSON.stringify(rows), headers: { Prefer: 'resolution=merge-duplicates,return=minimal' } });
      o.saved = rows.length;
    }
  } catch (e) { out.ok = false; out.error = String((e as Error).message ?? e).slice(0, 300); }
  return Response.json(out);
});
