// news-age: keeps old articles from passing for new ones. Google News sometimes shows an article from weeks or years ago
// with a new date. Each article not checked yet (newest first) is opened through the site's /extract, which gives the
// date the page says it was published (page_at). When that is before the date we have by
//   more than 30 days   the article is moved to news_removed, with the reason the admins see in „Премахнати статии“
//                       (and can bring back: an article with a page_at is not checked again)
//   more than 7 days    it takes the page's own date (published_at), so it stands among the news of that day
//                       (less than that is often a page made ahead of a match and filled in later)
// A page that didn't open or gave no date is tried again after 20 minutes, then 1, 6, 24 and 72 hours (age_tries,
// age_next_at): Google often refuses the address behind its link ("429") and gives it a little later. Only the site
// itself is asked (direct=1), no relays.
// Called by pg_cron every 10 minutes (news-removed-setup.sql).
// Body (JSON, all optional): { n: 20 (articles per run, at most 60), dry }
const SB_URL = Deno.env.get('SUPABASE_URL') ?? '';
const SECRET = (() => { try { return JSON.parse(Deno.env.get('SUPABASE_SECRET_KEYS') ?? '{}').default; } catch { return undefined; } })();
const SB_KEY = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') || SECRET || '';
const AUTH: Record<string, string> = SB_KEY.startsWith('sb_secret_') ? { apikey: SB_KEY } : { apikey: SB_KEY, Authorization: `Bearer ${SB_KEY}` };
const SITE = 'https://refvideos.pages.dev';
const OLD_DAYS = 30, REDATE_DAYS = 7;
const RETRY_HOURS = [0.3, 1, 6, 24, 72];

async function rest(path: string, init: RequestInit = {}) {
  const r = await fetch(`${SB_URL}/rest/v1/${path}`, { ...init, headers: { ...AUTH, 'Content-Type': 'application/json', ...(init.headers ?? {}) } });
  const text = await r.text();
  if (!r.ok) throw new Error(`${path.split('?')[0]} → ${r.status} ${text.slice(0, 200)}`);
  return text ? JSON.parse(text) : null;
}
const rpc = (fn: string, args: unknown) => rest(`rpc/${fn}`, { method: 'POST', body: JSON.stringify(args) });

Deno.serve(async (req) => {
  const started = Date.now();
  const key = req.headers.get('x-sync-key') ?? '';
  if (!key || !(await rpc('football_sync_key_ok', { k: key }).catch(() => false)))
    return Response.json({ ok: false, error: 'forbidden' }, { status: 403 });
  const body = await req.json().catch(() => ({}));
  const n = Math.max(1, Math.min(Number(body.n) || 20, 60)), dry = !!body.dry;
  const out: Record<string, any> = { ok: true, dry, checked: 0, dated: 0, failed: 0, removed: [] as string[], redated: [] as string[] };
  const rows: any[] = await rest(`news_articles?select=aid,link,title,src,kind,published_at,age_tries&or=(age_checked_at.is.null,age_next_at.lte.${new Date().toISOString()})&order=age_checked_at.asc.nullsfirst,published_at.desc&limit=${n}`);
  let i = 0;
  const work = async () => {
    while (i < rows.length && Date.now() - started < 120000) {
      const r = rows[i++];
      let page: string | null = null, ok = false;
      const tries = Number(r.age_tries) || 0;
      try {
        const u = `${SITE}/extract?direct=1&url=${encodeURIComponent(r.link)}&title=${encodeURIComponent(r.title || '')}&src=${encodeURIComponent(r.src || '')}`;
        const j: any = await (await fetch(u, { signal: AbortSignal.timeout(30000) })).json();
        ok = !!j.ok; page = j.ok && j.published ? j.published : null;
      } catch { /* not opened */ }
      out.checked++; if (!ok) out.failed++; if (page) out.dated++;
      if (dry) continue;
      const days = page ? (Date.parse(r.published_at) - Date.parse(page)) / 864e5 : 0;
      const line = page ? `${r.src}: ${String(r.title).slice(0, 80)} (${page.slice(0, 10)})` : '';
      const redate = page && r.kind === 'ref' && days > REDATE_DAYS && days <= OLD_DAYS;
      // (only the news feed's articles are worth another try: a match's own coverage stands under its match)
      const wait = !page && r.kind === 'ref' ? RETRY_HOURS[tries] : undefined;
      await rest(`news_articles?aid=eq.${encodeURIComponent(r.aid)}`, { method: 'PATCH', headers: { Prefer: 'return=minimal' },
        body: JSON.stringify({ page_at: page, age_checked_at: new Date().toISOString(), age_tries: tries + 1,
          age_next_at: wait ? new Date(Date.now() + wait * 3600e3).toISOString() : null, ...(redate ? { published_at: page } : {}) }) });
      if (redate) out.redated.push(line);
      if (days > OLD_DAYS) {
        out.removed.push(line);
        await rpc('news_remove_auto', { p_aids: [r.aid], p_reason: 'Стара статия от ' + page!.slice(0, 10).split('-').reverse().join('.') });
      }
    }
  };
  await Promise.all([work(), work(), work(), work()]);
  if (!dry && (out.removed.length || out.redated.length)) await rpc('news_log', { details: { age: out } }).catch(() => {});
  out.seconds = Math.round((Date.now() - started) / 100) / 10;
  return Response.json(out);
});
