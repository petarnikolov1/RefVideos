// news-links: gives the saved news articles found through Google News their own address (news_articles.link), so
// the page can open them and find their videos. A Google News link can't be opened from a server (Google's decoder
// answers "too many requests" to Cloudflare and Supabase alike), so each article is looked up by its headline in its
// outlet's own feed (RSS / Atom / news sitemap). Old Google ids carry the address themselves.
// Called by pg_cron every 10 minutes (news-setup.sql), newest articles first. An outlet's feeds: those its home page
// announces, the usual addresses, and its sitemaps (a news sitemap, or the news and this month's in an index of sitemaps),
// where an address listed without its headline is matched by its words.
// Body (JSON, all optional): { sites: 10 (outlets per run, of which 3 at most looked at for the first time), dry,
// site: "blitz.bg" (just this outlet) }
import * as G from './links.js';

const SB_URL = Deno.env.get('SUPABASE_URL') ?? '';
const SECRET = (() => { try { return JSON.parse(Deno.env.get('SUPABASE_SECRET_KEYS') ?? '{}').default; } catch { return undefined; } })();
const SB_KEY = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') || SECRET || '';
const AUTH: Record<string, string> = SB_KEY.startsWith('sb_secret_') ? { apikey: SB_KEY } : { apikey: SB_KEY, Authorization: `Bearer ${SB_KEY}` };
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0 Safari/537.36';

async function rest(path: string, init: RequestInit = {}) {
  const r = await fetch(`${SB_URL}/rest/v1/${path}`, { ...init, headers: { ...AUTH, 'Content-Type': 'application/json', ...(init.headers ?? {}) } });
  const text = await r.text();
  if (!r.ok) throw new Error(`${path.split('?')[0]} → ${r.status} ${text.slice(0, 200)}`);
  return text ? JSON.parse(text) : null;
}
const rpc = (fn: string, args: unknown) => rest(`rpc/${fn}`, { method: 'POST', body: JSON.stringify(args) });
// a page as the site gives it (a site that turns servers away — a bot check, "403" — is left alone)
// (what a run has read: the function has little computing time, so a run stops reading after ~10 MB)
let READ = 0;
const BOT_RE = /cf-chl|challenge-platform|Just a moment\.\.\.|Attention Required|captcha|DDoS-Guard|Access denied|enable JavaScript and cookies/i;
async function get(url: string, _relay = true) {
  const r = await fetch(url, { headers: { 'User-Agent': UA, 'Accept-Language': 'bg-BG,bg;q=0.9,en;q=0.8', Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8' },
    redirect: 'follow', signal: AbortSignal.timeout(12000) });
  if (!r.ok) { await r.body?.cancel(); throw new Error('HTTP ' + r.status); }
  const text = (await r.text()).slice(0, 1_500_000);
  READ += text.length;
  if (text.length < 60000 && BOT_RE.test(text.slice(0, 20000))) throw new Error('bot check');
  return { text, url: r.url || url };
}

Deno.serve(async (req) => {
  const started = Date.now();
  READ = 0;
  const key = req.headers.get('x-sync-key') ?? '';
  if (!key || !(await rpc('football_sync_key_ok', { k: key }).catch(() => false)))
    return Response.json({ ok: false, error: 'forbidden' }, { status: 403 });
  const body = await req.json().catch(() => ({}));
  const dry = !!body.dry, maxSites = Math.max(1, Math.min(Number(body.sites ?? 10), 40));
  const out: Record<string, any> = { ok: true, dry, at: new Date().toISOString(), resolved: 0, notFound: 0, noSite: 0, left: 0,
    feeds: {} as Record<string, number>, errors: [] as string[], sample: [] as string[] };

  // what earlier runs learnt: each outlet's feeds (looked for again after 3 days), and the articles not found yet
  // (tried again after 12 hours, four times at most: an article drops out of its feed after a day or two)
  const state: any = (await rpc('news_state_get', { p_k: 'links' }).catch(() => null)) || {};
  const feeds: Record<string, { urls: string[]; t: number }> = state.feeds || {};
  const fails: Record<string, { n: number; t: number }> = state.fails || {};
  let rows: any[] = await rest(`news_articles?select=aid,link,title,src,published_at&link=like.${encodeURIComponent('https://news.google.com/*')}&order=published_at.desc&limit=600`);
  rows = rows.filter(r => { const f = fails[r.aid]; return !f || (f.n < 4 && Date.now() - f.t > 12 * 3600e3); });
  out.left = rows.length;

  const save = async (r: any, url: string) => {
    out.resolved++;
    if (out.sample.length < 8) out.sample.push(`${r.src}: ${url}`);
    if (!dry) await rest(`news_articles?aid=eq.${encodeURIComponent(r.aid)}`, { method: 'PATCH', body: JSON.stringify({ link: url }), headers: { Prefer: 'return=minimal' } });
    delete fails[r.aid];
  };

  // 1. old ids carry the address; the others are grouped by outlet
  const bySite = new Map<string, any[]>();
  for (const r of rows) {
    const id = G.googleId(r.link);
    if (!id) continue;
    const old = G.oldIdUrl(id);
    if (old && G.goodUrl(old)) { await save(r, old); continue; }
    const site = G.outletSite(r.src);
    if (!site) { out.noSite++; continue; }
    if (body.site && site !== body.site) continue;
    if (!bySite.has(site)) bySite.set(site, []);
    bySite.get(site)!.push(r);
  }

  // 2. each outlet's feeds: those found before, or the ones its home page announces and the usual addresses
  const kept = new Map<string, string>();   // (the feeds read while looking for them, read once)
  const fresh = (site: string) => !!feeds[site] && Date.now() - feeds[site].t < 3 * 864e5;
  const feedsOf = async (site: string) => {
    if (fresh(site)) return feeds[site].urls;
    const tried: string[] = [...((G.FEEDS as Record<string, string[]>)[site] ?? [])];
    const hosts = G.siteHosts(site);
    let host = hosts[0];
    for (const h of hosts.slice(0, 2)) {   // (the bare address, then www.: the first that answers is the site's)
      try { const p = await get(`https://${h}/`); tried.push(...G.feedLinks(p.text, p.url)); host = new URL(p.url).hostname; break; } catch { /* no such page */ }
    }
    try { const p = await get(`https://sport.${site}/`, false); tried.push(...G.feedLinks(p.text, p.url)); } catch { /* none */ }
    // the sitemaps robots.txt names, and the usual ones: a news sitemap (the last two days, with headlines) or, in an
    // index of sitemaps, the news and this month's
    const maps: string[] = [];
    try { maps.push(...G.robotsSitemaps((await get(`https://${host}/robots.txt`)).text).slice(0, 4)); } catch { /* none */ }
    maps.push(`https://${host}/sitemap.xml`, `https://${host}/sitemap_index.xml`);
    const urls: string[] = [];
    const tryUrl = async (u: string) => {
      const t = (await get(u)).text;
      const kids = G.sitemapChildren(t);
      if (kids.length) { for (const k of G.pickChildren(kids)) { try { const c = (await get(k)).text; if (G.sitemapItems(c, 1).length) { urls.push(k); kept.set(k, c); } } catch { /* skip */ } } return; }
      if (G.feedItems(t).length || G.sitemapItems(t, 1).length) { urls.push(u); kept.set(u, t); }
    };
    for (const u of [...new Set([...tried, ...maps, ...G.feedGuesses(site)])].slice(0, 18)) {
      if (urls.length >= 4 || Date.now() - started > 60000 || READ > 8_000_000) break;
      try { await tryUrl(u); } catch { /* not a feed */ }
    }
    feeds[site] = { urls, t: Date.now() };
    return urls;
  };
  let done = 0, looked = 0;
  // (the outlets with the most articles waiting first)
  for (const site of [...bySite.keys()].sort((a, b) => bySite.get(b)!.length - bySite.get(a)!.length)) {
    if (done >= maxSites || Date.now() - started > 90000 || READ > 10_000_000) break;
    if (!fresh(site)) { if (looked >= 3) continue; looked++; }
    done++;
    const urls = await feedsOf(site);
    const items: any[] = [];
    for (const u of urls) { try { const t = kept.get(u) ?? (await get(u)).text; items.push(...G.feedItems(t), ...G.sitemapItems(t).filter(it => !it.title)); } catch (e) { if (out.errors.length < 8) out.errors.push(`${u}: ${(e as Error).message}`); } }
    out.feeds[site] = items.length;
    kept.clear();
    const prepared = G.prepItems(items);
    for (const r of bySite.get(site)!) {
      const url = prepared.length ? G.matchPrepared(prepared, r.title) : null;
      if (url) await save(r, url);
      else { out.notFound++; fails[r.aid] = { n: (fails[r.aid]?.n ?? 0) + 1, t: Date.now() }; }
    }
  }
  out.sitesLeft = Math.max(0, bySite.size - done);
  out.readMB = Math.round(READ / 1e5) / 10;
  for (const [a, f] of Object.entries(fails)) if (Date.now() - f.t > 14 * 864e5) delete fails[a];
  if (!dry) await rpc('news_state_set', { p_k: 'links', p_v: { feeds, fails } }).catch(e => out.errors.push(String(e.message)));
  out.seconds = Math.round((Date.now() - started) / 100) / 10;
  if (!dry && (out.resolved || out.errors.length)) await rpc('news_log', { details: { links: out } }).catch(() => {});
  return Response.json(out);
});
