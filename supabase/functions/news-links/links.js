// Google News article links → the articles' own addresses. Plain JS so it can be tested with Node.
// A Google News RSS link (news.google.com/rss/articles/CBMi…) is an encoded id. Old ids carry the address inside; new
// ones (with "AU_yqL") only Google's decoder can turn into it, and it answers "too many requests" to servers (search
// engines turn them away too), so the article is found by its headline in the outlet's own feed: its RSS / Atom feed
// or its news sitemap, which list the newest articles with their headlines and addresses.

// "https://news.google.com/rss/articles/CBMi…?oc=5" → "CBMi…"
export const googleId = link => {
  const m = String(link || '').match(/^https:\/\/news\.google\.com\/(?:rss\/)?articles\/([\w-]+)/);
  return m ? m[1] : null;
};

// an old id carries the address itself
export function oldIdUrl(id) {
  try {
    const b64 = id.replace(/-/g, '+').replace(/_/g, '/');
    const bin = atob(b64 + '='.repeat((4 - (b64.length % 4)) % 4));
    if (bin.includes('AU_yqL')) return null;
    const m = bin.match(/https?:\/\/[\x21-\x7e]+/);
    return m ? m[0] : null;
  } catch { return null; }
}

export const goodUrl = u => typeof u === 'string' && /^https?:\/\/[^\s/]+\.[^\s/]+/.test(u) && !/^https?:\/\/news\.google\.com\//.test(u);

/* ───────── the outlet's own feed ───────── */
const ENT = { amp: '&', quot: '"', apos: "'", lt: '<', gt: '>', nbsp: ' ' };
const unent = s => String(s).replace(/&(#x?[\da-f]+|\w+);/gi, (m, e) => e[0] === '#' ? String.fromCodePoint(e[1] === 'x' || e[1] === 'X' ? parseInt(e.slice(2), 16) : Number(e.slice(1))) : (ENT[e.toLowerCase()] ?? m));
const cdata = s => unent(String(s || '').replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1').replace(/<[^>]+>/g, ' ')).replace(/\s+/g, ' ').trim();
export const words = s => String(s).toLowerCase().replace(/ё/g, 'е').replace(/[^\p{L}\p{N}]+/gu, ' ').trim().split(' ').filter(w => w.length > 1);

// the outlets Google names without their address
export const SITES = { 'BBC': ['bbc.co.uk', 'bbc.com'], 'ESPN': ['espn.com', 'espn.co.uk'], 'Sky Sports': ['skysports.com'],
  'London Evening Standard': ['standard.co.uk'], 'TNT Sports': ['tntsports.co.uk'], 'The New York Times': ['nytimes.com'], 'Diario AS': ['as.com'],
  'beIN SPORTS': ['beinsports.com'], 'Football Italia': ['football-italia.net'], 'Premier League': ['premierleague.com'], 'The Guardian': ['theguardian.com'],
  'The Independent': ['independent.co.uk'], 'The Sun': ['thesun.co.uk'], 'Sports Illustrated': ['si.com'], 'Mundo Deportivo': ['mundodeportivo.com'],
  'The Mirror': ['mirror.co.uk'], 'talkSPORT': ['talksport.com'], 'Reuters': ['reuters.com'], 'NBC Sports': ['nbcsports.com'], 'MARCA': ['marca.com'],
  'Football365': ['football365.com'], 'France 24': ['france24.com'],
  'Novsport': ['novsport.com'], 'ФОКУС': ['focus-news.net'], 'БНР Новини': ['bnr.bg'], 'БНР': ['bnr.bg'], 'БНТ Новини': ['bntnews.bg'],
  'Делник БГ': ['delnik.bg'], 'Арена Спорт': ['arenasport.bg'], 'Таралеж: Истината има значение': ['taralej.com'], 'bTV Спорт': ['btvsport.bg'],
  'Тема Спорт': ['temasport.com'], 'Утро Русе': ['utroruse.com'], 'Пловдив Нюз': ['plovdivnews.bg'], 'Вестник "ДУМА"': ['duma.bg'], 'Webcafe': ['webcafe.bg'],
  'БТА': ['bta.bg'], 'Вестник Борба': ['borbabg.com'], 'Евроком': ['eurocom.bg'], 'Стандарт нюз': ['standartnews.com'], 'Bgonair': ['bgonair.bg'],
  'Palms Sport': ['palms-sport.com'], 'KotaSport': ['kotasport.com'], 'вестник Струма': ['struma.bg'], 'Вестник СТРУМА – Вестникът на югозападна България': ['struma.bg'],
  'Пловдив Прес': ['plovdivpress.bg'], 'ФАКТИ.БГ': ['fakti.bg'], 'Арена Спорт.': ['arenasport.bg'], 'БГНЕС': ['bgnes.bg'], 'TrafficNews': ['trafficnews.bg'],
  'webcafe': ['webcafe.bg'], 'ПИРИНСКО - НОВИНИ ОТ ЮГОЗАПАДНА БЪЛГАРИЯ': ['pirinsko.com'] };
// where an outlet's articles are: its address when Google gives one ("Blitz.bg", "https://novini247.com/"), else the known one
export function outletSite(src) {
  const s = String(src || '').trim();
  const addr = s.toLowerCase().replace(/^https?:\/\//, '').replace(/\/.*$/, '').replace(/^www\./, '').replace(/\.+$/, '');   // ("Arenasport.bg.")
  if (/^[\w-]+(\.[\w-]+)*\.[a-z]{2,}$/.test(addr)) return addr;
  return SITES[s] ? SITES[s][0] : null;
}
// the feeds a page announces: <link rel="alternate" type="application/rss+xml" href="…">
export function feedLinks(html, base) {
  const out = [];
  for (const m of String(html).matchAll(/<link\b[^>]*>/gi)) {
    const tag = m[0];
    if (!/rel=["']?alternate/i.test(tag) || !/type=["']?application\/(?:rss|atom)\+xml/i.test(tag)) continue;
    const href = (tag.match(/href=["']([^"']+)["']/i) || [])[1];
    if (!href) continue;
    try { const u = new URL(unent(href), base).toString(); if (!out.includes(u) && !/comments/i.test(u)) out.push(u); } catch { /* skip */ }
  }
  return out;
}
// a feed's articles: RSS <item>, Atom <entry>, or a news sitemap's <url> with <news:title>
export function feedItems(xml) {
  const x = String(xml), out = [];
  for (const m of x.matchAll(/<item\b[\s\S]*?<\/item>/gi)) {
    const t = cdata((m[0].match(/<title\b[^>]*>([\s\S]*?)<\/title>/i) || [])[1]);
    const l = cdata((m[0].match(/<link\b[^>]*>([\s\S]*?)<\/link>/i) || [])[1]) || cdata((m[0].match(/<guid\b[^>]*>([\s\S]*?)<\/guid>/i) || [])[1]);
    if (t && /^https?:\/\//.test(l)) out.push({ title: t, url: l });
  }
  for (const m of x.matchAll(/<entry\b[\s\S]*?<\/entry>/gi)) {
    const t = cdata((m[0].match(/<title\b[^>]*>([\s\S]*?)<\/title>/i) || [])[1]);
    const l = unent((m[0].match(/<link\b[^>]*href=["']([^"']+)["']/i) || [])[1] || '');
    if (t && /^https?:\/\//.test(l)) out.push({ title: t, url: l });
  }
  for (const m of x.matchAll(/<url>[\s\S]*?<\/url>/gi)) {
    const t = cdata((m[0].match(/<news:title>([\s\S]*?)<\/news:title>/i) || [])[1]);
    const l = cdata((m[0].match(/<loc>([\s\S]*?)<\/loc>/i) || [])[1]);
    if (t && /^https?:\/\//.test(l)) out.push({ title: t, url: l });
  }
  return out;
}
// An article's address spells its headline in Latin letters ("…/sirius-stana-shampion-na-shvetsiya-za-parvi-pat-…",
// "…/samo-dve-tochki-deliat-nikola-colov-ot-vyrha-…-915061"), each site its own way (ц: ts / c, я: ya / ia, ъ: a / y, щ:
// sht / st): the headline is transliterated, and both are compared by their words' consonants, which those choices don't
// change. Used for a sitemap that lists addresses without headlines.
const TR = { а: 'a', б: 'b', в: 'v', г: 'g', д: 'd', е: 'e', ж: 'zh', з: 'z', и: 'i', й: 'y', к: 'k', л: 'l', м: 'm', н: 'n', о: 'o', п: 'p', р: 'r', с: 's',
  т: 't', у: 'u', ф: 'f', х: 'h', ц: 'ts', ч: 'ch', ш: 'sh', щ: 'sht', ъ: 'a', ь: 'y', ю: 'yu', я: 'ya', ё: 'yo' };
export const translit = s => String(s).toLowerCase().replace(/[а-яё]/g, c => TR[c] ?? c);
export const skel = w => w.replace(/sht/g, 'st').replace(/tz|ts/g, 'c').replace(/zh|j/g, 'z').replace(/ch/g, 'c').replace(/sh/g, 's').replace(/kh/g, 'h')
  .replace(/w/g, 'v').replace(/x/g, 'ks').replace(/[aeiouy]/g, '').replace(/(.)\1+/g, '$1');
// the words of an address's longest segment ("1000001337" and the like left out)
export function slugWords(url) {
  let path = ''; try { path = decodeURIComponent(new URL(url).pathname); } catch { return []; }
  const seg = path.split('/').map(p => p.replace(/\.[a-z]{2,5}$/i, '')).sort((a, b) => (b.match(/[-_]/g) || []).length - (a.match(/[-_]/g) || []).length)[0] || '';
  return translit(seg).split(/[-_~.]+/).filter(w => w && !/^\d+$/.test(w) && !/\d{4,}/.test(w));
}
// how well an address's words follow a headline's: most of the address's words are in the headline (an address may cut the
// headline short), and they are a fair share of it
export function slugScore(title, url) {
  const A = new Set(words(translit(title)).map(skel).filter(w => w.length >= 2));
  const S = slugWords(url).map(skel).filter(w => w.length >= 2);
  if (S.length < 3 || A.size < 3) return 0;
  const n = S.filter(w => A.has(w)).length;
  return n >= 3 && n / A.size >= 0.4 ? n / S.length : 0;
}
// a sitemap: an index of sitemaps, or a list of addresses (with their headlines when it's a news sitemap)
export const sitemapChildren = xml => /<sitemapindex/i.test(xml) ? [...String(xml).matchAll(/<sitemap>[\s\S]*?<loc>([\s\S]*?)<\/loc>/gi)].map(m => cdata(m[1])).filter(u => /^https?:\/\//.test(u)) : [];
export function sitemapItems(xml, max = 5000) {
  const out = [];
  for (const m of String(xml).matchAll(/<url>[\s\S]*?<\/url>/gi)) {
    if (out.length >= max) break;
    const l = cdata((m[0].match(/<loc>([\s\S]*?)<\/loc>/i) || [])[1]);
    if (/^https?:\/\//.test(l)) out.push({ title: cdata((m[0].match(/<news:title>([\s\S]*?)<\/news:title>/i) || [])[1]), url: l });
  }
  return out;
}
// the children of a sitemap index worth reading: news sitemaps, then this month's ("sitemap_news_2026_11.xml",
// "…/2026-11…"), then the sport ones (bnr.bg's "…/cms-sitemap/sport"), else the last ones listed (usually the newest);
// never the galleries, the tags or the authors
export function pickChildren(urls, now = new Date()) {
  const y = now.getUTCFullYear(), m = now.getUTCMonth() + 1, mm = String(m).padStart(2, '0');
  const month = new RegExp(`${y}[-_/]?(?:${mm}|${m})(?![0-9])`);
  const ok = urls.filter(u => !/galler|video|tag|author|categor|image|page|static|program/i.test(u));
  const news = ok.filter(u => /news/i.test(u) && !/\d{4}/.test(u)), dated = ok.filter(u => month.test(u)), sport = ok.filter(u => /sport|futbol|football/i.test(u));
  const pick = news.length || dated.length ? [...news, ...dated] : sport;
  return [...new Set(pick.length ? pick : ok.slice(-2))].slice(0, 2);
}
// the feed's (or sitemap's) article with the same headline (word for word, give or take a word or two); for an address
// listed without its headline, the address's words (slugScore)
export const matchItem = (items, title) => matchPrepared(prepItems(items), title);
// (each item's words worked out once, for all the articles of an outlet)
export const prepItems = items => items.filter(it => goodUrl(it.url)).map(it => it.title ? { url: it.url, T: new Set(words(it.title)) }
  : { url: it.url, S: slugWords(it.url).map(skel).filter(w => w.length >= 2) });
export function matchPrepared(items, title) {
  const A = new Set(words(title));
  if (A.size < 3) return null;
  let best = null, score = 0;
  for (const it of items) if (it.T) {
    let n = 0; for (const w of it.T) if (A.has(w)) n++;
    const s = n / Math.max(A.size, it.T.size);
    if (s >= 0.8 && s > score) { best = it.url; score = s; }
  }
  if (best) return best;
  const K = new Set(words(translit(title)).map(skel).filter(w => w.length >= 2));
  if (K.size < 3) return null;
  for (const it of items) if (it.S && it.S.length >= 3) {
    let n = 0; for (const w of it.S) if (K.has(w)) n++;
    if (n < 3 || n / K.size < 0.4) continue;
    const s = n / it.S.length;
    if (s >= 0.75 && s > score) { best = it.url; score = s; }
  }
  return best;
}
// the feed's article with the same headline (word for word, give or take a word or two)
export function matchTitle(items, title) {
  const A = new Set(words(title));
  if (A.size < 3) return null;
  let best = null, score = 0;
  for (const it of items) {
    const T = new Set(words(it.title));
    let n = 0; for (const w of T) if (A.has(w)) n++;
    const s = n / Math.max(A.size, T.size);
    if (s >= 0.8 && s > score && goodUrl(it.url)) { best = it.url; score = s; }
  }
  return best;
}
// the football feeds of outlets whose home page announces none, or only its general news
export const FEEDS = {
  'bbc.co.uk': ['https://feeds.bbci.co.uk/sport/football/rss.xml', 'https://feeds.bbci.co.uk/sport/rss.xml'],
  'skysports.com': ['https://www.skysports.com/rss/12040', 'https://www.skysports.com/rss/11095'],
  'espn.com': ['https://www.espn.com/espn/rss/soccer/news'], 'theguardian.com': ['https://www.theguardian.com/football/rss'],
  'independent.co.uk': ['https://www.independent.co.uk/sport/football/rss'], 'thesun.co.uk': ['https://www.thesun.co.uk/sport/football/feed/'],
  'mirror.co.uk': ['https://www.mirror.co.uk/sport/football/?service=rss'], 'talksport.com': ['https://talksport.com/football/feed/'],
  'standard.co.uk': ['https://www.standard.co.uk/sport/football/rss'], 'football365.com': ['https://www.football365.com/feed'],
  'goal.com': ['https://www.goal.com/en/feeds/news?fmt=rss'],
};
// the sitemaps robots.txt names: news sitemaps (the last two days, with headlines) first
export function robotsSitemaps(txt) {
  const all = [...String(txt).matchAll(/^\s*sitemap:\s*(\S+)/gim)].map(m => m[1]).filter(u => /^https?:\/\//.test(u));
  return [...all.filter(u => /news/i.test(u)), ...all.filter(u => !/news/i.test(u))].filter((u, i, a) => a.indexOf(u) === i);
}
// where to look for an outlet's feed when its home page doesn't say
export const siteHosts = site => site.split('.').length > 2 ? [site] : [site, 'www.' + site, 'sport.' + site];   // (the bare address first: football24.bg has no www)
export const feedGuesses = site => {
  const hosts = siteHosts(site);
  return hosts.flatMap(h => ['/rss', '/feed', '/rss.xml', '/sitemap-news.xml', '/news-sitemap.xml'].map(p => `https://${h}${p}`));
};
