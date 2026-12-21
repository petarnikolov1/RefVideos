// Gong.bg's (Diema Sport's) shows about the Premier League and the Bundesliga, found on YouTube and shown with the round
// they talk about on Results. Esp/Ita have no such show on Gong (their rights are with MAX Sport), so none is looked for.
export const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0 Safari/537.36';
export const SEASON_START = Date.UTC(2026, 6, 1);   // shows aired before this belong to last season

// key: saved as football_shows.show; q: the YouTube search; rx: a title of the show; label: its name on the page
export const SHOWS = [
  { key: 'eng-review', league: 'eng.1', label: 'Обзор на кръга', q: 'Обзор на кръга във Висшата лига',
    rx: /обзор(?:ът)? на (?:\S+\s+)?кръга? (?:във|в) (?:английската )?висша(?:та)? лига/i },
  { key: 'eng-sunday', league: 'eng.1', label: 'Неделен обзор', q: 'Неделен обзор на Висшата лига',
    rx: /неделен обзор (?:на|във|в) (?:английската )?висша(?:та)? лига/i },
  { key: 'eng-talk', league: 'eng.1', label: 'Премиър лийг токшоу', q: 'Премиър лийг токшоу',
    rx: /(?:прем(?:и|ие)[ъе]р\s*л[иі]й[гк]?|premier\s*league)\s*(?:ток\s*-?\s*шоу|talk\s*-?\s*show)/i },
  { key: 'ger-talk', league: 'ger.1', label: 'Бундеслига токшоу', q: 'Бундеслига токшоу',
    rx: /(?:бундеслига|bundesliga)\s*(?:ток\s*-?\s*шоу|talk\s*-?\s*show)/i },
  { key: 'ger-weekly', league: 'ger.1', label: 'Седмично в Бундеслигата', q: 'Седмично в Бундеслигата',
    rx: /седмично в бундеслигата/i },
];
// teasers, single goals and the like are not the show
const NOT_SHOW = /(?<![\p{L}])(?:гол(?:ът|овете)?|топ ?\d+|промо|анонс|тийзър|shorts?)(?![\p{L}])/iu;

const runs = o => !o ? '' : o.simpleText || (o.runs || []).map(r => r.text).join('');
const toSec = s => { const p = String(s || '').split(':').map(Number); return p.some(Number.isNaN) ? 0 : p.reduce((a, b) => a * 60 + b, 0); };
// YouTube's search page → [{ id, title, channel, length, seconds, published }]
export function parseYouTube(html) {
  const m = html.match(/(?:var ytInitialData|window\["ytInitialData"\])\s*=\s*/);
  const vids = [];
  if (m) {
    const start = m.index + m[0].length, end = html.indexOf(';</script>', start);
    let data = null;
    try { data = JSON.parse(html.slice(start, end)); } catch { /* none */ }
    const walk = o => { if (!o || typeof o !== 'object') return; if (Array.isArray(o)) { o.forEach(walk); return; } if (o.videoRenderer) { vids.push(o.videoRenderer); return; } for (const k in o) walk(o[k]); };
    walk(data);
  }
  return vids.map(v => ({ id: v.videoId, title: runs(v.title), channel: runs(v.longBylineText || v.ownerText || v.shortBylineText),
    length: (v.lengthText && v.lengthText.simpleText) || '', seconds: toSec(v.lengthText && v.lengthText.simpleText),
    published: runs(v.publishedTimeText) })).filter(v => v.id);
}
// lower bound of a YouTube "преди 3 дни" age, in days
export function ageDays(pub) {
  const s = String(pub || '').toLowerCase(), n = Number((s.match(/(\d+)/) || [])[1] || 1);
  if (/сек|мин|час|ч\.|second|minute|hour/.test(s)) return 0;
  if (/ден|дни|day/.test(s)) return n;
  if (/седм|week/.test(s)) return 7 * n;
  if (/мес|м\.|month/.test(s)) return 30 * n;
  if (/год|г\.|year/.test(s)) return 365 * n;
  return 0;
}
// "Премиър лийг токшоу (9.12.2026)" → 2026-12-09
export function titleDate(title) {
  const m = String(title).match(/(?<!\d)(\d{1,2})\.(\d{1,2})\.(20\d\d)(?!\d)/);
  if (!m) return null;
  const t = Date.UTC(Number(m[3]), Number(m[2]) - 1, Number(m[1]));
  const d = new Date(t);
  return d.getUTCDate() === Number(m[1]) && d.getUTCMonth() === Number(m[2]) - 1 ? d.toISOString().slice(0, 10) : null;
}
// the episodes of one show among a search's results: Gong's / Diema's uploads of at least 10 minutes, this season
export function pickEpisodes(show, vids, now = Date.now()) {
  const out = [];
  for (const v of vids) {
    const title = String(v.title || '');
    if (!show.rx.test(title) || NOT_SHOW.test(title)) continue;
    if (!/gong|diema|диема|гонг/i.test(v.channel || '')) continue;
    if (!v.seconds || v.seconds < 600 || v.seconds > 4 * 3600) continue;
    const aired = titleDate(title) || new Date(now - ageDays(v.published) * 864e5).toISOString().slice(0, 10);
    if (Date.parse(aired) < SEASON_START || Date.parse(aired) > now + 864e5) continue;
    out.push({ video_id: v.id, league: show.league, show: show.key, title: title.slice(0, 200), channel: String(v.channel || '').slice(0, 80),
      seconds: v.seconds, length: v.length, aired, dated: !!titleDate(title) });
  }
  return out;
}
