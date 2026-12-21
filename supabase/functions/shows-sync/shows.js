// Gong.bg's (Diema Sport's) shows about the Premier League and the Bundesliga. Gong doesn't put them on YouTube (the
// rights), only on gong.bg, each with a vbox7 player that plays on other sites too. Found through gong.bg's search and
// shown with their round on Results. La Liga and Serie A have no such show on Gong (their rights are with MAX Sport).
export const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0 Safari/537.36';
export const SEASON_START = Date.UTC(2026, 6, 1);   // shows aired before this belong to last season

// key: saved as football_shows.show; q: gong.bg's search; path: where gong.bg files the show; rx: a title of the show
export const SHOWS = [
  { key: 'eng-review', league: 'eng.1', path: 'anglia', q: 'Обзор на кръга във Висшата лига',
    rx: /^обзор(?:ът)? на кръга (?:във|в) (?:английската )?висша(?:та)? лига/i },
  { key: 'eng-sunday', league: 'eng.1', path: 'anglia', q: 'Неделен обзор на Висшата лига',
    rx: /^неделен обзор (?:на|във|в) (?:английската )?висша(?:та)? лига/i },
  { key: 'eng-talk', league: 'eng.1', path: 'anglia', q: 'Премиър лийг токшоу',
    rx: /^(?:прем(?:и|ие)[ъе]р\s*л[иі]й[гк]?|premier\s*league)\s*(?:ток\s*-?\s*шоу|talk\s*-?\s*show)/i },
  { key: 'ger-talk', league: 'ger.1', path: 'germania', q: 'Бундеслига токшоу',
    rx: /^(?:бундеслига|bundesliga)\s*(?:ток\s*-?\s*шоу|talk\s*-?\s*show)/i },
  { key: 'ger-weekly', league: 'ger.1', path: 'germania', q: 'Седмично в Бундеслигата',
    rx: /^седмично в бундеслигата/i },
];

const unent = s => String(s || '').replace(/&quot;/g, '"').replace(/&#0?39;|&apos;/g, "'").replace(/&bdquo;/g, '„').replace(/&ldquo;/g, '“')
  .replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/\s+/g, ' ').trim();
// gong.bg's search page → [{ id, url, title, length }]
export function parseSearch(html) {
  const out = [], seen = new Set();
  for (const part of String(html).split(/class="thumb-cont"/).slice(1)) {
    const m = part.match(/^\s*href="(https:\/\/gong\.bg\/[^"]+?-(\d{5,}))"\s+title="([^"]+)"/);
    if (!m || seen.has(m[2])) continue;
    seen.add(m[2]);
    const head = part.split(/class="info-cont"/)[0];
    const len = (head.match(/duration-label[\s\S]*?<span>\s*([\d:]+)\s*<\/span>/) || [])[1] || '';
    out.push({ id: m[2], url: m[1], title: unent(m[3]), length: len });
  }
  return out;
}
// an episode's page → { vbox, descr }
export function parseEpisode(html) {
  const vbox = (String(html).match(/vbox7\.com\/emb\/external\.php\?vid=([0-9a-z]{6,})/i) || [])[1] || null;
  const descr = unent((String(html).match(/<meta property="og:description"\s+content="([^"]*)"/) || [])[1]).slice(0, 400) || null;
  return { vbox, descr };
}
// "Премиър лийг токшоу (9.12.2026)" → 2026-12-09
export function titleDate(title) {
  const m = String(title).match(/(?<!\d)(\d{1,2})\.(\d{1,2})\.(20\d\d)(?!\d)/);
  if (!m) return null;
  const d = new Date(Date.UTC(Number(m[3]), Number(m[2]) - 1, Number(m[1])));
  return d.getUTCDate() === Number(m[1]) && d.getUTCMonth() === Number(m[2]) - 1 ? d.toISOString().slice(0, 10) : null;
}
// "(14 кръг, 7.12.2026)", "(27-и кръг", "обзор на изиграния 15-и кръг" → the round
export function roundIn(text) {
  const m = String(text || '').match(/(?<!\d)(\d{1,2})(?:\s*-?\s*(?:и|ви|ри|ти|ми))?\.?\s+кръг/i);
  const n = m ? Number(m[1]) : 0;
  return n >= 1 && n <= 38 ? n : null;
}
const toSec = s => { const p = String(s || '').split(':').map(Number); return !s || p.some(Number.isNaN) ? 0 : p.reduce((a, b) => a * 60 + b, 0); };
// the episodes of one show among a search's results: this season's, filed under the show's country, at least 10 minutes
export function pickEpisodes(show, items, now = Date.now()) {
  const out = [];
  for (const it of items) {
    if (!show.rx.test(it.title) || !it.url.includes(`/${show.path}/`)) continue;
    const sec = toSec(it.length);
    if (sec && sec < 600) continue;
    const aired = titleDate(it.title);
    if (!aired || Date.parse(aired) < SEASON_START || Date.parse(aired) > now + 864e5) continue;
    out.push({ video_id: 'gong:' + it.id, league: show.league, show: show.key, title: it.title.slice(0, 200), channel: 'Gong.bg',
      seconds: sec || null, length: it.length || null, aired, dated: true, url: it.url, round: roundIn(it.title) });
  }
  return out;
}
