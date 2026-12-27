// Cloudflare Pages "advanced mode" worker for eRefBG.
//
//   /feed?url=...                 Google News / Bing News RSS relay (only those hosts).
//   /extract?url=...&title=&src=  Opens a news article and returns, as JSON only, the videos embedded in it,
//                                 the match minutes the text mentions (with their sentences), the events it places in a half without a minute (halves), its preview photo (image) and what was tried (diag).
//   /logo?u=...                   a team crest from mr-bit.bg or bgclubs.eu, served from this site's own address and
//                                 cached for 30 days (blockers, rate limits).
//   /config.json                  Supabase URL + key from the Pages environment variables
//                                 SUPABASE_URL and SUPABASE_ANON_KEY (public by design; data is protected by RLS).
//   POST /drive/list {url}        the videos in a Google Drive folder shared "anyone with the link" (approved
//                                 members only), including its subfolders, so a whole folder can be added at once.
//   /clip/<file>?token=...       an uploaded clip through the member's signed link, kept by the browser and by Cloudflare
//   /drive/video?id=...           a Google Drive clip of the site's own videos, streamed (with seeking) to the page's
//                                 own player: Google gives the file to a server but refuses it to another site's page.
//   /ebfu/clip?u=...&a=...&b=...  one moment of a club's full-match recording, as a small MP4 of its own (Кадри)
//   POST /ebfu/photo              the member's own profile photo in ebfu.net
//   POST /ebfu/main               the member's coming matches and the referees' team in each
//   POST /ebfu/history, /ebfu/doc  the member's own matches (ebfu.net's История) and their reports, read with their session
//   POST /ebfu/login, /ebfu/week   ebfu.net with the member's OWN account (approved members only):
//                                 log in once, then map the video archive. Passwords are never stored or logged;
//                                 the ebfu.net session goes back to the member's browser only.
//   everything else               the static site.

const FEED_HOSTS = ['news.google.com', 'www.bing.com', 'bing.com'];
const FEED_CACHE_SECONDS = 900;
const EXTRACT_VERSION = 10;  // bump to ignore results cached by older versions (10: the page's own publishing date; 6: the article's photo; 7: Bing on the outlet's site by its name; 8: no reading times as minutes; 9: each minute's sentences, the halves)
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0 Safari/537.36';
const BROWSER_HEADERS = { 'User-Agent': UA, 'Accept-Language': 'bg-BG,bg;q=0.9,en;q=0.6' };
// Google shows a cookie-consent page to EU servers unless consent cookies are present
const GOOGLE_COOKIES = 'CONSENT=YES+cb.20240101-00-p0.bg+FX+000; SOCS=CAESHAgBEhJnd3NfMjAyNDAxMDEtMF9SQzIaAmJnIAEaBgiA_LyuBg';

export default {
  // the site is for referees with a profile: every answer asks the search engines to leave it out
  async fetch(request, env, ctx) {
    const r = await route(request, env, ctx);
    if (r.status === 101) return r;
    const out = new Response(r.body, r);
    out.headers.set('X-Robots-Tag', 'noindex, nofollow, noarchive');
    return out;
  },
};
async function route(request, env, ctx) {
  const url = new URL(request.url);
  if (url.pathname === '/feed') return handleFeed(request, url, ctx);
  if (url.pathname === '/extract') return handleExtract(request, url, ctx);
  if (url.pathname === '/selftest') return handleSelftest(url, ctx);
  if (url.pathname === '/logo') return handleLogo(request, url, ctx);
  if (url.pathname === '/ebfu/file') return handleEbfuFile(request, url);
  if (url.pathname === '/ebfu/clip') return handleEbfuClip(request, url, ctx);
  if (url.pathname.startsWith('/ebfu/')) return handleEbfu(request, url, env);
  if (url.pathname === '/drive/list') return handleDrive(request, env);
  if (url.pathname.startsWith('/clip/')) return handleClip(request, url, ctx);
  if (url.pathname === '/drive/video') return handleDriveVideo(request, url, env, ctx);
  if (url.pathname === '/config.json') {
    return json({ supabaseUrl: env.SUPABASE_URL || '', supabaseKey: env.SUPABASE_ANON_KEY || env.SUPABASE_PUBLISHABLE_KEY || '' }, 200, 300);
  }
  if (url.pathname.startsWith('/video/') && url.pathname.endsWith('.mp4')) return handleSiteVideo(request, env);
  return env.ASSETS.fetch(request);
}

/* ---------------- /video/*.mp4: the site's own videos (the sign-in screen's montage) ----------------
   The static files are sent whole whatever part is asked for, and Safari plays a video only from a server that
   answers a Range with that part. */
export async function handleSiteVideo(request, env) {
  const m = /^bytes=(\d*)-(\d*)$/.exec(request.headers.get('Range') || '');
  const up = await env.ASSETS.fetch(new Request(request.url, { method: 'GET' }));
  if (!up.ok || !/^video\//.test(up.headers.get('Content-Type') || '')) return up;
  const h = new Headers({ 'Content-Type': 'video/mp4', 'Accept-Ranges': 'bytes', 'Cache-Control': 'public, max-age=86400', 'X-Content-Type-Options': 'nosniff' });
  if (up.headers.get('ETag')) h.set('ETag', up.headers.get('ETag'));
  const buf = await up.arrayBuffer(), size = buf.byteLength, body = b => request.method === 'HEAD' ? null : b;
  if (!m || (!m[1] && !m[2])) { h.set('Content-Length', String(size)); return new Response(body(buf), { status: 200, headers: h }); }
  const from = m[1] ? Number(m[1]) : Math.max(0, size - Number(m[2])), to = m[1] && m[2] ? Math.min(Number(m[2]), size - 1) : size - 1;
  if (from > to || from >= size) return new Response(null, { status: 416, headers: { 'Content-Range': 'bytes */' + size } });
  h.set('Content-Range', `bytes ${from}-${to}/${size}`); h.set('Content-Length', String(to - from + 1));
  return new Response(body(buf.slice(from, to + 1)), { status: 206, headers: h });
}

/* ---------------- /feed ---------------- */
async function handleFeed(request, url, ctx) {
  if (request.method !== 'GET') return text('Method not allowed', 405);
  let target;
  try { target = new URL(url.searchParams.get('url') || ''); } catch { return text('Missing or invalid ?url=', 400); }
  if (target.protocol !== 'https:' || !FEED_HOSTS.includes(target.hostname)) return text('Host not allowed', 403);

  const cache = typeof caches !== 'undefined' ? caches.default : null;
  const cacheKey = new Request(url.toString(), { method: 'GET' });
  if (cache) { const hit = await cache.match(cacheKey); if (hit) return hit; }

  let upstream;
  try {
    upstream = await fetch(target.toString(), { headers: { ...BROWSER_HEADERS, Accept: 'application/rss+xml, application/xml;q=0.9, */*;q=0.8',
      ...(target.hostname === 'news.google.com' ? { Cookie: GOOGLE_COOKIES } : {}) }, redirect: 'follow' });
  } catch (e) { return text('Upstream fetch failed: ' + e.message, 502); }
  const body = await upstream.text();
  const response = new Response(body, { status: upstream.status, headers: {
    'Content-Type': upstream.headers.get('Content-Type') || 'application/xml; charset=utf-8',
    'Cache-Control': `public, max-age=${FEED_CACHE_SECONDS}`, 'Access-Control-Allow-Origin': '*' } });
  if (cache && upstream.ok && /<(rss|channel|feed)[\s>]/i.test(body)) ctx.waitUntil(cache.put(cacheKey, response.clone()));
  return response;
}

/* ---------------- /logo ----------------
   Team crests from mr-bit.bg (blocked by ad and DNS blockers that filter betting sites) and from bgclubs.eu (the
   Втора лига and Трета лига crests; the site limits how often it is asked): fetched here once, cached for 30 days and
   served from this site's own address. Only raster images from the listed hosts, at most 1 MB. */
const LOGO_HOSTS = ['mr-bit.bg', 'media.bgclubs.eu'];
const LOGO_CACHE_SECONDS = 30 * 86400;
async function handleLogo(request, url, ctx) {
  if (request.method !== 'GET' && request.method !== 'HEAD') return text('Method not allowed', 405);
  let target;
  try { target = new URL(url.searchParams.get('u') || ''); } catch { return text('Missing or invalid ?u=', 400); }
  if (target.protocol !== 'https:' || !LOGO_HOSTS.includes(target.hostname.replace(/^www\./, '')) || !/\.(png|jpe?g|webp|gif)$/i.test(target.pathname))
    return text('Not allowed', 403);
  const cache = typeof caches !== 'undefined' ? caches.default : null;
  const cacheKey = new Request('https://refvideos.pages.dev/logo?u=' + encodeURIComponent(target.origin + target.pathname), { method: 'GET' });
  if (cache) { const hit = await cache.match(cacheKey); if (hit) return hit; }
  let upstream;
  try {
    upstream = await fetch(target.origin + target.pathname, { headers: { 'User-Agent': UA, Accept: 'image/avif,image/webp,image/png,image/*;q=0.8' },
      redirect: 'follow', cf: { cacheTtl: LOGO_CACHE_SECONDS, cacheEverything: true } });
  } catch (e) { return text('Upstream fetch failed: ' + e.message, 502); }
  const type = upstream.headers.get('Content-Type') || '';
  if (!upstream.ok || !/^image\/(png|jpeg|webp|gif)/i.test(type)) return text('Logo not available', 502);
  const body = await upstream.arrayBuffer();
  if (body.byteLength > 1e6) return text('Logo too large', 502);
  const response = new Response(body, { status: 200, headers: { 'Content-Type': type, 'Cache-Control': `public, max-age=${LOGO_CACHE_SECONDS}`,
    'Access-Control-Allow-Origin': '*', 'X-Content-Type-Options': 'nosniff', 'Content-Security-Policy': "default-src 'none'" } });
  if (cache) ctx.waitUntil(cache.put(cacheKey, response.clone()));
  return response;
}

/* ---------------- /extract ---------------- */
async function handleExtract(request, url, ctx) {
  if (request.method !== 'GET') return json({ ok: false, error: 'method not allowed' }, 405);
  let target;
  try { target = new URL(url.searchParams.get('url') || ''); } catch { return json({ ok: false, error: 'invalid url' }, 400); }
  if (!/^https?:$/.test(target.protocol) || isPrivateHost(target.hostname)) return json({ ok: false, error: 'url not allowed' }, 400);
  const hint = { title: (url.searchParams.get('title') || '').slice(0, 300), src: (url.searchParams.get('src') || '').slice(0, 80) };

  const cache = typeof caches !== 'undefined' ? caches.default : null;
  const keyUrl = new URL(url.toString()); keyUrl.searchParams.set('v', String(EXTRACT_VERSION));
  const cacheKey = new Request(keyUrl.toString(), { method: 'GET' });
  if (cache) { const hit = await cache.match(cacheKey); if (hit) return hit; }

  const diag = [];
  let result;
  try {
    let articleUrl = target.toString(), got = null;
    if (target.hostname === 'news.google.com') {
      got = await resolveGoogleNewsPage(target, hint, diag);
      if (!got) throw new Error('could not find the original article behind the Google News link');
      articleUrl = got.url;
    }
    // (direct=1: only the site itself, as the server's check of the articles' dates asks)
    const page = got && got.html ? { html: got.html, finalUrl: got.url } : await fetchArticle(articleUrl, diag, false, url.searchParams.get('direct') === '1');
    if (!page) throw new Error('the news site did not let us open the article');
    result = { ok: true, url: page.finalUrl, ...extractFromHtml(page.html, page.finalUrl), diag };
  } catch (e) {
    result = { ok: false, error: String((e && e.message) || e), diag };
  }
  const response = json(result, 200, result.ok ? 21600 : 900);
  if (cache) ctx.waitUntil(cache.put(cacheKey, response.clone()));
  return response;
}

/* ---------------- /selftest ----------------
   Runs the whole chain on the server and reports each step: Google News feed → resolving two of its
   links → opening those articles and a few sites known to block servers. Cached for 10 minutes. */
const SELFTEST_ARTICLES = [
  'https://sport.blitz.bg/efbet-liga/vizhte-nadupcheniya-krak-na-igracha-na-dunav-pri-situaciyata-vzrivila-futbola-ni_600191.html',
  'https://fakti.bg/sport/1096583-sadiiskata-komisia-prizna-dve-greshki-v-parva-liga-ne-sa-dadeni-dva-cherveni-kartoni',
];
async function handleSelftest(url, ctx) {
  const cache = typeof caches !== 'undefined' ? caches.default : null;
  const cacheKey = new Request(url.origin + '/selftest?v=' + EXTRACT_VERSION + '&w=' + (url.searchParams.get('wait') || ''), { method: 'GET' });
  if (cache && !url.searchParams.has('fresh')) { const hit = await cache.match(cacheKey); if (hit) return hit; }
  const started = Date.now();
  const out = { time: new Date().toISOString(), version: EXTRACT_VERSION, finished: false, seconds: 0,
    googleFeed: 'running', googleLinks: [], googleArticles: [],
    blockedSites: SELFTEST_ARTICLES.map(u => ({ url: u.slice(0, 90), opened: 'running', diag: [] })) };
  // light check only (does the page open, and how): the full video search is what /extract does per article
  const open = async (u, slot) => {
    const page = await fetchArticle(u, slot.diag, true);
    slot.opened = !!page;
    if (page) slot.kb = Math.round(page.size / 1024);
  };
  const googlePart = (async () => {
    let items = [];
    try {
      const r = await fetch('https://news.google.com/rss/search?q=' + encodeURIComponent('съдия efbet Лига') + '&hl=bg&gl=BG&ceid=BG:bg',
        { headers: { ...BROWSER_HEADERS, Cookie: GOOGLE_COOKIES }, signal: AbortSignal.timeout(8000) });
      const xml = await r.text();
      items = [...xml.matchAll(/<item>([\s\S]*?)<\/item>/g)].slice(0, 2).map(m => ({
        title: decodeEntities((m[1].match(/<title>([\s\S]*?)<\/title>/) || [])[1] || ''), link: ((m[1].match(/<link>([\s\S]*?)<\/link>/) || [])[1] || '').trim() }));
      out.googleFeed = { status: r.status, items: (xml.match(/<item>/g) || []).length };
    } catch (e) { out.googleFeed = { error: e.message }; return; }
    await Promise.all(items.map(async it => {
      const cut = it.title.lastIndexOf(' - ');
      const g = { title: (cut > 15 ? it.title.slice(0, cut) : it.title).slice(0, 90), source: cut > 15 ? it.title.slice(cut + 3) : '', resolved: 'running', diag: [] };
      out.googleLinks.push(g);
      try { g.resolved = await resolveGoogleNews(new URL(it.link), { title: g.title, src: g.source }, g.diag); } catch (e) { g.resolved = null; g.diag.push(e.message); }
      if (g.resolved) { const slot = { url: g.resolved.slice(0, 90), opened: 'running', diag: [] }; out.googleArticles.push(slot); await open(g.resolved, slot); }
    }));
  })();
  const sitesPart = Promise.all(SELFTEST_ARTICLES.map((u, i) => open(u, out.blockedSites[i])));
  let timer;
  const limit = Math.min(25000, Math.max(3000, Number(url.searchParams.get('wait')) * 1000 || 8000));   // answer within ~8 s by default
  await Promise.race([Promise.all([googlePart, sitesPart]).then(() => { out.finished = true; }), new Promise(r => { timer = setTimeout(r, limit); })]);
  clearTimeout(timer);
  out.seconds = Math.round((Date.now() - started) / 100) / 10;
  const response = json(out, 200, out.finished ? 600 : 60);
  if (cache) ctx.waitUntil(cache.put(cacheKey, response.clone()));
  return response;
}

function isPrivateHost(h) {
  h = h.toLowerCase();
  return h === 'localhost' || h.endsWith('.local') || h.endsWith('.internal') || /^[\d.]+$/.test(h) || h.includes(':') || h.startsWith('[');
}

// Google News RSS links are encoded article ids. Old ids contain the URL; new ones need Google's decoder call.
// If Google refuses, the same headline is looked up on Bing, which links to the original site directly.
// A Google News link → the article: an old id carries the address; else Google's own decoder (which often answers
// "503" to cloud servers), then the headline on Bing (on the outlet's own site when it is known). → { url } or null
async function resolveGoogleNewsPage(u, hint, diag) {
  const url = await resolveGoogleNews(u, hint, diag);
  return url ? { url } : null;
}
// the outlets Google names without their address (the rest: their name is it, "Blitz.bg", "Arenasport.bg.")
const OUTLET_SITES = { 'БНТ Новини': 'bntnews.bg', 'БНТ': 'bntnews.bg', 'БНР Новини': 'bnr.bg', 'БНР': 'bnr.bg', 'БТА': 'bta.bg', 'ФОКУС': 'focus-news.net',
  'Novsport': 'novsport.com', 'Делник БГ': 'delnik.bg', 'Арена Спорт': 'arenasport.bg', 'Таралеж: Истината има значение': 'taralej.com', 'bTV Спорт': 'btvsport.bg',
  'Тема Спорт': 'temasport.com', 'Утро Русе': 'utroruse.com', 'Пловдив Нюз': 'plovdivnews.bg', 'Пловдив Прес': 'plovdivpress.bg', 'Webcafe': 'webcafe.bg',
  'Евроком': 'eurocom.bg', 'Стандарт нюз': 'standartnews.com', 'Bgonair': 'bgonair.bg', 'KotaSport': 'kotasport.com', 'вестник Струма': 'struma.bg',
  'Вестник СТРУМА – Вестникът на югозападна България': 'struma.bg', 'Vbox7': 'vbox7.com', 'ФАКТИ.БГ': 'fakti.bg', 'Dir.bg': 'dir.bg', 'Gong.bg': 'gong.bg',
  'Sky Sports': 'skysports.com', 'BBC': 'bbc.com', 'ESPN': 'espn.com', 'The Guardian': 'theguardian.com', 'Goal.com': 'goal.com' };
export function outletSite(src) {
  const s = String(src || '').trim();
  if (OUTLET_SITES[s]) return OUTLET_SITES[s];
  const addr = s.toLowerCase().replace(/^https?:\/\//, '').replace(/\/.*$/, '').replace(/^www\./, '').replace(/\.+$/, '');
  return /^[\w-]+(\.[\w-]+)*\.[a-z]{2,}$/.test(addr) ? addr : '';
}
async function resolveGoogleNews(u, hint, diag) {
  const m = u.pathname.match(/\/(?:rss\/)?articles\/([^/?#]+)/);
  if (!m) { diag.push('not a Google News article link'); return null; }
  const id = m[1];
  try {
    const b64 = id.replace(/-/g, '+').replace(/_/g, '/');
    const bin = atob(b64 + '='.repeat((4 - (b64.length % 4)) % 4));
    const found = bin.match(/https?:\/\/[\x21-\x7e]+/);
    if (found && !bin.includes('AU_yqL')) { diag.push('google id decoded'); return found[0]; }
  } catch {}
  try {
    const gh = { ...BROWSER_HEADERS, Cookie: GOOGLE_COOKIES };
    const page = await fetch(`https://news.google.com/rss/articles/${id}?hl=bg&gl=BG&ceid=BG:bg`, { headers: gh, signal: AbortSignal.timeout(10000) });
    const html = await page.text();
    const sg = (html.match(/data-n-a-sg="([^"]+)"/) || [])[1];
    const ts = (html.match(/data-n-a-ts="([^"]+)"/) || [])[1];
    if (sg && ts) {
      const inner = `["garturlreq",[["X","X",["X","X"],null,null,1,1,"US:en",null,1,null,null,null,null,null,0,1],"X","X",1,[1,1,1],1,1,null,0,0,null,0],"${id}",${ts},"${sg}"]`;
      const r = await fetch('https://news.google.com/_/DotsSplashUi/data/batchexecute', {
        method: 'POST', signal: AbortSignal.timeout(10000),
        headers: { ...gh, 'Content-Type': 'application/x-www-form-urlencoded;charset=UTF-8' },
        body: 'f.req=' + encodeURIComponent(JSON.stringify([[['Fbv4je', inner, null, 'generic']]])),
      });
      const txt = await r.text();
      try {
        const decoded = JSON.parse(JSON.parse(txt.split('\n\n')[1])[0][2])[1];
        if (/^https?:\/\//.test(decoded)) { diag.push('google link resolved'); return decoded; }
      } catch {}
      diag.push('google decoder answered ' + r.status + ' without a link');
    } else diag.push('google page ' + page.status + ' without decoder data');
  } catch (e) { diag.push('google error: ' + e.message); }
  return hint.title ? findByTitle(hint.title, hint.src, diag) : null;
}

const words = s => new Set(String(s).toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim().split(' ').filter(w => w.length > 2));
function similarity(a, b) { const A = words(a), B = words(b); let n = 0; for (const w of A) if (B.has(w)) n++; return n ? n / Math.max(A.size, B.size) : 0; }

async function findByTitle(title, src, diag) {
  const site = outletSite(src);
  const queries = [site ? `${title} site:${site}` : null, `"${title}"`].filter(Boolean);
  const bases = ['https://www.bing.com/news/search?format=rss&q=', 'https://www.bing.com/search?format=rss&q='];
  const lookups = queries.flatMap(q => bases.map(base => (async () => {
    const r = await fetch(base + encodeURIComponent(q) + '&setlang=bg&cc=BG', { headers: BROWSER_HEADERS, signal: AbortSignal.timeout(7000) });
    const xml = await r.text();
    for (const it of xml.matchAll(/<item>([\s\S]*?)<\/item>/g)) {
      const t = decodeEntities((it[1].match(/<title>([\s\S]*?)<\/title>/) || [])[1] || '');
      let link = decodeEntities((it[1].match(/<link>([\s\S]*?)<\/link>/) || [])[1] || '').trim(), host = '';
      try { const lu = new URL(link); link = lu.searchParams.get('url') || link; host = new URL(link).hostname; } catch { continue; }
      if (/(^|\.)(bing|google|microsoft|msn)\.com$/.test(host) || (site && !host.endsWith(site))) continue;
      if (similarity(t, title) >= 0.6) return { link, host };
    }
    throw new Error('no match');
  })()));
  const hit = await Promise.any(lookups).catch(() => null);   // all four lookups at once; first match wins
  if (hit) { diag.push('found on Bing: ' + hit.host); return hit.link; }
  diag.push('headline not found on Bing');
  return null;
}

// Some news sites block cloud servers; then the article is read through public relays and a reader
// service (which opens the page like a browser, so videos added by scripts are included). The relays are
// tried at the same time; the first good answer wins and the others are stopped.
// Cloudflare's free plan allows only ~10 ms of computing per request, so pages are read only up to
// MAX_BYTES and a failed answer is never fully decoded.
const MAX_BYTES = 700000;
const BOT_RE = /cf-chl|challenge-platform|Just a moment\.\.\.|Attention Required|captcha|DDoS-Guard|Access denied|enable JavaScript and cookies/i;
const RELAYS = [
  ['allorigins', u => 'https://api.allorigins.win/raw?url=' + encodeURIComponent(u), { 'User-Agent': UA }],
  ['codetabs', u => 'https://api.codetabs.com/v1/proxy/?quest=' + encodeURIComponent(u), { 'User-Agent': UA }],
  ['reader', u => 'https://r.jina.ai/' + u, { 'X-Return-Format': 'html', 'X-Timeout': '15' }],
];
async function tryRoute(name, href, headers, ms, diag, ctrl) {
  ctrl = ctrl || new AbortController();
  const timer = setTimeout(() => ctrl.abort(), ms);
  try {
    const r = await fetch(href, { redirect: 'follow', signal: ctrl.signal, headers });
    const bytes = await readBytes(r, MAX_BYTES);
    const head = new TextDecoder('utf-8').decode(bytes.subarray(0, 30000));
    const wall = bytes.length < 80000 && BOT_RE.test(head);
    if (r.ok && bytes.length > 1500 && !wall) return { bytes, contentType: r.headers.get('content-type') || '', finalUrl: r.url, name };
    diag.push(`article ${name}: HTTP ${r.status}${wall ? ' bot check' : bytes.length <= 1500 ? ' empty' : ''}`);
  } catch (e) {
    if (ctrl.signal.reason !== 'lost') diag.push(`article ${name}: ${ctrl.signal.aborted ? 'timeout' : e.message}`);
  } finally { clearTimeout(timer); }
  return null;
}
async function readBytes(r, max) {
  if (!r.body) return new Uint8Array(0);
  const reader = r.body.getReader(), parts = [];
  let n = 0;
  while (n < max) {
    const { done, value } = await reader.read();
    if (done) break;
    parts.push(value); n += value.length;
  }
  if (n >= max) reader.cancel().catch(() => {});
  const out = new Uint8Array(Math.min(n, max));
  let o = 0;
  for (const p of parts) { if (o >= out.length) break; const take = p.subarray(0, out.length - o); out.set(take, o); o += take.length; }
  return out;
}
async function fetchArticle(articleUrl, diag, probeOnly, direct) {
  let hit = await tryRoute('direct', articleUrl, { ...BROWSER_HEADERS, Accept: 'text/html,application/xhtml+xml' }, 8000, diag);
  if (!hit && !direct) {
    const ctrls = RELAYS.map(() => new AbortController());
    hit = await Promise.any(RELAYS.map(([name, make, headers], i) =>
      tryRoute(name, make(articleUrl), headers, 16000, diag, ctrls[i]).then(r => r || Promise.reject()))).catch(() => null);
    ctrls.forEach(c => { try { c.abort('lost'); } catch {} });   // stop the slower relays
  }
  if (!hit) return null;
  diag.push('article opened (' + hit.name + ')');
  if (probeOnly) return { size: hit.bytes.length };
  return { html: decodeBytes(hit.bytes, hit.contentType), finalUrl: hit.name === 'direct' ? (hit.finalUrl || articleUrl) : articleUrl };
}

function decodeBytes(bytes, contentType) {
  let charset = ((contentType || '').match(/charset=["']?([\w-]+)/i) || [])[1];
  if (!charset) {
    let head = '';
    for (let i = 0; i < Math.min(bytes.length, 4096); i++) head += String.fromCharCode(bytes[i]);
    charset = (head.match(/<meta[^>]+charset=["']?([\w-]+)/i) || [])[1];
  }
  try { return new TextDecoder((charset || 'utf-8').toLowerCase()).decode(bytes); }
  catch { return new TextDecoder('utf-8').decode(bytes); }
}

/* ---------------- HTML → videos + minutes ---------------- */
const AD_HOSTS = /doubleclick|googlesyndication|googleadservices|googletagmanager|adservice|taboola|outbrain|teads|adform|criteo|amazon-adsystem|smartadserver|gemius|adocean|pubmatic|rubiconproject|onesignal|recaptcha|google\.com\/maps|disqus|addthis|sharethis|platform\.twitter\.com\/widgets|facebook\.com\/(?:tr|plugins\/(?:like|share|page|comments|follow))/i;
const VIDEO_HOSTS = /(^|\.)(youtube\.com|youtube-nocookie\.com|youtu\.be|vimeo\.com|dailymotion\.com|dai\.ly|vbox7\.com|streamable\.com|facebook\.com|fb\.watch|twitter\.com|x\.com|instagram\.com|tiktok\.com)$/i;
const PLAYER_HINT = /player|embed|video|vod|stream|media|tv|clip/i;
const baseDomain = h => h.toLowerCase().replace(/^www\./, '').split('.').slice(-2).join('.');

// Only the article's own videos: those in the article body (cut before its "related news" part), the ones the page
// declares as its video (JSON-LD, og:video), and a player elsewhere on the page only when it is titled like the
// article. Players in sidebars, "watch also" widgets, the site's own TV and the preview clips of other articles' cards
// (data-video-preview) are left out: they have nothing to do with the story.
export function extractFromHtml(html, pageUrl) {
  html = String(html).slice(0, MAX_BYTES);
  let pageHost = ''; try { pageHost = new URL(pageUrl).hostname; } catch {}
  const meta = prop => {
    const tag = (html.match(new RegExp(`<meta[^>]+(?:property|name)=["']${prop.replace(/[.:]/g, '\\$&')}["'][^>]*>`, 'i')) || [])[0];
    if (!tag) return '';
    return decodeEntities((tag.match(/content=["']([^"']*)["']/i) || [])[1] || '');
  };
  const title = meta('og:title') || decodeEntities(((html.match(/<title[^>]*>([^<]*)/i) || [])[1] || '').trim());
  const region = trimRelated(articleRegion(html));

  const cands = [];
  const add = (u, how, iframe) => {
    if (!u || cands.length >= 12) return;
    u = decodeEntities(String(u).trim());
    if (u.startsWith('//')) u = 'https:' + u;
    let p;
    try { p = new URL(u, pageUrl); } catch { return; }
    if (!/^https?:$/.test(p.protocol) || AD_HOSTS.test(p.href)) return;
    let kind = 'host';
    if (/\.(mp4|webm|m3u8|mov)(\?|$)/i.test(p.pathname)) kind = 'file';
    else if (!VIDEO_HOSTS.test(p.hostname)) {
      // a site's own video player inside the article (e.g. a TV or club player)
      if (!(iframe && (baseDomain(p.hostname) === baseDomain(pageHost) || PLAYER_HINT.test(p.hostname + p.pathname))) && how !== 'ld' && how !== 'meta') return;
      kind = 'player';
    }
    if (/(^|\.)facebook\.com$/i.test(p.hostname) && !/\/videos\/|\/watch|\/reel\/|\/share\/v\/|plugins\/video\.php/.test(p.href)) return;
    if (/(^|\.)(twitter|x)\.com$/i.test(p.hostname) && !/\/status\/\d+/.test(p.pathname)) return;
    if (/(^|\.)instagram\.com$/i.test(p.hostname) && !/\/(p|reel|tv)\/[\w-]+/.test(p.pathname)) return;
    if (/(^|\.)tiktok\.com$/i.test(p.hostname) && !/\/video\/\d+|\/embed\//.test(p.pathname)) return;
    if (!cands.some(c => c.url === p.href)) cands.push({ url: p.href, how, kind });
  };
  // keep(i): whether the match at i counts (outside the article: only a player titled like the article)
  const scanEmbeds = (src, how, keep = () => true) => {
    const put = (u, h, iframe, i) => { if (keep(i)) add(u, h, iframe); };
    for (const m of src.matchAll(/<iframe\b[^>]*?\s(?:data-src|data-lazy-src|data-original|data-url|src)=["']([^"']+)["']/gi)) put(m[1], how, true, m.index);
    for (const m of src.matchAll(/<(?:video|source)\b[^>]*?\s(?:data-src|src)=["']([^"']+)["']/gi)) put(m[1], how, false, m.index);
    for (const m of src.matchAll(/(?:videoid|data-video-?id|data-youtube-?id|data-yt-?id|data-ytid|data-embed-id)=["']([\w-]{11})["']/gi)) put('https://www.youtube.com/watch?v=' + m[1], how, false, m.index);
    for (const m of src.matchAll(/(?:https?:)?\/\/(?:www\.|m\.)?(?:youtube(?:-nocookie)?\.com\/(?:watch\?v=|embed\/|shorts\/|live\/|v\/)|youtu\.be\/)[\w-]{11}/gi)) put(m[0], how, false, m.index);
    for (const m of src.matchAll(/https?:\/\/(?:www\.)?(?:twitter|x)\.com\/\w+\/status\/\d+/gi)) put(m[0], how, false, m.index);
    for (const m of src.matchAll(/https?:\/\/(?:www\.|m\.)?(?:facebook\.com\/(?:[^"'\s<>]+\/videos\/[^"'\s<>]+|watch\/?\?v=\d+|reel\/\d+|share\/v\/[\w-]+)|fb\.watch\/[\w-]+)/gi)) put(m[0], how, false, m.index);
    for (const m of src.matchAll(/https?:\/\/(?:www\.)?instagram\.com\/(?:p|reel|tv)\/[\w-]+/gi)) put(m[0], how, false, m.index);
    for (const m of src.matchAll(/https?:\/\/(?:www\.)?tiktok\.com\/@[\w.-]+\/video\/\d+/gi)) put(m[0], how, false, m.index);
    for (const m of src.matchAll(/https?:\/\/(?:www\.)?vbox7\.com\/(?:play:\w+|emb\/external\.php\?vid=\w+)/gi)) put(m[0], how, false, m.index);
    for (const m of src.matchAll(/https?:\/\/(?:www\.)?(?:vimeo\.com\/\d{6,}|player\.vimeo\.com\/video\/\d{6,}|dailymotion\.com\/(?:video|embed\/video)\/\w+|dai\.ly\/\w+|streamable\.com\/(?:e\/)?\w+)/gi)) put(m[0], how, false, m.index);
  };

  // 1. structured data and page-level video tags describe the article's own video
  for (const m of html.matchAll(/<script[^>]+application\/ld\+json[^>]*>([\s\S]*?)<\/script>/gi)) {
    try { walk(JSON.parse(m[1].trim()), o => { if (/VideoObject/i.test(String(o['@type'] || ''))) { add(o.embedUrl, 'ld'); add(o.contentUrl, 'ld'); } }); } catch {}
  }
  ['og:video:secure_url', 'og:video:url', 'og:video', 'twitter:player:stream', 'twitter:player'].forEach(p => add(meta(p), 'meta'));
  // 2. players and links inside the article body
  scanEmbeds(region, 'article');
  // 3. nothing in the body: a player elsewhere on the page counts only when its own title is the article's
  //    (dsport.bg puts the article's video above the text: <iframe id="video.frame" title="<the headline>">)
  if (!cands.length) {
    const page = stripBlocks(html.slice(0, 400000), ['aside', 'footer', 'nav']);
    scanEmbeds(page, 'page', i => titledLike(page, i, title));
  }

  const text = htmlToText(region.slice(0, 150000)).slice(0, 100000);
  return { title: title.slice(0, 300), videos: cands.slice(0, 10), minutes: findMinutes(text), halves: findHalves(text), image: articleImage(html, pageUrl, meta, region),
    published: pageDate(html, pageUrl, meta) };
}

// when the article was first published, as the page itself says (an old article Google News shows with a new date):
// the meta tags, the JSON-LD datePublished, the first <time datetime> in an <article>, else a date in its address
export function pageDate(html, pageUrl, meta) {
  const ok = v => { const t = Date.parse(v); return Number.isFinite(t) && t > Date.UTC(2000, 0, 1) && t < Date.now() + 2 * 864e5 ? new Date(t).toISOString() : null; };
  for (const p of ['article:published_time', 'og:published_time', 'datePublished', 'pubdate', 'publishdate', 'date', 'DC.date.issued', 'sailthru.date', 'parsely-pub-date']) { const v = ok(meta(p)); if (v) return v; }
  const ld = String(html).match(/"datePublished"\s*:\s*"([^"]{8,40})"/); if (ld && ok(ld[1])) return ok(ld[1]);
  const ip = String(html).match(/itemprop=["']datePublished["'][^>]*(?:content|datetime)=["']([^"']{8,40})["']/i) || String(html).match(/(?:content|datetime)=["']([^"']{8,40})["'][^>]*itemprop=["']datePublished["']/i);
  if (ip && ok(ip[1])) return ok(ip[1]);
  const art = String(html).match(/<article[\s\S]{0,20000}?<time[^>]+datetime=["']([^"']{8,40})["']/i); if (art && ok(art[1])) return ok(art[1]);
  const u = String(pageUrl).match(/\/(20\d\d)[\/-](0[1-9]|1[0-2])[\/-]([0-3]\d)(?:[\/-]|$)/); if (u) return ok(`${u[1]}-${u[2]}-${u[3]}T12:00:00Z`);
  return null;
}

// The article's photo: the one it gives for sharing (og:image, twitter:image), else its structured data's, else the first
// sizeable picture in its text. Not a site's logo or stand-in picture ("logo", "default", "placeholder", "no-image"…),
// not an icon, not an SVG.
const NOT_PHOTO = /logo|favicon|sprite|placeholder|no[-_]?(?:image|photo|img)|default[-_]?(?:image|img|share|og|thumb|cover)?\.|blank\.|spacer|pixel\.|avatar|icon[-_.]|\.svg(?:\?|$)|\/emoji\//i;
export function articleImage(html, pageUrl, meta, region) {
  const ok = u => {
    if (!u) return '';
    u = decodeEntities(String(u).trim());
    if (u.startsWith('//')) u = 'https:' + u;
    let p; try { p = new URL(u, pageUrl); } catch { return ''; }
    if (!/^https?:$/.test(p.protocol) || NOT_PHOTO.test(p.pathname + p.search) || AD_HOSTS.test(p.href) || isPrivateHost(p.hostname)) return '';
    return p.href.slice(0, 600);
  };
  const w = Number(meta('og:image:width')) || 0;
  for (const prop of ['og:image:secure_url', 'og:image', 'og:image:url', 'twitter:image', 'twitter:image:src']) {
    const u = ok(meta(prop));
    if (u && !(w && w < 200)) return u;
  }
  let ld = '';
  for (const m of html.matchAll(/<script[^>]+application\/ld\+json[^>]*>([\s\S]*?)<\/script>/gi)) {
    try {
      walk(JSON.parse(m[1].trim()), o => {
        if (ld || !/Article|NewsArticle|BlogPosting|WebPage/i.test(String(o['@type'] || ''))) return;
        const im = Array.isArray(o.image) ? o.image[0] : o.image;
        ld = ok(typeof im === 'string' ? im : im && (im.url || im.contentUrl));
      });
    } catch {}
    if (ld) return ld;
  }
  const rel = (html.match(/<link[^>]+rel=["']image_src["'][^>]*>/i) || [])[0];
  const ru = rel && ok((rel.match(/href=["']([^"']+)["']/i) || [])[1]);
  if (ru) return ru;
  for (const m of String(region || '').matchAll(/<img\b[^>]*>/gi)) {
    const tag = m[0], src = (tag.match(/\s(?:data-src|data-lazy-src|data-original|src)=["']([^"']+)["']/i) || [])[1];
    const width = Number((tag.match(/\swidth=["']?(\d+)/i) || [])[1]) || 0;
    if (width && width < 300) continue;
    const u = ok(src);
    if (u && /\.(?:jpe?g|png|webp|avif)(?:\?|$)/i.test(u)) return u;
  }
  return '';
}

function walk(o, fn) {
  if (!o || typeof o !== 'object') return;
  if (Array.isArray(o)) { o.forEach(x => walk(x, fn)); return; }
  fn(o);
  Object.values(o).forEach(v => walk(v, fn));
}

function stripBlocks(h, tags) {
  return h.replace(new RegExp(`<(${tags.join('|')})\\b[\\s\\S]*?<\\/\\1>`, 'gi'), ' ');
}

// the attributes of the tag around position i: does its title (or aria-label, data-title, alt) read like the headline?
function titledLike(h, i, title) {
  const a = h.lastIndexOf('<', i), b = h.indexOf('>', i);
  if (a < 0 || b < 0 || i - a > 3000) return false;
  const tag = h.slice(a, b + 1);
  const t = (tag.match(/\s(?:title|aria-label|data-title|alt)=["']([^"']{8,})["']/i) || [])[1];
  return !!t && similarity(decodeEntities(t), title) >= 0.5;
}
// the article body ends where its "related news" / "read also" / comments part begins
const RELATED_RE = /<(?:div|section|ul|aside|h\d)[^>]+(?:class|id)=["'][^"']*(?:related|recommend|read-?also|also-?read|more-?news|more-?articles|similar|popular|most-?read|latest-?news|other-?news|comments?-|disqus|taboola|outbrain)[^"']*["']|>\s*(?:Още по темата|Свързани новини|Свързани статии|Прочетете още|Прочети още|Още от категорията|Най-четени|Последни новини|Още новини|Related (?:articles|stories|news)|More (?:from|stories|on this))\s*</i;
function trimRelated(region) {
  const re = new RegExp(RELATED_RE.source, 'gi');
  for (const m of region.matchAll(re)) if (htmlToText(region.slice(0, m.index)).length >= 400) return region.slice(0, m.index);
  return region;
}
function articleRegion(html) {
  const blocks = [...html.matchAll(/<article\b[\s\S]*?<\/article>/gi)].map(m => m[0]).sort((a, b) => b.length - a.length);
  if (blocks.length && blocks[0].length > 300) return blocks[0];
  const m = html.match(/<(?:div|section)[^>]+(?:class|id)=["'][^"']*(?:article[-_]?(?:body|content|text|inner)|entry-content|post-content|post-body|news-(?:body|content|text|details)|story-body|content-body|text-content|single-content|article-details|newsText|news_text)[^"']*["'][^>]*>/i);
  if (m) return html.slice(m.index, m.index + 100000);
  const b = html.search(/<body/i);
  return b >= 0 ? html.slice(b) : html;
}

function htmlToText(h) {
  return decodeEntities(stripBlocks(h, ['script', 'style', 'noscript', 'svg', 'template', 'nav', 'footer', 'aside'])
    .replace(/<(br|\/p|\/div|\/li|\/h\d|\/tr)[^>]*>/gi, '\n')
    .replace(/<[^>]+>/g, ' '))
    .replace(/[ \t ]+/g, ' ').replace(/\s*\n\s*/g, '\n').trim();
}

function decodeEntities(s) {
  return String(s)
    .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n)))
    .replace(/&#x([\da-f]+);/gi, (_, n) => String.fromCodePoint(parseInt(n, 16)))
    .replace(/&nbsp;/g, ' ').replace(/&quot;/g, '"').replace(/&#39;|&apos;/g, "'")
    .replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&laquo;/g, '«').replace(/&raquo;/g, '»')
    .replace(/&ndash;/g, '–').replace(/&mdash;/g, '—').replace(/&bdquo;/g, '„').replace(/&ldquo;/g, '“')
    .replace(/&amp;/g, '&');
}

// "в 67-ата минута", "67-а минута", "23-тата минута", "90+3-ата мин.", "минута 54", "67'", "67th minute" → minute + a short
// snippet + what happened, and for reading the event: the sentence, the one before it, and the minute's own part of it
const MIN_RE = /(?<![\p{L}\p{N}])(\d{1,3})(?:\s*\+\s*(\d{1,2}))?(?:\s*-?\s*(?:вата|рата|мата|тата|ата|ият|ия|та|ва|ра|ма|ми|ри|ви|ти|и|а|st|nd|rd|th))?\s+(?:минута(?![\p{L}])|мин\.?(?![\p{L}])|minutes?(?![\p{L}])|min\.?(?![\p{L}]))|(?<![\p{L}])минута\s+(\d{1,3})(?:\s*\+\s*(\d{1,2}))?(?![\p{N}])|(?<![\p{L}\p{N}])(\d{1,3})(?:\s*\+\s*(\d{1,2}))?\s?['’′](?![\p{L}\p{N}])/giu;
const MIN_TAGS = [
  ['penalty', /дузп|наказател\p{L}* удар|бялата точка|единадесетметров|penalty|spot-kick/iu], ['red', /червен\p{L}* картон|изгон|отстранен|втори жълт|red card|sent off/iu],
  ['yellow', /жълт\p{L}* картон|yellow card|booked/iu], ['offside', /засад|офсайд|offside/iu],
  ['var', /(?<![\p{L}])(?:вар|var)(?![\p{L}])|видеоповтор|видео\s?рефер|монитора/iu],
  ['goal', /(?<![\p{L}])(?:гол|гола|голът|голове|попадение\p{L}*|изравни\p{L}*|откри резултата|вкара\p{L}*|отбеляза\p{L}*|бележи|реализира\p{L}*|удвои\p{L}*|утрои\p{L}*|намали\p{L}*|поведе|поведоха|разписа\p{L}*|пречупи\p{L}*|goal|scored|scores|equali[sz]ed)(?![\p{L}])|(?:във|в)\s+(?:вратата|мрежата)|даде\s+аванс|изведе\s+(?:\p{L}+\s+)?напред/iu],
  ['og', /автогол|собствен\p{L}* врата|own goal/iu], ['miss', /(?:пропус|изпус|спаси|спасена|отрази)\p{L}*\s+(?:\p{L}+\s+)?дузп|дузп\p{L}*\s+(?:в\s+)?(?:гредата|напречната|аут)|missed (?:a |the )?penalty|penalty (?:was )?saved/iu],
  ['void', /отмен\p{L}*\s+(?:\p{L}+\s+)?(?:гол|попадение|дузп)|(?:гол|попадение)\p{L}*\s+(?:\p{L}+\s+)?(?:е\s+|беше\s+|бе\s+)?отмен|disallowed|ruled out/iu],
  ['foul', /фаул|нарушение|събори|спъна|foul/iu],
];
// where the sentence before the one starting at sS ends (its full stop and the spaces after it left out)
function prevEnd(text, sS) { let q = sS; while (q > 0 && /[\s.!?]/.test(text[q - 1])) q--; return q; }
// a stretch of the text, at most `max` characters, around [a, b) when it is longer, cut at words
function around(text, s, e, a, b, max) {
  let x = s, y = e;
  if (y - x > max) { const room = max - (b - a); x = Math.max(s, a - Math.ceil(room * 0.6)); y = Math.min(e, x + max); x = Math.max(s, y - max); }
  let out = text.slice(x, y);
  if (x > s) out = out.replace(/^\S*\s/, '');
  if (y < e) out = out.replace(/\s\S*$/, '');
  return out.replace(/\s+/g, ' ').trim();
}
export function findMinutes(text) {
  const hits = [];
  for (const m of text.matchAll(MIN_RE)) {
    // (not an article's reading time: "Чете се за: 2 мин.", "4 мин. четене")
    if (/(?:чете\s+се(?:\s+за)?|време\s+за\s+четене|reading\s+time)\s*:?\s*(?:\d{1,2}\s*:\s*)?$/iu.test(text.slice(Math.max(0, m.index - 30), m.index))
      || /^\s*(?:за\s+)?четене/iu.test(text.slice(m.index + m[0].length, m.index + m[0].length + 14))) continue;
    const min = Number(m[1] || m[3] || m[5]), plus = Number(m[2] || m[4] || m[6] || 0);
    if (min && min <= 130 && plus <= 20) hits.push({ min, plus, start: m.index, end: m.index + m[0].length, raw: m[0].trim() });
    if (hits.length >= 60) break;
  }
  const sentenceStart = i => { let p = i; while (p > 0 && !/[.!?\n]/.test(text[p - 1])) p--; return p; };
  const sentenceEnd = i => { const n = text.slice(i).search(/[.!?\n]/); return n < 0 ? text.length : i + n; };
  const out = new Map();
  hits.forEach((h, i) => {
    const key = h.min + '+' + h.plus;
    if (out.has(key) || out.size >= 20) return;
    const sS = sentenceStart(h.start), sE = sentenceEnd(h.end);
    // tags come from this minute's own part of the sentence; two minutes in one sentence split at the last comma between them
    const prev = hits[i - 1], next = hits[i + 1];
    let segS = sS, segE = sE;
    if (prev && prev.end > sS) { const gap = text.slice(prev.end, h.start), c = Math.max(gap.lastIndexOf(','), gap.lastIndexOf(';')); segS = c >= 0 ? prev.end + c + 1 : prev.end; }
    if (next && next.start < sE) { const gap = text.slice(h.end, next.start), c = Math.max(gap.lastIndexOf(','), gap.lastIndexOf(';')); segE = c >= 0 ? h.end + c : next.start; }
    const seg = text.slice(segS, segE);
    const before = text.slice(sS, h.start).split(/\s+/).filter(Boolean).slice(-6).join(' ');
    const after = text.slice(h.end, sE).split(/\s+/).filter(Boolean).slice(0, 7).join(' ');
    const ctx = (before + ' ' + h.raw + ' ' + after).replace(/\s+/g, ' ').trim().slice(0, 140);
    // for reading who and what: the whole sentence, the minute's own part of it, the sentence before ("… Пимента. В
    // 78-ата минута той …")
    const pE = prevEnd(text, sS), pS = pE > 0 ? sentenceStart(pE - 1) : pE;
    const sent = around(text, sS, sE, h.start, h.end, 260), segT = around(text, segS, segE, h.start, h.end, 200);
    const prevT = pS < pE ? around(text, pS, pE, pE, pE, 180) : '';
    out.set(key, { m: h.min, plus: h.plus, ctx, tags: MIN_TAGS.filter(([, re]) => re.test(seg)).map(([k]) => k),
      sent, ...(segT && segT !== sent ? { seg: segT } : {}), ...(prevT ? { prev: prevT } : {}) });
  });
  return [...out.values()].sort((a, b) => a.m - b.m || a.plus - b.plus);
}
// "в началото на второто полувреме", "преди почивката", "в края на мача", "in the first half": an event the article places
// in a half without its minute — only where the sentence says what happened (a goal, a card, a penalty, VAR…) and gives
// no minute. early / late: where in the half
const HALF_RE = [
  [1, /(?<![\p{L}])(?:първо(?:то)?|1-?во(?:то)?)\s+полувреме|първа(?:та)?\s+част|преди\s+почивката|до\s+почивката|first\s+half|before\s+(?:the\s+)?(?:break|half-?time)/iu],
  [2, /(?<![\p{L}])(?:второ(?:то)?|2-?ро(?:то)?)\s+полувреме|втора(?:та)?\s+част|след\s+почивката|в\s+края\s+на\s+(?:мача|срещата|двубоя)|second\s+half|after\s+(?:the\s+)?(?:break|half-?time)|late\s+on/iu],
];
export function findHalves(text) {
  const out = [], seen = new Set();
  const sentenceStart = i => { let p = i; while (p > 0 && !/[.!?\n]/.test(text[p - 1])) p--; return p; };
  const sentenceEnd = i => { const n = text.slice(i).search(/[.!?\n]/); return n < 0 ? text.length : i + n; };
  for (const [half, re] of HALF_RE) {
    for (const m of text.matchAll(new RegExp(re.source, 'giu'))) {
      if (out.length >= 8) break;
      const sS = sentenceStart(m.index), sE = sentenceEnd(m.index + m[0].length), sentAll = text.slice(sS, sE);
      if (seen.has(sS)) continue;
      MIN_RE.lastIndex = 0;
      if (new RegExp(MIN_RE.source, 'iu').test(sentAll)) continue;   // (a minute is there: the minute says more)
      const tags = MIN_TAGS.filter(([k, r]) => k !== 'foul' && r.test(sentAll)).map(([k]) => k);
      if (!tags.length) continue;                                     // ("първото полувреме беше равностойно": not an event)
      seen.add(sS);
      const near = text.slice(Math.max(sS, m.index - 30), m.index + m[0].length).toLowerCase();
      const where = /началото|начало|beginning|start|early/.test(near) ? 'early' : /края|край|преди почивката|добавено|late|end|before/.test(near) ? 'late' : '';
      const pE = prevEnd(text, sS), pS = pE > 0 ? sentenceStart(pE - 1) : pE, prev = pS < pE ? around(text, pS, pE, pE, pE, 180) : '';
      out.push({ half, where, tags, ctx: around(text, sS, sE, m.index, m.index + m[0].length, 140), sent: around(text, sS, sE, m.index, m.index + m[0].length, 260),
        ...(prev ? { prev } : {}) });
    }
  }
  return out;
}

/* ---------------- ebfu.net (each member's own account) ----------------
   Only members the site admin approved can use this, so the site can't be used to guess referees' passwords.
   Login: the ebfu.net login form is filled with the member's username/password exactly like a browser would.
   The resulting ebfu.net session is returned to the member's browser; nothing is stored here.
   Explore: walks start page → Видеоархив → a league round → one match video and reports how the pages are
   built (links, forms, buttons, players), so the automatic match + minute search can be built on it.
   Calendar/history pages are never opened or reported. */
const SB_URL = 'https://zinuspouctowujhocevy.supabase.co';
const SB_KEY = 'sb_publishable_sElFdQnVmyqIZMRqBV5dAg_VrstG7T8';
const EBFU_BASE = 'https://ebfu.net/';
// Видеоархив: the menu of every competition's rounds (videoArchive.php); choosing a round (a form post, kept in the PHP
// session) opens that round's page (videoShowChampWeek.php), which sends a visitor with no round chosen back to the
// login page — so that page is not a test of being logged in
// ebfu.net lays its pages out for the window width sent with the login: this is the width whose round pages were read
// and checked (a card per match: day, time, teams, score, videos); other layouts are read from the videos' titles
const EBFU_WIDTH = '580';
const EBFU_ARCHIVE = 'https://ebfu.net/interfaceReferees/videoArchive.php';
const EBFU_WEEK = 'https://ebfu.net/interfaceReferees/videoShowChampWeek.php';
const EBFU_SKIP = /календар|история|calendar|history|събити|event|изход|logout|log-out|signout|exit|настройки|settings|profile|профил|gdpr/i;

async function handleEbfu(request, url, env) {
  if (request.method !== 'POST') return json({ ok: false, error: 'POST only' }, 405);
  // a login for the site's ebfu-auth function (signing in with ebfu.net) comes with a one-time ticket instead of a member's login
  const nonce = url.pathname === '/ebfu/login' ? request.headers.get('X-Ebfu-Nonce') || '' : '';
  const member = /^[0-9a-f]{64}$/.test(nonce) ? await takeTicket(nonce, env) : await checkMember(request.headers.get('Authorization') || '', env);
  if (!member.ok) return json({ ok: false, error: member.error }, 401);
  let body;
  try { body = await request.json(); } catch { return json({ ok: false, error: 'bad request' }, 400); }
  const diag = [];
  try {
    if (url.pathname === '/ebfu/login') return json({ ...(await ebfuLogin(String(body.username || '').trim(), String(body.password || ''), diag)), diag });
    if (url.pathname === '/ebfu/week') return json({ ...(await ebfuWeekVideos(String(body.session || ''), body, diag)), diag });
    if (url.pathname === '/ebfu/history') return json({ ...(await ebfuHistoryRead(String(body.session || ''), body, diag)), diag });
    if (url.pathname === '/ebfu/photo') return json({ ...(await ebfuPhotoRead(String(body.session || ''), diag)), diag });
    if (url.pathname === '/ebfu/main') return json({ ...(await ebfuMainRead(String(body.session || ''), diag, body.how === true)), diag });
    if (url.pathname === '/ebfu/doc') return json({ ...(await ebfuDocRead(String(body.session || ''), body, diag)), diag });
    if (url.pathname === '/ebfu/probe') return json(await ebfuProbe(String(body.url || ''), Number(body.at) || 0));
  } catch (e) { return json({ ok: false, error: 'ebfu.net: ' + (e.name === 'TimeoutError' ? 'no answer in time' : e.message), diag }); }
  return json({ ok: false, error: 'unknown action' }, 404);
}

async function takeTicket(nonce, env) {
  const base = env.SUPABASE_URL || SB_URL, key = env.SUPABASE_ANON_KEY || SB_KEY;
  try {
    const r = await fetch(base + '/rest/v1/rpc/ebfu_signin_nonce_take', { method: 'POST', headers: { apikey: key, 'Content-Type': 'application/json' },
      body: JSON.stringify({ p_nonce: nonce }), signal: AbortSignal.timeout(8000) });
    return r.ok && (await r.json()) === true ? { ok: true } : { ok: false, error: 'The sign-in ticket is not valid.' };
  } catch (e) { return { ok: false, error: 'Could not check the sign-in ticket: ' + e.message }; }
}

async function checkMember(auth, env) {
  if (!/^Bearer\s+\S+/.test(auth)) return { ok: false, error: 'Log in to the site first.' };
  const base = env.SUPABASE_URL || SB_URL, key = env.SUPABASE_ANON_KEY || SB_KEY;
  try {
    const u = await fetch(base + '/auth/v1/user', { headers: { apikey: key, Authorization: auth }, signal: AbortSignal.timeout(8000) });
    if (!u.ok) return { ok: false, error: 'Your site login has expired. Log in again.' };
    const user = await u.json();
    const p = await fetch(base + '/rest/v1/profiles?select=approved,role&id=eq.' + encodeURIComponent(user.id), { headers: { apikey: key, Authorization: auth }, signal: AbortSignal.timeout(8000) });
    const rows = p.ok ? await p.json() : [];
    if (!rows[0] || !(rows[0].approved || rows[0].role === 'admin')) return { ok: false, error: 'Only members approved by the admin can connect ebfu.net.' };
    return { ok: true, id: user.id };
  } catch (e) { return { ok: false, error: 'Could not check your site login: ' + e.message }; }
}

// --- a tiny cookie jar, so ebfu.net sees one consistent browser session ---
const jarFrom = str => { const m = new Map(); String(str || '').split(/;\s*/).forEach(p => { const i = p.indexOf('='); if (i > 0) m.set(p.slice(0, i), p.slice(i + 1)); }); return m; };
const jarStr = jar => [...jar].map(([k, v]) => k + '=' + v).join('; ');
function absorbCookies(jar, resp) {
  const list = typeof resp.headers.getSetCookie === 'function' ? resp.headers.getSetCookie() : (resp.headers.get('set-cookie') ? [resp.headers.get('set-cookie')] : []);
  for (const c of list) {
    const first = c.split(';')[0], i = first.indexOf('=');
    if (i <= 0) continue;
    const k = first.slice(0, i).trim(), v = first.slice(i + 1).trim();
    if (!v || /max-age=0|expires=thu, 01 jan 1970/i.test(c)) jar.delete(k); else jar.set(k, v);
  }
}
// ebfu.net's start page (the login page) ends the session that opens it
const isStartPage = u => { try { const x = new URL(u); return /(^|\.)ebfu\.net$/i.test(x.hostname) && /^\/(?:index\.php)?$/i.test(x.pathname); } catch { return false; } };
async function ebfuFetch(href, jar, opts, diag) {
  opts = opts || {};
  let u = href, method = opts.method || 'GET', body = opts.body, ct = opts.contentType;
  const notices = [];
  for (let hop = 0; hop < 8; hop++) {
    const target = new URL(u);
    if (!/(^|\.)ebfu\.net$/i.test(target.hostname)) throw new Error('left ebfu.net (' + target.hostname + ')');
    const h = { ...BROWSER_HEADERS, Accept: 'text/html,application/xhtml+xml,application/json;q=0.9,*/*;q=0.8' };
    if (jar.size) h.Cookie = jarStr(jar);
    if (ct) h['Content-Type'] = ct;
    if (opts.referer) h.Referer = opts.referer;
    if (opts.headers && hop === 0) Object.assign(h, opts.headers);
    const r = await fetch(u, { method, headers: h, body, redirect: 'manual', signal: AbortSignal.timeout(10000) });
    absorbCookies(jar, r);
    diag.push(`${method} ${maskUrl(u)} → ${r.status}`);
    const loc = r.headers.get('location');
    if (r.status >= 300 && r.status < 400 && loc) {
      u = new URL(loc, u).toString(); method = 'GET'; body = undefined; ct = undefined;
      if (opts.keepSession && isStartPage(u)) return { status: r.status, url: u, text: '', type: '', notices, toIndex: true };
      continue;
    }
    const bytes = await readBytes(r, 1500000);
    const text = decodeBytes(bytes, r.headers.get('content-type') || '');
    // ebfu.net sends visitors on with a tiny page that only runs  self.location.href = "…"  (sometimes after an alert)
    const js = scriptRedirect(text);
    if (js) {
      if (js.alert) notices.push(js.alert);
      u = new URL(js.to, u).toString(); method = 'GET'; body = undefined; ct = undefined;
      diag.push('script redirect → ' + maskUrl(u));
      if (opts.keepSession && isStartPage(u)) return { status: r.status, url: u, text, type: r.headers.get('content-type') || '', notices, toIndex: true };
      continue;
    }
    return { status: r.status, url: u, text, type: r.headers.get('content-type') || '', notices };
  }
  throw new Error('too many redirects');
}

// a page that is only a script sending the browser elsewhere (no real content) → { to, alert }
function scriptRedirect(html) {
  if (html.length > 6000) return null;
  const visible = stripTags(html.replace(/<(script|style|noscript|head)\b[\s\S]*?<\/\1>/gi, ' '));
  if (visible.length > 120 || /<form\b|<input\b/i.test(html)) return null;
  const m = html.match(/(?:self|window|top|document)?\.?location(?:\.href)?\s*=\s*["']([^"']+)["']/) || html.match(/location\.(?:replace|assign)\(\s*["']([^"']+)["']/)
    || html.match(/<meta[^>]+http-equiv=["']?refresh["']?[^>]*url=([^"'>\s]+)/i);
  if (!m) return null;
  const a = html.match(/alert\(\s*["']([^"']{1,200})["']/);
  return { to: decodeEntities(m[1]), alert: a ? a[1] : '' };
}

// --- reading pages ---
const attrOf = (s, n) => { const m = s.match(new RegExp('\\s' + n + '\\s*=\\s*(?:"([^"]*)"|\'([^\']*)\'|([^\\s>]+))', 'i')); return m ? decodeEntities(m[1] ?? m[2] ?? m[3] ?? '') : ''; };
const stripTags = h => decodeEntities(String(h).replace(/<(script|style)\b[\s\S]*?<\/\1>/gi, ' ').replace(/<[^>]+>/g, ' ')).replace(/\s+/g, ' ').trim();
function maskUrl(u) {
  try {
    const x = new URL(u);
    x.pathname = x.pathname.replace(/\([A-Z]\([^)]{12,}\)\)/g, '(S(…))');
    for (const [k, v] of [...x.searchParams]) if (v.length > 24 || /token|session|sid|auth|key|pass/i.test(k)) x.searchParams.set(k, '…');
    return x.toString();
  } catch { return String(u).slice(0, 200); }
}
function parseForms(html, base) {
  return [...html.matchAll(/<form\b([^>]*)>([\s\S]*?)<\/form>/gi)].map(m => {
    let action = base; try { action = new URL(attrOf(m[1], 'action') || base, base).toString(); } catch {}
    const inputs = [...m[2].matchAll(/<(input|button|select|textarea)\b([^>]*)>/gi)].map(x => {
      const tag = x[1].toLowerCase();
      return { tag, name: attrOf(x[2], 'name'), id: attrOf(x[2], 'id'), value: attrOf(x[2], 'value'), checked: /\schecked\b/i.test(x[2]),
        type: (attrOf(x[2], 'type') || (tag === 'button' ? 'submit' : tag === 'input' ? 'text' : tag)).toLowerCase() };
    }).filter(i => i.name);
    return { action, method: (attrOf(m[1], 'method') || 'GET').toUpperCase(), id: attrOf(m[1], 'id'), inputs, onsubmit: attrOf(m[1], 'onsubmit').slice(0, 200) };
  });
}
function findLoginForm(html, base) {
  const forms = parseForms(html, base).filter(f => f.inputs.filter(i => i.type === 'password').length === 1 && f.inputs.some(i => ['text', 'email', 'tel'].includes(i.type)));
  if (!forms.length) return null;
  const f = forms[0];
  f.userField = f.inputs.find(i => ['text', 'email', 'tel'].includes(i.type) && !/search|търс/i.test(i.name));
  f.submit = f.inputs.find(i => i.type === 'submit' && /вход|login|sign|влез|submit/i.test(i.value + ' ' + i.name)) || f.inputs.find(i => i.type === 'submit');
  return f;
}
function pageLinks(html, base) {
  return [...html.matchAll(/<a\b([^>]*)>([\s\S]*?)<\/a>/gi)].map(m => {
    let href = ''; try { href = new URL(attrOf(m[1], 'href') || '#', base).toString(); } catch {}
    return { text: stripTags(m[2]).slice(0, 80), href, onclick: attrOf(m[1], 'onclick').slice(0, 160), inner: m[2].slice(0, 300), cls: attrOf(m[1], 'class') };
  });
}
function summarizePage(html, base) {
  const links = pageLinks(html, base).filter(l => (l.text || l.onclick || /video|camera|play|fa-/i.test(l.inner + l.cls)) && !EBFU_SKIP.test(l.text + ' ' + l.href))
    .map(l => ({ text: l.text, href: maskUrl(l.href), ...(l.onclick ? { onclick: l.onclick } : {}), ...(/video|camera|play|fa-|icon/i.test(l.inner + l.cls) && !l.text ? { icon: (l.cls + ' ' + (l.inner.match(/class=["']([^"']+)/) || [])[1]).trim().slice(0, 80) } : {}) }))
    .slice(0, 90);
  const clicks = [...html.matchAll(/<(button|div|span|i|img|td|tr|li|a)\b([^>]*\s(?:onclick|data-url|data-href|data-video|data-src|ng-click|@click|v-on:click)=["'][^"']{2,240}["'][^>]*)>/gi)]
    .map(m => m[1] + ' ' + (m[2].match(/\s(?:onclick|data-url|data-href|data-video|data-src|ng-click|@click|v-on:click)=["'][^"']+["']/gi) || []).join(' ').slice(0, 240))
    .filter(c => !EBFU_SKIP.test(c)).slice(0, 40);
  const scripts = [...html.matchAll(/<script\b[^>]*\ssrc=["']([^"']+)["']/gi)].map(m => { try { return maskUrl(new URL(m[1], base).toString()); } catch { return m[1]; } }).slice(0, 30);
  const hints = new Set();
  for (const m of html.matchAll(/<script\b(?![^>]*\ssrc=)[^>]*>([\s\S]*?)<\/script>/gi)) {
    for (const k of m[1].matchAll(/\$\.(?:ajax|post|get|getJSON)|fetch\(|XMLHttpRequest|\.load\(|url\s*:|video|player|m3u8|\.mp4|hls|jwplayer|videojs|plyr|api\//gi)) {
      hints.add(m[1].slice(Math.max(0, k.index - 100), k.index + 200).replace(/\s+/g, ' '));
      if (hints.size >= 20) break;
    }
    if (hints.size >= 20) break;
  }
  const media = [];
  for (const m of html.matchAll(/<(iframe|video|source|embed|object)\b[^>]*\s(?:src|data|data-src)=["']([^"']+)["']/gi)) media.push(m[1] + ' ' + maskUrl(new URL(m[2], base).toString()));
  for (const m of html.matchAll(/https?:\\?\/\\?\/[^"'\s<>()]+?\.(?:mp4|m3u8|webm|mpd)(?:\?[^"'\s<>()]*)?/gi)) media.push('file ' + maskUrl(m[0].replace(/\\\//g, '/')));
  return { url: maskUrl(base), title: stripTags((html.match(/<title[^>]*>([\s\S]*?)<\/title>/i) || [])[1] || '').slice(0, 120), kb: Math.round(html.length / 1024),
    headings: [...html.matchAll(/<h[1-4]\b[^>]*>([\s\S]*?)<\/h[1-4]>/gi)].map(m => stripTags(m[1]).slice(0, 80)).filter(Boolean).slice(0, 20),
    forms: parseForms(html, base).map(f => ({ action: maskUrl(f.action), method: f.method, id: f.id, inputs: f.inputs.map(i => i.type + ':' + i.name), onsubmit: f.onsubmit })),
    links, clicks, scripts, hints: [...hints], media: [...new Set(media)].slice(0, 30) };
}
// Everything that can be tapped, and where it leads: a real link, an address inside onclick/data-*,
// or an ASP.NET "postback" (a form submit done by a script). Icon-only camera buttons are flagged.
async function follow(c, page, jar, diag) {
  if (c.how === 'get') return ebfuFetch(c.url, jar, { referer: page.url }, diag);
  if (c.how === 'postback') {
    const forms = parseForms(page.text, page.url);
    const form = forms.find(f => f.inputs.some(i => i.name === '__VIEWSTATE')) || forms[0];
    if (!form) throw new Error('postback without a form');
    const fields = new URLSearchParams();
    form.inputs.filter(i => i.type === 'hidden').forEach(i => fields.set(i.name, i.value));
    fields.set('__EVENTTARGET', c.target); fields.set('__EVENTARGUMENT', c.arg || '');
    return ebfuFetch(form.action, jar, { method: 'POST', body: fields.toString(), contentType: 'application/x-www-form-urlencoded', referer: page.url }, diag);
  }
  return null;
}
const roundNo = t => { const m = String(t).match(/кръг\D{0,6}(\d{1,2})/i) || String(t).match(/(\d{1,2})\s*$/); return m ? Number(m[1]) : 0; };
const maskText = t => String(t).replace(/https?:\/\/[^\s"'<>\\]+/g, u => maskUrl(u)).replace(/[A-Za-z0-9_-]{40,}/g, '…');
// the HTML around the first camera button (one match card), with long values shortened
function cardSample(html) {
  const i = html.search(/fa-video|fa-camera|video-camera|bi-camera|mdi-video|camera/i);
  if (i < 0) return '';
  return maskText(html.slice(Math.max(0, i - 1400), i + 400).replace(/<script\b[\s\S]*?<\/script>/gi, '').replace(/\s+/g, ' ')).replace(/=\s*(["'])([^"']{40,})\1/g, (m, q) => '=' + q + '…' + q);
}
// find a named function in the page's inline scripts and its own script files
function findFunction(name, sources) {
  const short = name.split('.').pop().replace(/[$]/g, '\\$');
  const re = new RegExp(`(?:function\\s+${short}\\s*\\(|${short}\\s*[:=]\\s*(?:async\\s*)?function\\s*\\(|${short}\\s*[:=]\\s*(?:async\\s*)?\\([^)]*\\)\\s*=>)`);
  for (const src of sources) { const m = src.text.match(re); if (m) return { where: src.where, code: maskText(src.text.slice(m.index, m.index + 900).replace(/\s+/g, ' ')) }; }
  return null;
}

// a login page is either a classic form or ebfu.net's script login (loginUser() → loginUser.php)
const isLoginPage = (html, url) => !!findLoginForm(html, url) || /loginUser\s*\(|loginUser\.php/i.test(html);
const NAME_RE = /<(?:h[1-6]|span|div|b|strong|p|td|a)[^>]*>\s*([А-Я][а-я]+(?:-[А-Я][а-я]+)?\s+[А-Я][а-я]+(?:-[А-Я][а-я]+)?)\s*(?=<)/g;
// the member's own name on ebfu.net's page: the first "Име Фамилия" above the matches that is no role or menu word
// ("Главен Съдия", "Видео Архив"); below that line the names are other people's
const NOT_NAME = /(?:^|\s)(?:главен|четвърти|резервен|асистент|съди[а-я]*|наблюдател[а-я]*|делегат[а-я]*|комисар|видео|архив|лига|купа|събити[ея]|срещ[аи]|история|календар|настройки|профил|изход|вход|мач(?:ове)?|начало|новини|документи?|доклади?|сезон|група|отбори?|първ[аио]|втор[аио]|трет[аио]|футбол[а-я]*|българск[а-я]+|добре)(?=\s|$)/i;
export function ebfuName(html) {
  const top = String(html).split(/Предстоящи събития|Последна среща|НАРЯД/)[0];
  for (const m of top.matchAll(NAME_RE)) { const n = m[1].replace(/\s+/g, ' '); if (!NOT_NAME.test(n)) return n; }
  return '';
}

async function ebfuLogin(username, password, diag) {
  if (!username || !password) return { ok: false, error: 'Enter your ebfu.net username and password.' };
  const jar = new Map();
  const first = await ebfuFetch(EBFU_BASE, jar, {}, diag);
  const form = findLoginForm(first.text, first.url);
  if (!form) return scriptLogin(first, jar, username, password, diag);
  const fields = new URLSearchParams();
  for (const f of form.inputs) {
    if (f.type === 'password') fields.set(f.name, password);
    else if (f === form.userField) fields.set(f.name, username);
    else if (f.type === 'hidden') fields.set(f.name, f.value);
    else if (f.type === 'checkbox' && f.checked) fields.set(f.name, f.value || 'on');
    else if (f === form.submit) fields.set(f.name, f.value);
  }
  const isGet = form.method === 'GET';
  const target = isGet ? form.action + (form.action.includes('?') ? '&' : '?') + fields : form.action;
  const res = await ebfuFetch(target, jar, { method: isGet ? 'GET' : 'POST', body: isGet ? undefined : fields.toString(),
    contentType: isGet ? undefined : 'application/x-www-form-urlencoded', referer: first.url }, diag);
  const text = stripTags(res.text.replace(/<head\b[\s\S]*?<\/head>/i, ' ')) + ' ' + (res.notices || []).join(' ');
  if (findLoginForm(res.text, res.url) || res.status >= 400) {
    const msg = (res.notices || [])[0] || (text.match(/[^.!?]{0,80}(?:грешн|невалид|неправил|заключ|блокир|опит)[^.!?]{0,80}/i) || [])[0];
    return { ok: false, error: msg ? 'ebfu.net says: ' + msg.trim() : 'ebfu.net did not accept the login.', inspect: summarizePage(res.text, res.url) };
  }
  const name = ebfuName(res.text);
  return { ok: true, session: jarStr(jar), name, landing: maskUrl(res.url) };
}

// ---- ebfu.net's script login ----
// The "Вход" button runs loginUser(), which posts the fields to loginUser.php in the background (jQuery.ajax).
// Before sending anything, the site reads that function: the password is sent only if the function passes the
// typed password on unchanged. Anything unexpected → stop, send nothing, report the function instead
// (every wrong try counts toward ebfu.net's 5-try lock).
const inlineScripts = html => [...html.matchAll(/<script\b(?![^>]*\ssrc=)[^>]*>([\s\S]*?)<\/script>/gi)].map(m => m[1]).join('\n;\n');
function blockFrom(code, open) {           // text from an opening "{" to its matching "}", skipping strings and comments
  let depth = 0;
  for (let i = open; i < code.length && i < open + 20000; i++) {
    const c = code[i];
    if (c === '"' || c === "'" || c === '`') { const q = c; for (i++; i < code.length && code[i] !== q; i++) if (code[i] === '\\') i++; continue; }
    if (c === '/' && code[i + 1] === '/') { const n = code.indexOf('\n', i); i = n < 0 ? code.length : n; continue; }
    if (c === '/' && code[i + 1] === '*') { const n = code.indexOf('*/', i + 2); i = n < 0 ? code.length : n + 1; continue; }
    if (c === '{') depth++;
    else if (c === '}' && --depth === 0) return code.slice(open, i + 1);
  }
  return null;
}
function splitTop(s) {                       // split "a: b, c: d(e, f)" at top-level commas
  const out = []; let depth = 0, cur = '', q = null;
  for (const c of s) {
    if (q) { cur += c; if (c === q) q = null; continue; }
    if (c === '"' || c === "'" || c === '`') { q = c; cur += c; continue; }
    if ('([{'.includes(c)) depth++; if (')]}'.includes(c)) depth--;
    if (c === ',' && depth === 0) { out.push(cur); cur = ''; } else cur += c;
  }
  if (cur.trim()) out.push(cur);
  return out.map(x => x.trim()).filter(Boolean);
}
function loginPlan(html) {
  const js = inlineScripts(html);
  const call = js.match(/(?:jQuery|\$)\.(?:ajax|post)\(\s*\{\s*url\s*:\s*['"]([^'"]*login[^'"]*)['"]/i);
  if (!call) return { ok: false, why: 'no background login call found' };
  // the function that contains the call
  let fnStart = -1, fnName = '';
  for (const m of js.slice(0, call.index).matchAll(/function\s*([\w$]*)\s*\([^)]*\)\s*\{/g)) { fnStart = m.index + m[0].length - 1; fnName = m[1]; }
  const body = fnStart >= 0 ? blockFrom(js, fnStart) : null;
  if (!body || !body.includes(call[0])) return { ok: false, why: 'login function not readable', code: js.slice(Math.max(0, call.index - 1500), call.index + 800) };
  const code = 'function ' + fnName + '() ' + body;
  const dataM = body.slice(body.indexOf(call[0])).match(/data\s*:\s*\{/);
  const dataObj = dataM ? blockFrom(body, body.indexOf(call[0]) + dataM.index + dataM[0].length - 1) : null;
  if (!dataObj) return { ok: false, why: 'login fields not readable', code };
  const vars = {};
  for (const m of body.matchAll(/(?:let|var|const)\s+([\w$]+)\s*=\s*([^;\n]+)/g)) if (!(m[1] in vars)) vars[m[1]] = m[2].trim();
  const inputType = id => { const t = html.match(new RegExp(`<input\\b[^>]*\\bid=["']${id}["'][^>]*>`, 'i')); return t ? (attrOf(t[0], 'type') || 'text').toLowerCase() : ''; };
  const before = body.slice(0, body.indexOf(call[0]));
  const fields = [];
  for (const entry of splitTop(dataObj.slice(1, -1))) {
    const m = entry.match(/^["']?([\w$-]+)["']?\s*:\s*([\s\S]+)$/);
    if (!m) return { ok: false, why: 'unexpected field: ' + entry.slice(0, 40), code };
    const key = m[1], raw = m[2].trim();
    const ident = /^[\w$]+$/.test(raw) ? raw : null;
    const expr = ident && vars[ident] ? vars[ident] : raw;
    const el = expr.match(/^(?:\$|jQuery)\(\s*['"]#([\w-]+)['"]\s*\)\.val\(\)(\.trim\(\))?$/);
    if (el) {
      // the variable must not be changed again before it is sent (e.g. pass = md5(pass))
      if (ident && new RegExp(`(?<![\\w$.])${ident.replace(/\$/g, '\\$')}\\s*(?:[+\\-*/]?=(?!=)|\\+\\+|--)`).test(before.replace(new RegExp(`(?:let|var|const)\\s+${ident.replace(/\$/g, '\\$')}\\s*=`), ''))) return { ok: false, why: `"${key}" is changed before sending`, code };
      fields.push({ key, kind: inputType(el[1]) === 'password' ? 'password' : 'username', trim: !!el[2] });
    } else if (/\.width\(\)/.test(expr) || /^width$/i.test(key)) fields.push({ key, kind: 'width' });
    else if (/^attempt/i.test(key) || /^attempt/i.test(ident || '')) fields.push({ key, kind: 'attempt', ident });
    else if (/^-?\d+(\.\d+)?$/.test(raw) || /^(['"])[^'"]*\1$/.test(raw)) fields.push({ key, kind: 'literal', value: raw.replace(/^['"]|['"]$/g, '') });
    else return { ok: false, why: `unknown value for "${key}": ${raw.slice(0, 40)}`, code };
  }
  if (fields.filter(f => f.kind === 'password').length !== 1 || fields.filter(f => f.kind === 'username').length !== 1) return { ok: false, why: 'username/password fields not recognised', code };
  // attempt counter: its starting value, +1 if the function counts up before sending
  const att = fields.find(f => f.kind === 'attempt');
  if (att) {
    const id = att.ident || att.key;
    let n = Number((js.match(new RegExp(`(?:let|var|const)\\s+${id}\\s*=\\s*(\\d+)`)) || [])[1] || 0);
    if (new RegExp(`${id}\\s*\\+\\+|\\+\\+\\s*${id}|${id}\\s*\\+=\\s*1|${id}\\s*=\\s*${id}\\s*\\+\\s*1`).test(before)) n++;
    att.value = String(n);
  }
  const method = /type\s*:\s*['"]GET['"]/i.test(body.slice(body.indexOf(call[0]), body.indexOf(call[0]) + 600)) ? 'GET' : 'POST';
  const jumps = [...body.matchAll(/location(?:\.href)?\s*=\s*([^;\n]+)/g)].map(m => m[1].trim());
  return { ok: true, url: call[1], method, fields, jumps, code };
}
function evalJump(expr, answer) {             // "'interfaceReferees/' + result.page" → a URL, using the login answer
  let out = '';
  for (const part of splitTop(expr.replace(/\+/g, ','))) {
    const lit = part.match(/^(['"])(.*)\1$/);
    if (lit) { out += lit[2]; continue; }
    const prop = part.match(/^[\w$]+(?:\.([\w$]+)|\[['"]([\w$]+)['"]\])$/);
    const v = prop && answer && typeof answer === 'object' ? answer[prop[1] || prop[2]] : undefined;
    if (typeof v === 'string' || typeof v === 'number') { out += v; continue; }
    return null;
  }
  return out || null;
}
async function scriptLogin(first, jar, username, password, diag) {
  const plan = loginPlan(first.text);
  if (!plan.ok) return { ok: false, error: "Couldn't read ebfu.net's login script (" + plan.why + '). Nothing was sent to ebfu.net.',
    inspect: { ...summarizePage(first.text, first.url), loginFunction: maskText(String(plan.code || '').slice(0, 6000)) } };
  diag.push('login fields: ' + plan.fields.map(f => f.key + '=' + f.kind).join(', '));
  const fields = new URLSearchParams();
  for (const f of plan.fields) fields.set(f.key, f.kind === 'username' ? username.trim() : f.kind === 'password' ? (f.trim ? password.trim() : password) : f.kind === 'width' ? EBFU_WIDTH : f.value);
  const target = new URL(plan.url, first.url).toString();
  const xhr = { 'X-Requested-With': 'XMLHttpRequest', Accept: 'application/json, text/javascript, */*; q=0.01', Origin: 'https://ebfu.net' };
  const res = await ebfuFetch(plan.method === 'GET' ? target + (target.includes('?') ? '&' : '?') + fields : target, jar,
    { method: plan.method, body: plan.method === 'GET' ? undefined : fields.toString(), contentType: plan.method === 'GET' ? undefined : 'application/x-www-form-urlencoded; charset=UTF-8', referer: first.url, headers: xhr }, diag);
  let answer = null;
  try { answer = JSON.parse(res.text.replace(/^﻿/, '').trim()); } catch {}
  diag.push('login answer: ' + (answer && typeof answer === 'object' ? 'JSON keys ' + Object.keys(answer).join(',') : 'HTTP ' + res.status + ' ' + (res.text.trim().length < 40 ? JSON.stringify(res.text.trim()) : res.text.length + ' chars')));
  // follow where the login script would send the browser on success
  const jumps = plan.jumps.map(j => evalJump(j, answer)).filter(Boolean);
  if (answer && typeof answer === 'object') Object.values(answer).forEach(v => { if (typeof v === 'string' && /^(?:https?:\/\/(?:www\.)?ebfu\.net\/|[\w\/.-]+\.php)/i.test(v)) jumps.push(v); });
  let landing = null;
  for (const j of [...new Set(jumps)].slice(0, 2)) {
    try { const u = new URL(j, first.url).toString(); if (!/(^|\.)ebfu\.net$/i.test(new URL(u).hostname)) continue; const pg = await ebfuFetch(u, jar, { referer: first.url }, diag); if (!isLoginPage(pg.text, pg.url)) { landing = pg; break; } } catch {}
  }
  // the real test: a page of the logged-in site (where the login script sent us, else the video archive's menu)
  const check = landing || await ebfuFetch(EBFU_ARCHIVE, jar, { referer: first.url }, diag);
  if (!isLoginPage(check.text, check.url)) {
    const name = ebfuName((landing || check).text);
    return { ok: true, session: jarStr(jar), name, landing: maskUrl((landing || check).url), width: EBFU_WIDTH };
  }
  const says = [];
  (function walk(o) { if (typeof o === 'string') { if (/[А-Яа-я]{3,}/.test(o) && o.length < 300) says.push(o); } else if (o && typeof o === 'object') Object.values(o).forEach(walk); })(answer);
  const msg = says[0] || (res.notices || [])[0] || (stripTags(res.text).match(/[^.!?]{0,80}(?:грешн|невалид|неправил|заключ|блокир|опит)[^.!?]{0,80}/i) || [])[0];
  const safe = t => maskText(String(t).split(password).join('•••'));
  return { ok: false, error: msg ? 'ebfu.net says: ' + safe(msg).trim() : 'ebfu.net did not accept the login.',
    inspect: { loginFields: plan.fields.map(f => f.key + '=' + f.kind), answer: answer ? safe(JSON.stringify(answer)).slice(0, 1500) : safe(res.text.slice(0, 800)), loginFunction: maskText(plan.code.slice(0, 4000)) } };
}

/* ---- the video archive: a round's matches and the teams' full-match videos ----
   The menu (videoArchive.php) lists each competition's rounds as tiles: "efbet Лига КРЪГ 15", "ВПФЛ", "В ЮЗ" (the Third
   League's groups: В ЮЗ, В СЗ, В СИ, В ЮИ), "U18"…"U15"; a tile posts showChampWeek=<competition>-<round> (the
   competition's number changes every season). The round's page has a card per match: the round, the day and time, both
   teams' short names, the score, the stadium, and a blue camera button for each video a club uploaded (the home team's,
   sometimes the visitors' too), which plays https://ebfu.net/videoFile.php?stream_token=… (an MP4, any site can play it).
   The member's page pairs the cards with its own matches. */
export const EBFU_LABEL = { efbet: 'efbet Лига', mrbit: 'ВПФЛ', cup: 'Купа на България', sw3: 'В ЮЗ', nw3: 'В СЗ', ne3: 'В СИ', se3: 'В ЮИ', u18: 'U18', u17: 'U17', u16: 'U16', u15: 'U15' };
// the Bulgarian Cup's tile: ebfu.net names it just "Купа" (as on its match lists), or written out
const EBFU_CUP = new Set(['Купа на България', 'Купа']);
// the archive's other competitions (their names keep a league from taking another group's number)
const EBFU_OTHER = ['Купа', 'Купа АФЛ', 'ProCup', 'WU16', 'WU17', 'WU19', 'Жени', 'U19', 'U14', 'U13'];
// how the round's page names each league in its heading ("2026-2027, ЮгоЗападна IMPERIABET Трета Лига, 18 кръг")
const EBFU_HEAD = { efbet: /efbet/i, mrbit: /втора\s+лига|впфл/i, cup: /купа(?!\s*афл)/i, sw3: /югозапад/i, nw3: /северозапад/i, ne3: /североизточ/i, se3: /югоизточ/i,
  u18: /до\s*18|u\s*18/i, u17: /до\s*17|u\s*17/i, u16: /до\s*16|u\s*16/i, u15: /до\s*15|u\s*15/i };
// the menu → { season (the one chosen), tiles: [{ label, comp, round }] }
export function ebfuTiles(html) {
  const h = String(html), tiles = [];
  for (const m of h.matchAll(/<div class="videoChampWeek[^"]*"[^>]*\$\('#showChampWeek(\d+)-(\d+)'\)[\s\S]*?<div class="robotoDarkGreen13[^"]*">([^<]*)<\/div>/gi))
    tiles.push({ comp: m[1], round: +m[2], label: decodeEntities(m[3]).replace(/\s+/g, ' ').trim() });
  // another layout of the menu: every round button names showChampWeek and <competition>-<round>; the competition's name
  // is the nearest known name before its first button
  if (!tiles.length) {
    const first = new Map(), labels = [...Object.values(EBFU_LABEL), ...EBFU_OTHER];
    for (const t of h.matchAll(/<[^>]*showChampWeek[^>]*>/gi)) for (const m of t[0].matchAll(/\b(\d{3,6})-(\d{1,2})\b/g)) {
      if (!first.has(m[1])) first.set(m[1], t.index);
      tiles.push({ comp: m[1], round: +m[2], label: '' });
    }
    const name = {};
    for (const [comp, at] of first) {
      const before = ' ' + stripTags(h.slice(Math.max(0, at - 4000), at)).toLowerCase() + ' ';
      let best = '', pos = -1;
      for (const l of labels) { const i = before.lastIndexOf(' ' + l.toLowerCase() + ' '); if (i > pos || (i === pos && l.length > best.length)) { pos = i; best = l; } }
      name[comp] = pos >= 0 ? best : '';
    }
    const seen = new Set();
    for (let i = tiles.length - 1; i >= 0; i--) { const k = tiles[i].comp + '-' + tiles[i].round; if (seen.has(k)) tiles.splice(i, 1); else { seen.add(k); tiles[i].label = name[tiles[i].comp]; } }
  }
  const sel = h.match(/<select name="selectSeason"[\s\S]*?<\/select>/i), opt = sel && (sel[0].match(/<option value="(\d{4}-\d{4})"\s+selected/i) || sel[0].match(/<option value="(\d{4}-\d{4})"/i));
  return { season: opt ? opt[1] : (h.match(/selectSeason[\s\S]{0,400}?(\d{4}-\d{4})/) || [])[1] || null, tiles };
}
// a club's full-match video: startPlayer('<title>', 'https://ebfu.net/videoFile.php?stream_token=…'). The title names the
// teams ("ПФК Септември Сф - ФУТБОЛЕН КЛУБ ЛОКОМОТИВ СОФИЯ 1929 ЕАД"), the competition and round, and who uploaded it,
// whatever the layout of the page around it.
function ebfuVideos(html) {
  // (any player function, the link absolute or not)
  return [...String(html).matchAll(/\w+\(\s*'((?:[^'\\]|\\.)*)'\s*,\s*'((?:https?:\/\/(?:www\.)?ebfu\.net)?(?:\.\.)?\/?videoFile\.php\?stream_token=[\w.-]+)'/g)].map(m => {
    const raw = m[1].replace(/##/g, '"').replace(/\\'/g, "'"), t = stripTags(raw);
    const teams = decodeEntities((raw.match(/^\s*(?:<[^>]+>\s*)*([^<]+)/) || [])[1] || t).split(/,\s/)[0].replace(/\s+/g, ' ').trim();
    const cr = t.match(/,\s*([^,]*?)\s*-\s*(\d+)\s*кръг/i);
    return { url: 'https://ebfu.net/videoFile.php?' + m[2].split('?')[1], by: /качено от домакина/i.test(t) ? 'home' : /качено от госта/i.test(t) ? 'away' : '', title: t.replace(/\s*Видеото е качено.*$/i, '').trim(),
      teams, comp: cr ? cr[1].trim() : '', round: cr ? +cr[2] : null };
  });
}
// "A - B - C": every way of reading it as home - away (a club's name can have " - " in it: "ФК Светкавица - 2014")
const teamSplits = s => [...String(s).matchAll(/\s[-–]\s/g)].map(m => [s.slice(0, m.index).trim(), s.slice(m.index + m[0].length).trim()]).filter(([a, b]) => a && b);
// a round's page → { heading ("2026-2027, efbet Лига, 15 кръг"), cards: [{ round, when: { d, mo, time }, home, away, alts: [[home, away]…],
//   score, venue, videos: [{ url, by: 'home' | 'away' | '', title }] }], layout: 'cards' | 'titles' }
const EBFU_MONTHS = ['яну', 'фев', 'мар', 'апр', 'май', 'юни', 'юли', 'авг', 'сеп', 'окт', 'ное', 'дек'];
export function ebfuWeek(html) {
  const h = String(html), cards = [];
  const heading = (stripTags((h.match(/Видео архив за сезон:([^<]*)</) || [])[1] || '')).trim();
  const parts = h.split(/<div class="flex-col br10 p10[^"]*"[^>]*>/).slice(1);
  for (const c of parts) {
    const divs = [...c.matchAll(/<div(?:\s+class="([^"]*)")?[^>]*>([^<]*)<\/div>/g)].map(m => ({ cls: m[1] || '', text: decodeEntities(m[2]).replace(/\s+/g, ' ').trim() }));
    const head = divs.find(d => /Кръг\s*$/i.test(d.text)), when = divs.find(d => /^\p{L}{2,3}\s+\d{1,2},\s*\p{L}{3}/u.test(d.text));
    const teams = divs.filter(d => /\bfw400\b/.test(d.cls)), names = teams.map(d => d.text), score = divs.find(d => /\bfw500\b/.test(d.cls) && /^\d+\s*-\s*\d+$|^-?\s*$/.test(d.text));
    if (names.length < 2) continue;
    const w = when && when.text.match(/(\d{1,2}),\s*(\p{L}{3})\p{L}*\s*(?:в\s*(\d{1,2}):(\d{2}))?/u);
    const mo = w ? EBFU_MONTHS.indexOf(w[2].toLowerCase()) : -1;
    const sc = score && score.text.match(/^(\d+)\s*-\s*(\d+)$/);
    const venue = divs.slice(divs.indexOf(teams[1]) + 1).find(d => d.text && !d.cls);
    const videos = ebfuVideos(c);
    const alts = [[names[0], names[1]], ...(videos[0] ? teamSplits(videos[0].teams) : [])];
    cards.push({ round: head ? +((head.text.match(/(\d+)\s*Кръг/i) || [])[1] || 0) : null, when: w && mo >= 0 ? { d: +w[1], mo: mo + 1, time: w[3] ? w[3].padStart(2, '0') + ':' + w[4] : null } : null,
      home: names[0], away: names[1], alts, score: sc ? [+sc[1], +sc[2]] : null, venue: venue ? venue.text : '', videos: videos.map(({ url, by, title }) => ({ url, by, title })) });
  }
  if (cards.length) return { heading, cards, layout: 'cards' };
  // another layout: a card per match from its videos' titles (a match with no video yet has no card here, and none is needed)
  const byTeams = new Map();
  for (const v of ebfuVideos(h)) {
    if (!byTeams.has(v.teams)) byTeams.set(v.teams, { round: v.round, comp: v.comp, when: null, alts: teamSplits(v.teams), score: null, venue: '', videos: [] });
    byTeams.get(v.teams).videos.push({ url: v.url, by: v.by, title: v.title });
  }
  for (const c of byTeams.values()) if (c.alts.length) cards.push({ ...c, home: c.alts[0][0], away: c.alts[0][1] });
  return { heading, cards, layout: cards.length ? 'titles' : '' };
}
// how a page of the archive is built, for the developer when it couldn't be read as expected: from the archive's own
// heading on (the member's name and picture are above it), without scripts, styles, addresses or the video links
function ebfuSketch(html, from) {
  const h = String(html), head = h.search(/Видео архив за сезон/), at = h.search(from || /startPlayer/), i = head >= 0 ? head : Math.max(0, at - 300);
  if (!/Видео архив за сезон|startPlayer|showChampWeek/.test(h)) return { kb: Math.round(h.length / 1024) };
  return { kb: Math.round(h.length / 1024), html: h.slice(i).replace(/<(script|style|head)\b[\s\S]*?<\/\1>/gi, '').replace(/\s(?:style|src|href|srcset|alt)="[^"]*"/gi, '')
    .replace(/stream_token=[\w.-]+/g, 'stream_token=…').replace(/\s+/g, ' ').slice(0, 24000) };
}
// body: { league, round, season?, comp?, days? } → the round's cards. The Bulgarian Cup's rounds may be numbered otherwise
// on ebfu.net (the BFU counts from the 1/16 finals): its tiles are tried nearest number first, and the right page is the
// one whose matches are on the round's days (days: ['12-13', …], month-day). Never opens ebfu.net's start page: that ends the session.
async function ebfuWeekVideos(session, body, diag) {
  if (!session) return { ok: false, error: 'Connect ebfu.net first.' };
  const league = String(body.league || ''), label = EBFU_LABEL[league], round = Math.floor(Number(body.round));
  if (!label || !(round > 0 && round < 99)) return { ok: false, error: 'unknown league or round' };
  const jar = jarFrom(session), keep = { keepSession: true }, expired = () => ({ ok: false, expired: true, error: 'The ebfu.net session has expired. Connect again.' });
  let season = /^\d{4}-\d{4}$/.test(String(body.season || '')) ? String(body.season) : null;
  const cup = league === 'cup', days = new Set((Array.isArray(body.days) ? body.days : []).map(String).filter(d => /^\d{1,2}-\d{1,2}$/.test(d)).slice(0, 40));
  // (the cup: a cached number is the competition's, but its round may not be ours, so the menu is always read)
  let comp = !cup && /^\d{1,6}$/.test(String(body.comp || '')) ? String(body.comp) : null, comps = null, tried = new Set(), inspect = null;
  const gone = pg => pg.toIndex || isLoginPage(pg.text, pg.url);
  // the menu: the season, and the league's competition numbers (a round's tile must be there)
  const readMenu = async () => {
    const a = await ebfuFetch(EBFU_ARCHIVE, jar, keep, diag);
    if (gone(a)) return null;
    const t = ebfuTiles(a.text);
    comps = {}; for (const x of t.tiles) if (x.label && !comps[x.label]) comps[x.label] = x.comp;
    season = season || t.season;
    if (!t.tiles.length || !/class="videoChampWeek/.test(a.text)) inspect = { ...inspect, menu: ebfuSketch(a.text, /showChampWeek/), tiles: t.tiles.length };
    if (cup) {
      const near = x => x.round === round ? 0 : x.round === round - 1 ? 1 : x.round === round + 1 ? 2 : 3 + Math.abs(x.round - round);
      const ours = t.tiles.filter(x => EBFU_CUP.has(x.label)).sort((a, b) => near(a) - near(b));
      return { cands: ours.map(x => x.comp + '-' + x.round), any: t.tiles.length > 0 };
    }
    const mine = [...new Set(t.tiles.filter(x => x.label === label && x.round === round).map(x => x.comp))];
    // a menu read some other way may not name every competition: then the ones with this round, nearest-named first
    const rest = [...new Set(t.tiles.filter(x => x.round === round && !x.label).map(x => x.comp))];
    return { cands: [...mine, ...rest], any: t.tiles.length > 0 };
  };
  // c: a competition's number, or (the cup) "<competition>-<round>"
  const open = c => ebfuFetch(EBFU_ARCHIVE, jar, { ...keep, method: 'POST', body: new URLSearchParams({ selectSeason: season, showChampWeek: c.includes('-') ? c : c + '-' + round }).toString(),
    contentType: 'application/x-www-form-urlencoded', referer: EBFU_ARCHIVE }, diag);
  // the right page names this league and round in its heading (or, without one, in its videos' titles)
  const onDays = w => w.cards.some(c => c.when && days.has(c.when.mo + '-' + c.when.d));
  const right = w => cup ? (w.heading ? EBFU_HEAD.cup.test(w.heading) && !/АФЛ|ProCup/i.test(w.heading) : w.cards.length > 0 && w.cards.every(c => !c.comp || EBFU_HEAD.cup.test(c.comp)))
      && (days.size && w.cards.some(c => c.when) ? onDays(w) : w.heading ? +((w.heading.match(/(\d+)\s*кръг\s*$/i) || [])[1] || 0) === round : w.cards.every(c => c.round === round))
    : w.heading ? +((w.heading.match(/(\d+)\s*кръг\s*$/i) || [])[1] || 0) === round && EBFU_HEAD[league].test(w.heading)
    : w.cards.length > 0 && w.cards.every(c => c.round === round && (!c.comp || EBFU_HEAD[league].test(c.comp)));
  const tryComp = async c => {
    tried.add(c);
    const pg = await open(c);
    if (pg.toIndex) {   // the round page sent us to the start page: the session ended, or the choice wasn't kept
      const m = await ebfuFetch(EBFU_ARCHIVE, jar, keep, diag);
      return gone(m) ? 'expired' : null;
    }
    if (isLoginPage(pg.text, pg.url)) return 'expired';
    const w = ebfuWeek(pg.text);
    if (!right(w)) { diag.push(`competition ${c}: the page is "${w.heading || '?'}"`); return null; }
    if (w.layout !== 'cards' && (w.layout === 'titles' || /startPlayer/.test(pg.text))) inspect = { ...inspect, week: ebfuSketch(pg.text), layout: w.layout || 'none' };
    return { comp: c, w };
  };
  let got = null;
  if (comp && season) { got = await tryComp(comp); if (got === 'expired') return expired(); }
  if (!got) {
    const m = await readMenu();
    if (!m) return expired();
    if (!m.any) return { ok: false, relogin: true, error: "ebfu.net's video archive could not be read with this session. Connect again.", inspect };
    for (const c of m.cands.filter(c => !tried.has(c)).slice(0, cup ? 4 : 3)) { got = await tryComp(c); if (got === 'expired') return expired(); if (got) break; }
    if (!got) return { ok: true, season, comps, cards: [], none: 'round', session: jarStr(jar), inspect };
  }
  return { ok: true, season, comp: cup ? got.comp.split('-')[0] : got.comp, comps, heading: got.w.heading, cards: got.w.cards, layout: got.w.layout, session: jarStr(jar), inspect };
}

/* ---------------- /ebfu/history, /ebfu/doc: a member's own matches on ebfu.net ----------------
   ebfu.net's "История" (interfaceReferees/showHistory.php): the matches the member took part in, a season at a time
   (selectSeason). Each card: the competition and round, the day, the teams, the score, the stadium, the member's role,
   the clubs' videos, and the reports (the referee's report: showRefereeReport(id); the referee observer's:
   showFullObserverReport(id)). Read with the member's own session and sent back to the member only: nothing is kept. */
const EBFU_HISTORY = 'https://ebfu.net/interfaceReferees/showHistory.php';
// (the reports as ebfu.net's own window loads them; never a print page: ebfu.net ends the session that asks for one it does
// not allow)
const EBFU_DOCS = { ref: 'https://ebfu.net/doclads/showRefereeDoclad.php', ro: 'https://ebfu.net/reports/fullReportRO.php' };
// "Съб 5, Дек в 14:00" in the season "2026-2027" → "2026-12-05T14:00" (July to December: the season's first year)
function ebfuDay(text, season) {
  const w = String(text || '').match(/(\d{1,2}),\s*(\p{L}{3})\p{L}*\s*(?:в\s*(\d{1,2}):(\d{2}))?/u);
  const mo = w ? EBFU_MONTHS.indexOf(w[2].toLowerCase()) : -1, ys = String(season || '').match(/^(\d{4})-(\d{4})$/);
  if (mo < 0 || !ys) return '';
  const y = mo >= 6 ? +ys[1] : +ys[2], p = n => String(n).padStart(2, '0');
  return `${y}-${p(mo + 1)}-${p(+w[1])}` + (w[3] ? `T${p(+w[3])}:${w[4]}` : '');
}
export function ebfuHistory(html, asked) {
  const h = String(html);
  const seasons = [...h.matchAll(/<option\s+value="(\d{4}-\d{4})"([^>]*)>/g)].map(m => ({ v: m[1], on: /selected/.test(m[2]) }));
  // (the page marks the current season as chosen even when another one was asked for and shown: the asked one counts)
  const season = asked || (seasons.find(s => s.on) || seasons[seasons.length - 1] || {}).v || '';
  const matches = [];
  for (const c of h.split(/<div class="flex-col br10 p10[^"]*"[^>]*>/).slice(1)) {
    const divs = [...c.matchAll(/<div(?:\s+class="([^"]*)")?[^>]*>([^<]*)<\/div>/g)].map(m => ({ cls: m[1] || '', text: decodeEntities(m[2]).replace(/\s+/g, ' ').trim() }));
    const head = divs.find(d => /\d+\s*Кръг\s*$/i.test(d.text) || /\s-\s/.test(d.text) && !d.cls);
    const when = divs.find(d => /^\p{L}{2,3}\s+\d{1,2},\s*\p{L}{3}/u.test(d.text));
    const teams = divs.filter(d => /\bfw400\b/.test(d.cls) && d.text);
    if (teams.length < 2 || !head) continue;
    const score = divs.find(d => /\bfw500\b/.test(d.cls) && /^(\d+\s*-\s*\d+|-?)$/.test(d.text));
    const roleD = divs.find(d => /\bfw500\b/.test(d.cls) && /\p{L}{3}/u.test(d.text) && !teams.includes(d));
    const venue = divs.slice(divs.indexOf(teams[1]) + 1).find(d => d.text && !d.cls && d !== when);
    const hr = head.text.match(/^(.*?)\s*-\s*(\d+)\s*Кръг\s*$/i);
    const logos = [...c.matchAll(/<img\s+src="([^"]*teamLogo[^"]*)"/g)].map(m => m[1]);
    const ids = k => [...c.matchAll(new RegExp(k + '\\(\\s*(\\d+)\\s*\\)', 'g'))].map(m => m[1]);
    // any other report that opens the same way (a function with a number): its name and number, shown as an extra report
    // the referee's additional report: ebfu.net's icon addRDoclad<N>.png, 0 = none written yet (it can be), another number = written;
    // it opens with the form's button rAddDoclad=<number>
    const addN = (c.match(/addRDoclad(\d*)\.png/) || [])[1], add = addN != null && addN !== '0' && addN !== '' ? 'done' : addN != null ? 'can' : '';
    const addId = (c.match(/name="rAddDoclad"\s+value="(\d+)"/) || c.match(/value="(\d+)"[^>]*name="rAddDoclad"/) || [])[1] || '';
    const other = [...c.matchAll(/onclick="\s*(show\w+)\(\s*(\d+)\s*\)/g)].filter(m => !/^show(RefereeReport|FullObserverReport)$/.test(m[1])).map(m => ({ fn: m[1], id: m[2] }));
    matches.push({ comp: hr ? hr[1].trim() : head.text, round: hr ? +hr[2] : null, when: when ? when.text : '', day: ebfuDay(when && when.text, season),
      home: teams[0].text, away: teams[1].text, hlogo: logos[0] || '', alogo: logos[1] || '', score: score && score.text !== '-' ? score.text.replace(/\s+/g, '') : '',
      venue: venue ? venue.text : '', role: roleD ? roleD.text : '', videos: ebfuVideos(c).map(v => ({ url: v.url, by: v.by })),
      ref: ids('showRefereeReport')[0] || '', ro: ids('showFullObserverReport')[0] || '', add, addId, other });
  }
  return { seasons: seasons.map(s => s.v), season, matches };
}
async function ebfuHistoryRead(session, body, diag) {
  if (!session) return { ok: false, error: 'Connect ebfu.net first.' };
  const jar = jarFrom(session), keep = { keepSession: true }, season = /^\d{4}-\d{4}$/.test(String(body.season || '')) ? String(body.season) : '';
  const pg = await ebfuFetch(EBFU_HISTORY, jar, season ? { ...keep, method: 'POST', body: new URLSearchParams({ selectSeason: season }).toString(),
    contentType: 'application/x-www-form-urlencoded', referer: EBFU_HISTORY } : keep, diag);
  if (pg.toIndex || isLoginPage(pg.text, pg.url)) return { ok: false, expired: true, error: 'The ebfu.net session has expired. Connect again.' };
  const r = ebfuHistory(pg.text, season);
  if (!r.seasons.length) return { ok: false, error: "ebfu.net's history page could not be read.", inspect: ebfuSketch(pg.text) };
  return { ok: true, ...r, session: jarStr(jar) };
}
// a report, as ebfu.net draws it in its window: its HTML without scripts, event handlers or ebfu.net's close button
// (a <style> of its own stays: it is part of how the report is laid out)
// (the ticks stay: a tick box or a radio button is kept as it was marked, and a button drawn as a box — chBox1,
// checkedBoxBtn, checkButtonGreen — becomes a plain element with the same look)
const EBFU_BOX_CLASS = /\bclass\s*=\s*("[^"]*(?:check|chbox)[^"]*"|'[^']*(?:check|chbox)[^']*')/i;
export function ebfuDocClean(html) {
  const box = attrs => { const c = attrs.match(EBFU_BOX_CLASS), st = attrs.match(/\bstyle\s*=\s*("[^"]*"|'[^']*')/i); return c && `<span class=${c[1]}${st ? ` style=${st[1]}` : ''}>`; };
  return String(html)
    .replace(/<(script|iframe|object|embed)\b[\s\S]*?<\/\1>/gi, '')
    .replace(/<button\b((?:"[^"]*"|'[^']*'|[^>"'])*)>([\s\S]*?)<\/button>/gi, (m, attrs, inner) => { const b = box(attrs); return b ? `${b}${inner}</span>` : m; })
    .replace(/<input\b((?:"[^"]*"|'[^']*'|[^>"'])*)>/gi, (m, attrs) => {
      if (/\btype\s*=\s*["']?(?:checkbox|radio)\b/i.test(attrs)) return m;
      const b = box(attrs);
      return b ? `${b}</span>` : '';
    })
    .replace(/<\/?(script|iframe|object|embed|link|meta|base|button|form|textarea|select)\b[^>]*>/gi, '')
    .replace(/\s+on\w+\s*=\s*("[^"]*"|'[^']*'|[^\s>]+)/gi, '')
    .replace(/\s(href|src)\s*=\s*("|')\s*javascript:[^"']*\2/gi, '')
    .replace(/<a\b[^>]*printRefereeDoclad[^>]*>[\s\S]*?<\/a>/gi, '');
}
async function ebfuDocRead(session, body, diag) {
  if (!session) return { ok: false, error: 'Connect ebfu.net first.' };
  const kind = String(body.kind || ''), id = String(body.id || '');
  if (!EBFU_DOCS[kind] || !/^\d{1,12}$/.test(id)) return { ok: false, error: 'unknown report' };
  const jar = jarFrom(session);
  const pg = await ebfuFetch(EBFU_DOCS[kind], jar, { keepSession: true, method: 'POST', body: new URLSearchParams({ id }).toString(),
    contentType: 'application/x-www-form-urlencoded; charset=UTF-8', referer: EBFU_HISTORY,
    headers: { 'X-Requested-With': 'XMLHttpRequest', Accept: 'text/html, */*; q=0.01', Origin: 'https://ebfu.net' } }, diag);
  if (pg.toIndex || isLoginPage(pg.text, pg.url)) return { ok: false, expired: true, error: 'The ebfu.net session has expired. Connect again.' };
  if (!pg.text || pg.text.length < 200) return { ok: false, error: 'ebfu.net sent no report.' };
  return { ok: true, html: ebfuDocClean(pg.text), session: jarStr(jar) };
}

/* ---------------- /ebfu/main: the member's coming matches (ebfu.net's start page for referees) ----------------
   interfaceReferees/mainReferee.php, "Предстоящи събития": for each appointment (НАРЯД) the member's role, the day, the
   match card, and the referees' team (СЪДИЙСКА БРИГАДА: each one's photo, role, name, phone and e-mail, as ebfu.net
   shows them to the member). Read with the member's session and sent to the member only: nothing is kept. */
const EBFU_MAIN = 'https://ebfu.net/interfaceReferees/mainReferee.php';
const EBFU_ROLE_RE = /^(главен съдия|асистент съдия\s*\d?|четвърти съдия|резервен (?:асистент )?съдия|(?:асистент\s+)?вар|авар\s*\d?|видео асистент.*|съдийски наблюдател|наблюдател|делегат|комисар)$/i;
// the page's tags and classes only, without a word of its text (to see how a page is built without anyone's details)
export function ebfuShape(html, max = 6000) {
  return String(html).replace(/<(script|style)\b[\s\S]*?<\/\1>/gi, '').replace(/>[^<]+</g, '>·<')
    .replace(/\s(?:style|alt|title|value|onclick|data-[\w-]+)="[^"]*"/gi, '').replace(/\s(href|src)="([^"]*)"/gi, (m, a, v) => ` ${a}="${/^(tel|mailto):/i.test(v) ? v.slice(0, v.indexOf(':') + 1) + '…' : v.replace(/[?#].*$/, '').replace(/\d{3,}/g, 'N')}"`)
    .replace(/\s+/g, ' ').slice(0, max);
}
// how the page's buttons work, to learn how an appointment is confirmed there: the handlers, the forms' fields, the pages it
// links to and the addresses its scripts call. No text, value, name or number of the page is in it.
export function ebfuHow(html) {
  const h = String(html), uniq = (re, f) => [...new Set([...h.matchAll(re)].map(f))].slice(0, 80);
  const safe = t => decodeEntities(String(t)).replace(/(['"`])((?:(?!\1)[^\\]|\\.)*)\1/g, (m, q, v) => /^[\w#.\/&?=:-]{1,80}$/.test(v) && !/@/.test(v) ? q + v.replace(/\d+/g, 'N') + q : q + '…' + q)
    .replace(/\p{Script=Cyrillic}+/gu, '·').replace(/[\w.+-]+@[\w.-]+/g, '·').replace(/\d{2,}/g, 'N').replace(/\s+/g, ' ').trim();
  return {
    on: uniq(/\son\w+\s*=\s*("[^"]*"|'[^']*')/gi, m => safe(m[1].slice(1, -1)).slice(0, 160)),
    links: uniq(/\shref\s*=\s*["']([^"'?#]+\.php)/gi, m => safe(m[1]).slice(0, 120)),
    scripts: uniq(/<script[^>]*\ssrc\s*=\s*["']([^"'?]+)/gi, m => m[1].slice(0, 120)),
    forms: uniq(/<form\b[^>]*>/gi, m => safe((m[0].match(/action\s*=\s*["']([^"'?]*)/i) || [])[1] || '-')),
    fields: uniq(/<(?:input|select|textarea|button)\b[^>]*>/gi, m => ['name', 'type', 'id', 'class'].map(a => (m[0].match(new RegExp('\\s' + a + '\\s*=\\s*["\']([\\w -]*)', 'i')) || [])[1] || '').join('|').replace(/\d{2,}/g, 'N')),
    code: [...h.matchAll(/<script\b(?![^>]*\ssrc)[^>]*>([\s\S]*?)<\/script>/gi)].map(m => safe(m[1].replace(/\/\*[\s\S]*?\*\/|^\s*\/\/.*$/gm, ''))).filter(t => /\.php|ajax|post/i.test(t)).join(' ¶ ').slice(0, 14000),
  };
}
export function ebfuMain(html) {
  const h = String(html), up = h.split(/Предстоящи събития/)[1];
  if (up == null) return { ok: false, coming: [] };
  const body = up.split(/Последна среща/)[0];
  if (/Няма намерени събития/i.test(body)) return { ok: true, coming: [] };
  const coming = [];
  for (const part of body.split(/>\s*НАРЯД\s*</i).slice(1)) {
    const textOf = s => decodeEntities(s.replace(/<[^>]+>/g, ' ')).replace(/\s+/g, ' ').trim();
    const [top, crew = ''] = part.split(/СЪДИЙСКА\s+БРИГАДА/i);
    const tokens = [...top.matchAll(/>([^<]+)</g)].map(m => decodeEntities(m[1]).replace(/\s+/g, ' ').trim()).filter(Boolean);
    const role = tokens.find(t => EBFU_ROLE_RE.test(t)) || '';
    const longDay = tokens.find(t => /\d{4}\s*г\./.test(t)) || '';
    // the match card: the same as in История
    const card = (ebfuHistory('<div class="flex-col br10 p10">' + top, ebfuSeasonOf(longDay)).matches || [])[0] || null;
    const kits = [...top.matchAll(/<img\s+src="([^"]*(?:shirt|kit|ekip|tshirt|uniform)[^"]*)"/gi)].map(m => m[1]);
    const people = [];
    // each referee: a photo, then the role, the name ("Име Презиме Фамилия - гр.Град"), the phone and the e-mail
    for (const p of crew.split(/(?=<img\s)/i).slice(1)) {
      const photo = (p.match(/^<img\s+[^>]*src="([^"]+)"/i) || [])[1] || '';
      if (/teamLogo|icon|logo|\.svg/i.test(photo)) continue;
      const ts = [...p.matchAll(/>([^<]+)</g)].map(m => decodeEntities(m[1]).replace(/\s+/g, ' ').trim()).filter(Boolean);
      const pr = ts.find(t => EBFU_ROLE_RE.test(t)) || '';
      const tel = ((p.match(/href="tel:([^"]+)"/i) || [])[1] || ts.find(t => /^\+?[\d\s()-]{8,}$/.test(t)) || '').trim();
      const mail = ((p.match(/href="mailto:([^"?]+)/i) || [])[1] || (textOf(p).match(/[\w.+-]+@[\w-]+(?:\.[\w-]+)+/) || [])[0] || '').trim();
      const name = ts.find(t => t !== pr && !/@/.test(t) && !/^\+?[\d\s()-]{6,}$/.test(t) && /\p{L}{2,}\s+\p{L}{2,}/u.test(t)) || '';
      if (!name && !pr) continue;
      const nm = name.match(/^(.*?)\s*-\s*(гр\.|с\.)\s*(.+)$/);
      people.push({ role: pr, name: nm ? nm[1] : name, town: nm ? nm[3] : '', photo: /^https?:\/\/ebfu\.net\//.test(photo) ? photo : photo ? new URL(photo, EBFU_MAIN).toString() : '', tel, mail });
    }
    coming.push({ role, day: longDay, card, kits, people });
  }
  return { ok: true, coming, shape: coming.some(c => !c.people.length || !c.card) ? ebfuShape(body) : undefined };
}
// "Събота 21, Ное 2026 г. в 14:30 часа" → the season it is in ("2026-2027")
function ebfuSeasonOf(s) {
  const m = String(s || '').match(/(\d{1,2}),\s*(\p{L}{3})\p{L}*\s+(\d{4})/u); if (!m) return '';
  const mo = EBFU_MONTHS.indexOf(m[2].toLowerCase()), y = +m[3];
  return mo >= 6 ? `${y}-${y + 1}` : `${y - 1}-${y}`;
}
async function ebfuMainRead(session, diag, how) {
  if (!session) return { ok: false, error: 'Connect ebfu.net first.' };
  const jar = jarFrom(session);
  const pg = await ebfuFetch(EBFU_MAIN, jar, { keepSession: true }, diag);
  if (pg.toIndex || isLoginPage(pg.text, pg.url)) return { ok: false, expired: true, error: 'The ebfu.net session has expired. Connect again.' };
  const r = ebfuMain(pg.text);
  if (!r.ok) return { ok: false, error: "ebfu.net's page of coming matches could not be read.", shape: ebfuShape(pg.text, 3000) };
  return { ...r, how: how ? ebfuHow(pg.text) : undefined, session: jarStr(jar) };
}

/* ---------------- /ebfu/photo: the member's own profile photo in ebfu.net ----------------
   The photo at the top of ebfu.net's start page for referees (beside the member's name), fetched with the member's own
   session and handed to the member's browser, which keeps it as their profile photo on the site. A page where no photo is
   found sends back its tags only (no names). */
const EBFU_PHOTO_SKIP = /logo|icon|\.svg|header|calendar|refereeLast|addRDoclad|Doclad|shirt|kit|playerBackground|bg\.|background|flag|teamLogo/i;
export function ebfuPhotoSrc(html) {
  const top = String(html).split(/Предстоящи събития|Последна среща/)[0];
  const srcs = ebfuPics(top).filter(s => !EBFU_PHOTO_SKIP.test(s) && !/^data:/i.test(s));
  const best = srcs.find(s => /referee|photo|avatar|user|profile|people|person|member|ref/i.test(s)) || srcs.find(s => /\.(jpe?g|png|webp)(\?|$)/i.test(s)) || '';
  return best ? new URL(best, EBFU_MAIN).toString() : ebfuPhotoOfCrew(html);
}
// every picture's address in a piece of the page: <img> (any quotes, or put off with data-src) and CSS backgrounds
const ebfuPics = html => [...String(html).matchAll(/<img\b[^>]*?\s(?:data-)?src\s*=\s*(?:"([^"]+)"|'([^']+)'|([^\s"'>]+))|url\(\s*(?:&quot;|["'])?([^"')&]+)/gi)].map(m => decodeEntities(m[1] || m[2] || m[3] || m[4]).trim()).filter(Boolean);
// no photo at the top: the one beside the member's own name in the referees' team of a coming match, when exactly one
// name there is theirs (first and last name; the team's cards have the middle name too)
function ebfuPhotoOfCrew(html) {
  const ends = n => { const w = String(n || '').toLowerCase().split(/\s+/).filter(Boolean); return w.length > 1 ? w[0] + ' ' + w[w.length - 1] : ''; };
  const me = ends(ebfuName(html));
  if (!me) return '';
  const main = ebfuMain(html), mine = (main.coming || []).map(c => c.people.filter(p => ends(p.name) === me)).filter(l => l.length === 1).map(l => l[0]);
  if (new Set(mine.map(p => p.name.toLowerCase())).size !== 1) return '';
  return (mine.find(p => p.photo && !EBFU_PHOTO_SKIP.test(p.photo)) || {}).photo || '';
}
async function ebfuPhotoRead(session, diag) {
  if (!session) return { ok: false, error: 'Connect ebfu.net first.' };
  const jar = jarFrom(session);
  const pg = await ebfuFetch(EBFU_MAIN, jar, { keepSession: true }, diag);
  if (pg.toIndex || isLoginPage(pg.text, pg.url)) return { ok: false, expired: true, error: 'The ebfu.net session has expired. Connect again.' };
  const src = ebfuPhotoSrc(pg.text), name = ebfuName(pg.text);
  if (!src) return { ok: false, none: true, name, error: 'No photo on ebfu.net.',
    shape: 'pictures: ' + ebfuPics(pg.text.split(/Предстоящи събития/)[0]).map(s => s.replace(/[?#].*$/, '').replace(/\d{3,}/g, 'N').slice(0, 120)).join(' ') + ' | ' + ebfuShape(pg.text.split(/Предстоящи събития/)[0].replace(/<svg\b[\s\S]*?<\/svg>/gi, ''), 2500) };
  if (!/^https:\/\/(www\.)?ebfu\.net\//i.test(src) || isStartPage(src)) return { ok: false, error: 'The photo is not on ebfu.net.' };
  const r = await fetch(src, { headers: { ...BROWSER_HEADERS, Accept: 'image/*', Cookie: jarStr(jar), Referer: EBFU_MAIN }, redirect: 'manual', signal: AbortSignal.timeout(10000) });
  const type = (r.headers.get('content-type') || '').split(';')[0].trim();
  if (!r.ok || !/^image\/(jpeg|png|webp|gif)$/.test(type)) return { ok: false, error: 'ebfu.net did not send the photo (' + r.status + ', ' + (type || 'no type') + ', ' + src.replace(/^https:\/\/[^/]+/, '').replace(/\d{3,}/g, 'N') + ').' };
  const buf = new Uint8Array(await r.arrayBuffer());
  if (buf.length > 3 * 1024 * 1024) return { ok: false, error: 'The photo is too large.' };
  let bin = ''; for (let i = 0; i < buf.length; i += 0x8000) bin += String.fromCharCode.apply(null, buf.subarray(i, i + 0x8000));
  return { ok: true, name, type, data: btoa(bin), session: jarStr(jar) };
}


/* ---------------- /drive/video: a Google Drive clip, for the page's own player ----------------
   Google Drive hands a file shared "anyone with the link" to a server, but refuses it to a page of another site (it
   turns away the requests a browser marks cross-site), and its own embedded player can't zoom, slow down or step frame
   by frame. So the page's player gets the file from here: streamed as it plays, with seeking (Range), never stored.
   Only the Drive files of the site's own videos are served (the database says which, without showing anything else:
   video_drive_ok), so this is no open proxy for any Drive file. */
const DRIVE_OK_SECONDS = 6 * 3600;
/* ---------------- /ebfu/file: a club's full-match recording, relayed ----------------
   The page plays ebfu.net's videos straight from ebfu.net; when that connection keeps failing (a jump far into a
   match), the player asks here instead. ebfu.net is asked for the file a piece at a time (8 MB, each piece tried
   three times), so no single answer has to run for long; the browser asks for the next piece as it plays. Only
   ebfu.net's video links, and only from this site's own pages. */
const EBFU_FILE = /^https:\/\/ebfu\.net\/videoFile\.php\?stream_token=[\w.-]{6,200}$/;
const EBFU_PIECE = 8 * 1024 * 1024;
async function ebfuUpstream(u, range, method = 'GET') {
  let last = null;
  for (let i = 0; i < 3; i++) {
    const ac = new AbortController(), t = setTimeout(() => ac.abort(), 20000);   // (the time for the answer to start, not for the whole piece)
    try {
      const r = await fetch(u, { method, headers: { ...BROWSER_HEADERS, Accept: '*/*', Referer: 'https://ebfu.net/', ...(range ? { Range: range } : {}) }, signal: ac.signal });
      clearTimeout(t);
      if (r.status === 200 || r.status === 206 || r.status === 416) return r;
      last = r;
    } catch (e) { clearTimeout(t); last = null; }
    await new Promise(res => setTimeout(res, 400 * (i + 1)));
  }
  return last;
}
async function handleEbfuFile(request, url) {
  if (request.method !== 'GET' && request.method !== 'HEAD') return text('Method not allowed', 405);
  const u = url.searchParams.get('u') || '';
  if (!EBFU_FILE.test(u)) return text('Not an ebfu.net video', 400);
  const site = request.headers.get('Sec-Fetch-Site');
  if (site && site !== 'same-origin' && site !== 'none') return text('Only from this site', 403);
  const asked = request.headers.get('Range') || '', m = asked.match(/^bytes=(\d+)-(\d*)$/);
  const a = m ? +m[1] : 0, z = m && m[2] ? Math.min(+m[2], a + EBFU_PIECE - 1) : a + EBFU_PIECE - 1;
  const up = await ebfuUpstream(u, `bytes=${a}-${z}`, request.method);
  if (!up) return text('ebfu.net did not answer', 502);
  if (!(up.status === 200 || up.status === 206 || up.status === 416)) return text('ebfu.net answered ' + up.status, 502);
  const h = new Headers();
  for (const k of ['Content-Type', 'Content-Length', 'Content-Range', 'Last-Modified', 'ETag']) { const v = up.headers.get(k); if (v) h.set(k, v); }
  if (!/^(video|audio)\//i.test(h.get('Content-Type') || '')) h.set('Content-Type', 'video/mp4');
  h.set('Accept-Ranges', 'bytes');
  h.set('Cache-Control', 'private, max-age=3600');
  h.set('X-Content-Type-Options', 'nosniff');
  return new Response(request.method === 'HEAD' ? null : up.body, { status: up.status, headers: h });
}
/* ---------------- /ebfu/clip: one moment of a club's full-match recording ----------------
   A recording is the whole match in one file: several GB, with an index of all of it to be read before anything shows,
   so going from one moment to the next took very long on a phone. This answers with a small MP4 of the moment alone
   (u: the recording, a–b: seconds into it), its time starting at a. The pictures and the sound are not touched: they lie
   next to each other in the recording, so that part of it is passed on as it is, after a short index written for it.
   k=1: it starts at the key frame before a, so its first picture shows at once (it is that much longer).
   The recording's index is read in one go and kept (here and in Cloudflare's cache), so only the first moment of a match
   waits for it. warm=1: the moment is only got ready — its first CLIP_FIRST bytes are kept in the cache too, so that it
   starts at once when it is opened — and nothing of it goes to the phone; the answer is { ok } or { ok: false, why }.
   A recording it can't do this with (another kind of file): 415, and the page plays the whole recording, as before. */
const CLIP_MAX = 15 * 60, CLIP_BYTES = 400e6, CLIP_FIRST = 4 * 1024 * 1024, CLIP_MOOV = 24e6;
const clipNo = m => Object.assign(new Error(m), { clip: true });
const clipCat = list => { let n = 0; for (const x of list) n += x.length; const o = new Uint8Array(n); n = 0; for (const x of list) { o.set(x, n); n += x.length; } return o; };
const clipView = u => new DataView(u.buffer, u.byteOffset, u.byteLength);
const clipU32 = (...n) => { const o = new Uint8Array(n.length * 4), v = clipView(o); n.forEach((x, i) => v.setUint32(i * 4, x >>> 0)); return o; };
const clipBox = (type, ...parts) => { const body = clipCat(parts); return clipCat([clipU32(body.length + 8), Uint8Array.from(type, c => c.charCodeAt(0)), body]); };
function clipHead(b, o) {   // a box's size and type at o
  const v = clipView(b); let size = v.getUint32(o), head = 8;
  if (size === 1) { size = v.getUint32(o + 8) * 4294967296 + v.getUint32(o + 12); head = 16; }
  return { size, head, type: String.fromCharCode(b[o + 4], b[o + 5], b[o + 6], b[o + 7]) };
}
// read(at, length) gives that part of the file (shorter at its end); it is asked for 64 KB or more, so small neighbours come along
export function clipReader(read) {
  let blocks = [];
  return async (at, len) => {
    const hit = blocks.find(b => at >= b.at && at + len <= b.at + b.d.length);
    if (hit) return hit.d.subarray(at - hit.at, at - hit.at + len);
    const d = await read(at, Math.max(len, 65536));
    if (d.length < len) throw clipNo('the file ends early');
    blocks = [{ at, d }, ...blocks].slice(0, 8);
    return d.subarray(0, len);
  };
}
// the recording's index: where the tables of its picture and sound are, with the short ones read
export async function clipIndex(read, total) {
  const rd = clipReader(read);
  const kids = async (at, end) => {
    const out = {};
    while (at + 8 <= end) {
      const h = clipHead(await rd(at, Math.min(16, end - at)), 0);
      if (h.size === 0) h.size = end - at;
      if (h.size < h.head || at + h.size > end) throw clipNo('a broken box ' + h.type);
      (out[h.type] = out[h.type] || []).push({ at: at + h.head, len: h.size - h.head, box: at, size: h.size });
      at += h.size;
      if (h.type === 'moov') break;
    }
    return out;
  };
  const top = await kids(0, total), moov = top.moov && top.moov[0];
  if (!moov) throw clipNo('no index');
  if (read.whole) await read.whole(moov.box, moov.size);   // (the index in one go: its tables are then read from memory)
  const mk = await kids(moov.at, moov.at + moov.len);
  if (mk.mvex) throw clipNo('a fragmented file');
  const whole = async (b, max = 6e6) => { if (b.size > max) throw clipNo('a table too long'); return (await rd(b.box, b.size)).slice(); };
  const mvhd = await whole(mk.mvhd[0]), mv = clipView(mvhd), tracks = [];
  for (const t of mk.trak || []) {
    const tk = await kids(t.at, t.at + t.len), md = await kids(tk.mdia[0].at, tk.mdia[0].at + tk.mdia[0].len);
    const hdlr = await whole(md.hdlr[0]), kind = String.fromCharCode(...hdlr.subarray(16, 20));
    if ((kind !== 'vide' && kind !== 'soun') || tracks.some(x => x.kind === kind)) continue;
    const mi = await kids(md.minf[0].at, md.minf[0].at + md.minf[0].len), st = await kids(mi.stbl[0].at, mi.stbl[0].at + mi.stbl[0].len);
    const mdhd = await whole(md.mdhd[0]), scale = clipView(mdhd).getUint32(mdhd[8] === 1 ? 28 : 20);
    // where its own time starts (an edit list: empty time first, then the start in the track)
    let shift = 0, wait = 0;
    const el = tk.edts && (await kids(tk.edts[0].at, tk.edts[0].at + tk.edts[0].len)).elst;
    if (el) {
      const e = await whole(el[0]), v = clipView(e), n = v.getUint32(12), w = e[8] === 1 ? 20 : 12;
      const rows = Array.from({ length: Math.min(n, 4) }, (_, i) => { const o = 16 + i * w;
        return w === 12 ? [v.getUint32(o), v.getInt32(o + 4)] : [Number(v.getBigUint64(o)), Number(v.getBigInt64(o + 8))]; });
      if (rows[0] && rows[0][1] === -1) wait = rows.shift()[0] / mv.getUint32(mvhd[8] === 1 ? 28 : 20);
      if (rows.length > 1 || n > 4) throw clipNo('an edited file');
      if (rows[0]) shift = rows[0][1];
    }
    const chunks = (st.stco || st.co64)[0], sz = clipView((await rd(st.stsz[0].at + 4, 8)).slice()), cn = clipView((await rd(chunks.at + 4, 4)).slice()).getUint32(0);
    tracks.push({ kind, scale, shift, wait, wide: !st.stco, stsz: st.stsz[0], same: sz.getUint32(0), count: sz.getUint32(4), stco: chunks, chunks: cn, tkhd: await whole(tk.tkhd[0]), mdhd, hdlr,
      mhd: await whole((mi.vmhd || mi.smhd || mi.nmhd)[0]), dinf: await whole(mi.dinf[0]), stsd: await whole(st.stsd[0]),
      stts: await whole(st.stts[0]), stsc: await whole(st.stsc[0]), ctts: st.ctts ? await whole(st.ctts[0]) : null, stss: st.stss ? await whole(st.stss[0]) : null });
  }
  if (!tracks.some(t => t.kind === 'vide')) throw clipNo('no picture');
  return { mvhd, tracks };
}
// the samples of a table of runs (stts, ctts) for samples from..to, as runs again
function clipRuns(t, from, to) {
  const v = clipView(t), n = v.getUint32(12), out = [];
  for (let i = 0, s = 0; i < n && s < to; i++) {
    const c = v.getUint32(16 + i * 8), x = Math.max(s, from), y = Math.min(s + c, to);
    if (y > x) out.push(y - x, v.getUint32(20 + i * 8));
    s += c;
  }
  return out;
}
// the time of the key frame at or before a (seconds into the recording): a moment starting there shows its first picture at
// once; one starting between two key frames has to load and decode everything from the one before it first
export function clipKeyAt(ix, a) {
  const t = ix.tracks.find(x => x.kind === 'vide');
  if (!t.stss) return a;
  const stts = clipView(t.stts), n = stts.getUint32(12), k = clipView(t.stss), m = k.getUint32(12), t0 = Math.round((a - t.wait) * t.scale) + t.shift;
  const shown = s => { let x = 0, time = 0;
    for (let i = 0; i < n; i++) { const c = stts.getUint32(16 + i * 8), d = stts.getUint32(20 + i * 8); if (x + c > s) { time += (s - x) * d; break; } x += c; time += c * d; }
    return time + (t.ctts ? (clipRuns(t.ctts, s, s + 1)[1] | 0) : 0); };
  let lo = 0, hi = m - 1, best = -1;
  while (lo <= hi) { const mid = (lo + hi) >> 1, at = shown(k.getUint32(16 + mid * 4) - 1); if (at <= t0) { best = at; lo = mid + 1; } else hi = mid - 1; }
  const at = best < 0 ? a : (best - t.shift) / t.scale + t.wait;
  return at >= 0 && a - at < 12 ? at : a;
}
// the moment a–b: the index of its own (head) and the part of the recording to send after it (from, size)
export async function clipBuild(read, ix, a, b) {
  const picks = (await Promise.all(ix.tracks.map(async t => {
    const stts = clipView(t.stts), n = stts.getUint32(12), { same, count } = t;
    const t0 = Math.round((a - t.wait) * t.scale) + t.shift, t1 = Math.round((b - t.wait) * t.scale) + t.shift;
    const at = want => {   // the last sample starting at or before a time of the track
      let s = 0, time = 0;
      for (let i = 0; i < n; i++) {
        const c = stts.getUint32(16 + i * 8), d = stts.getUint32(20 + i * 8);
        if (d && time + c * d > want) { const k = Math.max(0, Math.floor((want - time) / d)); return { s: s + k, time: time + k * d }; }
        s += c; time += c * d;
      }
      return { s, time };
    };
    const first = at(Math.max(0, t0)), last = Math.min(count, at(Math.max(0, t1)).s + 2);
    if (first.s >= count) { if (t.kind === 'vide') throw clipNo('after the end'); return null; }   // (the sound ends sooner: the picture alone)
    let from = first.s;
    if (t.kind === 'soun') from = Math.max(0, from - 2);   // (a little before, for the decoder to start cleanly)
    else {
      if (t.stss) {                                        // back to the key frame
        const k = clipView(t.stss), m = k.getUint32(12); let lo = 0, hi = m - 1, best = 1;
        // (a frame is shown later than it is decoded: the key frame must be shown by then too)
        while (lo <= hi) { const mid = (lo + hi) >> 1, s = k.getUint32(16 + mid * 4); if (s - 1 <= from) { best = s; lo = mid + 1; } else hi = mid - 1; }
        const shown = s => { let x = 0, time = 0;
          for (let i = 0; i < n; i++) { const c = stts.getUint32(16 + i * 8), d = stts.getUint32(20 + i * 8); if (x + c > s) { time += (s - x) * d; break; } x += c; time += c * d; }
          return time + (t.ctts ? (clipRuns(t.ctts, s, s + 1)[1] | 0) : 0); };
        if (hi > 0 && shown(best - 1) > t0) best = k.getUint32(16 + (hi - 1) * 4);
        from = best - 1;
      }
    }
    let time = 0, s = 0;
    for (let i = 0; i < n && s < from; i++) { const c = Math.min(stts.getUint32(16 + i * 8), from - s); time += c * stts.getUint32(20 + i * 8); s += c; }
    // the chunks they are in
    const sc = clipView(t.stsc), rows = sc.getUint32(12), parts = [];
    let sample = 0;
    for (let i = 0; i < rows && sample < last; i++) {
      const c0 = sc.getUint32(16 + i * 12), per = sc.getUint32(20 + i * 12), desc = sc.getUint32(24 + i * 12), c1 = i + 1 < rows ? sc.getUint32(28 + i * 12) : t.chunks + 1;
      if (!per) throw clipNo('an empty chunk');
      let c = c0;
      if (sample + (c1 - c0) * per <= from) { sample += (c1 - c0) * per; continue; }
      if (from > sample) { const skip = Math.floor((from - sample) / per); c += skip; sample += skip * per; }
      for (; c < c1 && sample < last; c++, sample += per) parts.push({ c, first: sample, x: Math.max(sample, from), y: Math.min(sample + per, last), desc });
    }
    if (!parts.length) throw clipNo('no samples');
    const s0 = parts[0].first, w = t.wide ? 8 : 4, cN = parts[parts.length - 1].c - parts[0].c + 1;
    const [sb, cb] = await Promise.all([same ? null : read(t.stsz.at + 12 + s0 * 4, (last - s0) * 4), read(t.stco.at + 8 + (parts[0].c - 1) * w, cN * w)]);
    const sizes = same ? null : clipView(sb), size = i => same || sizes.getUint32((i - s0) * 4), co = clipView(cb);
    for (const p of parts) {
      const o = (p.c - parts[0].c) * w;
      p.at = t.wide ? co.getUint32(o) * 4294967296 + co.getUint32(o + 4) : co.getUint32(o);
      for (let i = p.first; i < p.x; i++) p.at += size(i);
      p.end = p.at; for (let i = p.x; i < p.y; i++) p.end += size(i);
    }
    return { t, from, last, time, parts, size, t0: Math.max(0, t0) };
  }))).filter(Boolean);
  let lo = Infinity, hi = 0;
  for (const p of picks) for (const c of p.parts) { lo = Math.min(lo, c.at); hi = Math.max(hi, c.end); }
  if (hi - lo > CLIP_BYTES) throw clipNo('its parts are far from each other');
  const dur = Math.round((b - a) * 1000), full = new Uint8Array(4);
  const make = base => {
    const traks = picks.map(({ t, from, last, time, parts, size, t0 }) => {
      const tkhd = t.tkhd.slice(), mdhd = t.mdhd.slice(), n = last - from;
      const tv = clipView(tkhd), dv = clipView(mdhd), long = [];
      tkhd[8] === 1 ? (tv.setUint32(36, 0), tv.setUint32(40, dur)) : tv.setUint32(28, dur);
      const stts = clipRuns(t.stts, from, last); let md = 0; for (let i = 0; i < stts.length; i += 2) md += stts[i] * stts[i + 1];
      mdhd[8] === 1 ? (dv.setUint32(32, 0), dv.setUint32(36, md)) : dv.setUint32(24, md);
      const stsz = new Uint8Array(12 + n * 4), sv = clipView(stsz); sv.setUint32(8, n);
      for (let i = 0; i < n; i++) sv.setUint32(12 + i * 4, size(from + i));
      const stsc = []; parts.forEach((p, i) => { const l = stsc.length; if (!l || stsc[l - 2] !== p.y - p.x || stsc[l - 1] !== p.desc) stsc.push(i + 1, p.y - p.x, p.desc); });
      const tables = [t.stsd, clipBox('stts', full, clipU32(stts.length / 2, ...stts))];
      if (t.ctts) { const r = clipRuns(t.ctts, from, last); tables.push(clipBox('ctts', t.ctts.subarray(8, 12), clipU32(r.length / 2, ...r))); }
      if (t.stss) { const v = clipView(t.stss), m = v.getUint32(12); for (let i = 0; i < m; i++) { const s = v.getUint32(16 + i * 4) - 1; if (s >= last) break; if (s >= from) long.push(s - from + 1); } tables.push(clipBox('stss', full, clipU32(long.length, ...long))); }
      tables.push(clipBox('stsc', full, clipU32(stsc.length / 3, ...stsc)), clipBox('stsz', stsz), clipBox('stco', full, clipU32(parts.length, ...parts.map(p => p.at - lo + base))));
      return clipBox('trak', tkhd, clipBox('edts', clipBox('elst', full, clipU32(1, dur, Math.max(0, t0 - time), 0x10000))),
        clipBox('mdia', mdhd, t.hdlr, clipBox('minf', t.mhd, t.dinf, clipBox('stbl', ...tables))));
    });
    const mvhd = ix.mvhd.slice(), mv = clipView(mvhd);
    mvhd[8] === 1 ? (mv.setUint32(28, 1000), mv.setUint32(32, 0), mv.setUint32(36, dur)) : (mv.setUint32(20, 1000), mv.setUint32(24, dur));
    return clipCat([clipBox('ftyp', Uint8Array.from('isom\0\0\x02\0isomiso2mp41', c => c.charCodeAt(0))), clipBox('moov', mvhd, ...traks), clipU32(hi - lo + 8), Uint8Array.from('mdat', c => c.charCodeAt(0))]);
  };
  return { head: make(make(0).length), from: lo, size: hi - lo };
}
const CLIP_IX = new Map();   // the indexes read last, for the next moments of the same matches
const clipCache = () => typeof caches !== 'undefined' ? caches.default : null;
const clipKey = k => new Request('https://refvideos.pages.dev/__ebfu_clip/2/' + k);
const clipPut = (k, body, h) => { const c = clipCache(); return c ? c.put(clipKey(k), new Response(body, { headers: { 'Cache-Control': 'public, max-age=21600', ...h } })).catch(() => {}) : Promise.resolve(); };
// a recording's reader and its index (the index's bytes come from the cache when another moment has read them already)
async function clipOpen(u, id, ctx) {
  const remote = async (at, len) => {
    const r = await ebfuUpstream(u, `bytes=${at}-${at + len - 1}`);
    if (!r || r.status !== 206) { if (r && r.body) r.body.cancel().catch(() => {}); if (r && r.status === 200) throw clipNo('no ranges'); throw new Error('ebfu.net did not answer'); }
    remote.total = Number((r.headers.get('Content-Range') || '').split('/')[1]) || remote.total;
    return new Uint8Array(await r.arrayBuffer());
  };
  const have = [];   // the parts in memory: { at, d }
  const read = async (at, len) => {
    const h = have.find(p => at >= p.at && at + len <= p.at + p.d.length) || have.find(p => p.end && at >= p.at && at < p.at + p.d.length);
    return h ? h.d.subarray(at - h.at, at - h.at + len) : remote(at, Math.min(len, remote.total - at));
  };
  const c = clipCache(), hit = c && await c.match(clipKey(id + '/index'));
  if (hit) {
    remote.total = Number(hit.headers.get('X-Total'));
    const box = Number(hit.headers.get('X-At')), d = new Uint8Array(await hit.arrayBuffer());
    // (the index alone: a file of one box, at its place in the recording)
    const moved = async (at, len) => read(at + box, len);
    have.push({ at: box, d, end: true });
    const ix = await clipIndex(moved, d.length);
    for (const t of ix.tracks) { t.stsz.at += box; t.stco.at += box; }
    return { read, ix };
  }
  const start = await remote(0, 262144);
  if (!remote.total) throw clipNo('no length');
  have.push({ at: 0, d: start });
  read.whole = async (at, len) => {
    if (len > CLIP_MOOV) return;
    const d = at + len <= start.length ? start.slice(at, at + len) : await remote(at, len);
    if (d.length < len) throw clipNo('the file ends early');
    have.unshift({ at, d, end: true });
    ctx.waitUntil(clipPut(id + '/index', d, { 'X-At': String(at), 'X-Total': String(remote.total) }));
  };
  return { read, ix: await clipIndex(read, remote.total) };
}
async function clipOf(u, a, b, key0, ctx) {
  const id = [...new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(u)))].map(x => x.toString(16).padStart(2, '0')).join('');
  const key = `${id}/${a}-${b}${key0 ? '-k' : ''}`, cache = clipCache(), hit = cache && await cache.match(clipKey(key));
  if (hit) return { key, head: new Uint8Array(await hit.arrayBuffer()), from: Number(hit.headers.get('X-From')), size: Number(hit.headers.get('X-Size')) };
  let o = CLIP_IX.get(id);
  if (!o) {
    o = clipOpen(u, id, ctx);
    CLIP_IX.set(id, o); o.catch(() => CLIP_IX.delete(id));
    if (CLIP_IX.size > 4) CLIP_IX.delete(CLIP_IX.keys().next().value);
  }
  const { read, ix } = await o, c = await clipBuild(read, ix, key0 ? clipKeyAt(ix, a) : a, b);
  ctx.waitUntil(clipPut(key, c.head, { 'X-From': String(c.from), 'X-Size': String(c.size) }));
  return { key, ...c };
}
// the start of a moment into the cache, so it needn't come from ebfu.net when the moment is opened
async function clipWarm(u, c) {
  const cache = clipCache();
  if (!cache || await cache.match(clipKey(c.key + '/first'))) return;
  const r = await ebfuUpstream(u, `bytes=${c.from}-${c.from + Math.min(c.size, CLIP_FIRST) - 1}`);
  if (r && r.status === 206) await clipPut(c.key + '/first', await r.arrayBuffer());
}
export async function handleEbfuClip(request, url, ctx) {
  if (request.method !== 'GET' && request.method !== 'HEAD') return text('Method not allowed', 405);
  const u = url.searchParams.get('u') || '', a = Number(url.searchParams.get('a')), b = Number(url.searchParams.get('b'));
  if (!EBFU_FILE.test(u)) return text('Not an ebfu.net video', 400);
  if (!(a >= 0 && b > a && b - a <= CLIP_MAX)) return text('Not a moment', 400);
  const site = request.headers.get('Sec-Fetch-Site');
  if (site && site !== 'same-origin' && site !== 'none') return text('Only from this site', 403);
  const warm = url.searchParams.has('warm'), say = o => new Response(JSON.stringify(o), { headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' } });
  let c;
  try { c = await clipOf(u, a, b, url.searchParams.has('k'), ctx); if (warm) { await clipWarm(u, c); return say({ ok: true, size: c.size }); } }
  catch (e) { if (warm) return say({ ok: false, whole: !!(e.clip || e instanceof TypeError || e instanceof RangeError), why: String(e.message).slice(0, 200) });
    return e.clip || e instanceof TypeError || e instanceof RangeError ? text('Not a recording to cut: ' + e.message, 415) : text(e.message, 502); }
  const hl = c.head.length, total = hl + c.size, m = (request.headers.get('Range') || '').match(/^bytes=(\d*)-(\d*)$/), part = m && (m[1] || m[2]);
  const h = new Headers({ 'Content-Type': 'video/mp4', 'Accept-Ranges': 'bytes', 'Cache-Control': 'private, max-age=3600', 'X-Content-Type-Options': 'nosniff' });
  let x = 0, y = total - 1;
  if (part) {
    if (m[1]) { x = +m[1]; if (m[2]) y = Math.min(y, +m[2]); } else x = Math.max(0, total - +m[2]);
    if (x > y) { h.set('Content-Range', 'bytes */' + total); return new Response(null, { status: 416, headers: h }); }
    y = Math.min(y, x + EBFU_PIECE - 1);
  }
  // the start got ready ahead: from the cache (a part shorter than asked for: the player asks for the rest itself)
  let first = null;
  if (part && request.method === 'GET' && y >= hl && x < hl + Math.min(c.size, CLIP_FIRST)) {
    const cache = clipCache(), hit = cache && await cache.match(clipKey(c.key + '/first'));
    if (hit) { first = new Uint8Array(await hit.arrayBuffer()); if (x < hl + first.length) y = Math.min(y, hl + first.length - 1); else first = null; }
  }
  if (part) h.set('Content-Range', `bytes ${x}-${y}/${total}`);
  h.set('Content-Length', String(y - x + 1));
  const status = part ? 206 : 200;
  if (request.method === 'HEAD') return new Response(null, { status, headers: h });
  if (y < hl) return new Response(c.head.slice(x, y + 1), { status, headers: h });
  if (first) return new Response(clipCat([c.head.subarray(Math.min(x, hl)), first.subarray(Math.max(0, x - hl), y - hl + 1)]), { status, headers: h });
  const up = await ebfuUpstream(u, `bytes=${c.from + Math.max(0, x - hl)}-${c.from + y - hl}`);
  if (!up || up.status !== 206) return text('ebfu.net did not answer', 502);
  if (x >= hl) return new Response(up.body, { status, headers: h });
  const { readable, writable } = typeof FixedLengthStream !== 'undefined' ? new FixedLengthStream(y - x + 1) : new TransformStream();
  const done = (async () => { const w = writable.getWriter(); await w.write(c.head.slice(x)); w.releaseLock(); await up.body.pipeTo(writable); })().catch(() => {});
  if (ctx && ctx.waitUntil) ctx.waitUntil(done);
  return new Response(readable, { status, headers: h });
}
// what ebfu.net answers for a recording: the start, and the place where playing failed (at: 0–1 of the file)
async function ebfuProbe(u, at) {
  if (!EBFU_FILE.test(u)) return { ok: false, error: 'not an ebfu.net video' };
  const one = async range => {
    const t0 = Date.now(), ac = new AbortController(), tm = setTimeout(() => ac.abort(), 25000);
    try {
      const r = await fetch(u, { headers: { ...BROWSER_HEADERS, Accept: '*/*', Range: range }, signal: ac.signal });
      const head = Date.now() - t0;
      let got = 0; const rd = r.body && r.body.getReader();
      if (rd) { while (got < 262144) { const c = await rd.read(); if (c.done) break; got += c.value.length; } try { await rd.cancel(); } catch {} }
      clearTimeout(tm);
      return { range, status: r.status, ms: head, readMs: Date.now() - t0, got, type: r.headers.get('content-type'), length: r.headers.get('content-length'),
        contentRange: r.headers.get('content-range'), acceptRanges: r.headers.get('accept-ranges'), server: r.headers.get('server') };
    } catch (e) { clearTimeout(tm); return { range, error: e.name === 'AbortError' ? 'no answer in 25 s' : e.message, ms: Date.now() - t0 }; }
  };
  const first = await one('bytes=0-262143');
  const total = Number(((first.contentRange || '').match(/\/(\d+)$/) || [])[1]) || Number(first.length) || 0;
  const tries = [first];
  if (total) {
    const off = Math.floor(total * Math.min(Math.max(at, 0), 1));
    tries.push(await one(`bytes=${off}-`), await one(`bytes=${off}-${off + 262143}`), await one(`bytes=${Math.max(0, total - 262144)}-`));
  }
  return { ok: true, total, tries };
}

/* ---------------- /clip/<member>/<file>?token=...: an uploaded clip or a clip's picture ----------------
   The file of the private `videos` bucket, opened with the signed link Supabase gave the member. Supabase answers a signed
   link without telling the browser to keep the file, so every viewing was downloaded from there again; from here the
   browser keeps it for a year (a file never changes at its address), and Cloudflare keeps a copy, so the next member's
   viewing isn't read from Supabase either. The link itself is checked with Supabase each time (one byte). */
const CLIP_FILE = /^\/clip\/([0-9a-f-]{36}\/(?:thumbs\/)?[A-Za-z0-9._-]{1,200}\.(?:mp4|webm|mov|jpg|webp))$/;
const FILE_FILL = new Map();   // the files being copied to the cache now
export async function handleClip(request, url, ctx) {
  if (request.method !== 'GET' && request.method !== 'HEAD') return text('Method not allowed', 405);
  const path = (url.pathname.match(CLIP_FILE) || [])[1], token = url.searchParams.get('token') || '';
  if (!path || !/^[\w-]+\.[\w-]+\.[\w-]+$/.test(token)) return text('Not a clip', 400);
  const site = request.headers.get('Sec-Fetch-Site');
  if (site && site !== 'same-origin' && site !== 'none') return text('Only from this site', 403);
  const src = `${SB_URL}/storage/v1/object/sign/videos/${path}?token=${token}`;
  const ask = range => fetch(src, { headers: range ? { Range: range } : {} });
  const asked = request.headers.get('Range'), range = asked && /^bytes=(\d+-\d*|-\d+)$/.test(asked) ? asked : '';
  const answer = r => {
    const h = new Headers({ 'Accept-Ranges': 'bytes', 'Cache-Control': 'private, max-age=31536000, immutable', 'X-Content-Type-Options': 'nosniff' });
    for (const k of ['Content-Type', 'Content-Length', 'Content-Range', 'ETag', 'Last-Modified']) { const v = r.headers.get(k); if (v) h.set(k, v); }
    if (r.status !== 200 && r.status !== 206) h.set('Cache-Control', 'no-store');
    if (request.method === 'HEAD' && r.body) r.body.cancel().catch(() => {});
    return new Response(request.method === 'HEAD' ? null : r.body, { status: r.status, headers: h });
  };
  let ok;
  try { ok = await ask('bytes=0-0'); } catch (e) { return text('The clip could not be read: ' + e.message, 502); }
  if (ok.body) ok.body.cancel().catch(() => {});
  if (ok.status !== 206 && ok.status !== 200) return text('The link is not valid any more', ok.status >= 500 ? 502 : 403);
  const cache = clipCache(), key = 'https://refvideos.pages.dev/__clip/1/' + path;
  const kept = () => cache.match(new Request(key, { headers: range ? { Range: range } : {} }));
  if (cache) {
    try {
      let hit = await kept();
      if (!hit) {
        let fill = FILE_FILL.get(path);
        if (!fill) {
          fill = (async () => {
            const r = await ask('');
            if (r.status !== 200) { if (r.body) r.body.cancel().catch(() => {}); return; }
            const h = new Headers({ 'Cache-Control': 'public, max-age=2592000' });
            for (const k of ['Content-Type', 'Content-Length', 'ETag', 'Last-Modified']) { const v = r.headers.get(k); if (v) h.set(k, v); }
            await cache.put(key, new Response(r.body, { headers: h }));
          })().finally(() => FILE_FILL.delete(path));
          FILE_FILL.set(path, fill);
          if (ctx && ctx.waitUntil) ctx.waitUntil(fill.catch(() => {}));
        }
        await fill;
        hit = await kept();
      }
      if (hit) return answer(hit);
    } catch (e) {}   // (no copy: straight from Supabase)
  }
  try { return answer(await ask(range)); } catch (e) { return text('The clip could not be read: ' + e.message, 502); }
}

async function handleDriveVideo(request, url, env, ctx) {
  if (request.method !== 'GET' && request.method !== 'HEAD') return text('Method not allowed', 405);
  const id = url.searchParams.get('id') || '';
  if (!/^[\w-]{10,100}$/.test(id)) return text('Not a Google Drive file id', 400);
  if (!(await driveVideoOk(id, env, ctx))) return text('Not a video of this site', 403);
  const headers = { 'User-Agent': UA, Accept: '*/*' };
  const range = request.headers.get('Range');
  if (range && /^bytes=\d*-\d*$/.test(range)) headers.Range = range;
  let up;
  try {
    up = await fetch('https://drive.usercontent.google.com/download?id=' + encodeURIComponent(id) + '&export=download&confirm=t',
      { method: request.method, headers, redirect: 'follow' });
  } catch (e) { return text('Google Drive did not answer: ' + e.message, 502); }
  const type = up.headers.get('Content-Type') || '';
  // a refusal comes back as a web page (quota, a file made private): the page then falls back to Drive's own player
  if (!(up.status === 200 || up.status === 206) || /text\/html/i.test(type)) return text('Google Drive refused the file (' + up.status + ')', up.status === 404 ? 404 : 502);
  const h = new Headers();
  for (const k of ['Content-Type', 'Content-Length', 'Content-Range', 'Last-Modified', 'ETag']) { const v = up.headers.get(k); if (v) h.set(k, v); }
  if (!/^(video|audio)\//i.test(type)) h.set('Content-Type', 'video/mp4');
  h.set('Accept-Ranges', 'bytes');
  h.set('Cache-Control', 'private, max-age=3600');
  h.set('Content-Disposition', 'inline');
  h.set('X-Content-Type-Options', 'nosniff');
  return new Response(request.method === 'HEAD' ? null : up.body, { status: up.status, headers: h });
}
async function driveVideoOk(id, env, ctx) {
  const cache = typeof caches !== 'undefined' ? caches.default : null;
  const key = new Request('https://refvideos.pages.dev/__drive_ok/' + encodeURIComponent(id), { method: 'GET' });
  if (cache) { const hit = await cache.match(key); if (hit) return (await hit.text()) === '1'; }
  const base = env.SUPABASE_URL || SB_URL, k = env.SUPABASE_ANON_KEY || env.SUPABASE_PUBLISHABLE_KEY || SB_KEY;
  let ok;
  try {
    const r = await fetch(base + '/rest/v1/rpc/video_drive_ok', { method: 'POST', headers: { apikey: k, 'Content-Type': 'application/json' },
      body: JSON.stringify({ p_id: id }), signal: AbortSignal.timeout(8000) });
    if (!r.ok) return false;
    ok = (await r.json()) === true;
  } catch (e) { return false; }
  if (cache) ctx.waitUntil(cache.put(key, new Response(ok ? '1' : '0', { headers: { 'Cache-Control': 'public, max-age=' + (ok ? DRIVE_OK_SECONDS : 300) } })));
  return ok;
}

/* ---------------- /drive/list: the videos in a shared Google Drive folder ---------------- */
// Google's own embeddable folder view lists a public folder's files and subfolders without any API key.
const DRIVE_VIDEO = /\.(mp4|m4v|mov|webm|mkv|avi|wmv|mpe?g|3gp|flv|mts|m2ts|ts)$/i;
const driveFolderId = u => { const m = String(u || '').match(/\/folders\/([\w-]{10,})/) || String(u || '').match(/[?&]id=([\w-]{10,})/); return m ? m[1] : (/^[\w-]{10,}$/.test(String(u || '')) ? String(u) : null); };
const unhtml = t => String(t || '').replace(/<[^>]*>/g, '').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;|&#x27;/g, "'").replace(/\s+/g, ' ').trim();
export function parseDriveFolder(html) {
  const files = [], folders = [], seen = new Set();
  const title = unhtml((String(html).match(/<title>([\s\S]*?)<\/title>/i) || [])[1]).replace(/\s*[-–]\s*Google Drive\s*$/i, '');
  // one entry per file / subfolder: <div class="flip-entry" id="entry-ID"> … <a href=".../file/d/ID/..."> … <div class="flip-entry-title">NAME</div>
  const chunks = String(html).split(/<div[^>]+class="flip-entry"/i).slice(1);
  for (const c of chunks) {
    const f = c.match(/\/file\/d\/([\w-]{10,})/), d = c.match(/\/drive\/(?:u\/\d+\/)?folders\/([\w-]{10,})/);
    const name = unhtml((c.match(/class="flip-entry-title"[^>]*>([\s\S]*?)<\/div>/i) || [])[1]);
    const id = f ? f[1] : d ? d[1] : null;
    if (!id || seen.has(id)) continue;
    seen.add(id);
    (f ? files : folders).push({ id, name });
  }
  if (!chunks.length) {        // a changed page layout: fall back to the links alone
    for (const m of String(html).matchAll(/\/file\/d\/([\w-]{10,})/g)) if (!seen.has(m[1])) { seen.add(m[1]); files.push({ id: m[1], name: '' }); }
    for (const m of String(html).matchAll(/\/drive\/(?:u\/\d+\/)?folders\/([\w-]{10,})/g)) if (!seen.has(m[1])) { seen.add(m[1]); folders.push({ id: m[1], name: '' }); }
  }
  return { title, files, folders };
}
async function handleDrive(request, env) {
  if (request.method !== 'POST') return json({ ok: false, error: 'POST only' }, 405);
  const member = await checkMember(request.headers.get('Authorization') || '', env);
  if (!member.ok) return json({ ok: false, error: member.error }, 401);
  let body;
  try { body = await request.json(); } catch { return json({ ok: false, error: 'bad request' }, 400); }
  const root = driveFolderId(body.url);
  if (!root) return json({ ok: false, error: 'That is not a Google Drive folder link.' }, 400);
  // the folder and its subfolders, breadth first: up to 40 folders and 500 videos
  const out = [], queue = [{ id: root, path: '' }], done = new Set();
  let rootTitle = '', skipped = 0, failed = 0;
  while (queue.length && done.size < 40 && out.length < 500) {
    const { id, path } = queue.shift();
    if (done.has(id)) continue;
    done.add(id);
    let html;
    try {
      const r = await fetch('https://drive.google.com/embeddedfolderview?id=' + encodeURIComponent(id), { headers: BROWSER_HEADERS, signal: AbortSignal.timeout(12000) });
      if (!r.ok) { failed++; if (id === root) return json({ ok: false, error: r.status === 404 ? 'Folder not found — is it shared as "Anyone with the link"?' : 'Google Drive answered ' + r.status }); continue; }
      html = await r.text();
    } catch (e) { failed++; if (id === root) return json({ ok: false, error: 'Google Drive did not answer: ' + e.message }); continue; }
    const p = parseDriveFolder(html);
    if (id === root) rootTitle = p.title;
    if (id === root && !p.files.length && !p.folders.length && /accounts\.google\.com|ServiceLogin/i.test(html))
      return json({ ok: false, error: 'The folder is private. In Google Drive choose Share → General access → "Anyone with the link", then try again.' });
    for (const f of p.files) {
      if (f.name && !DRIVE_VIDEO.test(f.name)) { skipped++; continue; }
      out.push({ id: f.id, name: f.name, folder: path, url: 'https://drive.google.com/file/d/' + f.id + '/view' });
    }
    for (const d of p.folders) queue.push({ id: d.id, path: (path ? path + ' / ' : '') + (d.name || 'folder') });
  }
  return json({ ok: true, folder: rootTitle, files: out.slice(0, 500), skipped, folders: done.size, failed, more: queue.length > 0 || out.length >= 500 });
}

/* ---------------- helpers ---------------- */
function json(obj, status = 200, maxAge = 0) {
  return new Response(JSON.stringify(obj), { status, headers: {
    'Content-Type': 'application/json; charset=utf-8', 'Access-Control-Allow-Origin': '*',
    'Cache-Control': maxAge ? `public, max-age=${maxAge}` : 'no-store' } });
}
function text(msg, status) {
  return new Response(msg, { status, headers: { 'Content-Type': 'text/plain; charset=utf-8', 'Access-Control-Allow-Origin': '*' } });
}
