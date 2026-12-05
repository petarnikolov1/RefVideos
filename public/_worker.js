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
//   /drive/video?id=...           a Google Drive clip of the site's own videos, streamed (with seeking) to the page's
//                                 own player: Google gives the file to a server but refuses it to another site's page.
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
  async fetch(request, env, ctx) {
    const url = new URL(request.url);
    if (url.pathname === '/feed') return handleFeed(request, url, ctx);
    if (url.pathname === '/extract') return handleExtract(request, url, ctx);
    if (url.pathname === '/selftest') return handleSelftest(url, ctx);
    if (url.pathname === '/logo') return handleLogo(request, url, ctx);
    if (url.pathname === '/ebfu/file') return handleEbfuFile(request, url);
    if (url.pathname.startsWith('/ebfu/')) return handleEbfu(request, url, env);
    if (url.pathname === '/drive/list') return handleDrive(request, env);
    if (url.pathname === '/drive/video') return handleDriveVideo(request, url, env, ctx);
    if (url.pathname === '/config.json') {
      return json({ supabaseUrl: env.SUPABASE_URL || '', supabaseKey: env.SUPABASE_ANON_KEY || env.SUPABASE_PUBLISHABLE_KEY || '' }, 200, 300);
    }
    return env.ASSETS.fetch(request);
  },
};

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
    if (url.pathname === '/ebfu/probe') return json(await ebfuProbe(String(body.url || ''), Number(body.at) || 0));
  } catch (e) { return json({ ok: false, error: 'ebfu.net: ' + (e.name === 'TimeoutError' ? 'no answer in time' : e.message), diag }); }
  return json({ ok: false, error: 'unknown action' }, 404);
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
