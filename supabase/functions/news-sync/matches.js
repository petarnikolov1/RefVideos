// Every match of the Bulgarian leagues searched on its own: "<home> <away>" on Google News around its kickoff.
// The refereeing searches (news.js) only keep headlines about refereeing, so a match's own coverage — the report, the
// preview, the coaches after the match — was never found ("Рилски спортист надигра Хебър, но взе само точка с късен
// гол", Sportal; "Рилски спортист и Хебър не успяха да се победят в Самоков", Gong). These searches find it:
//  · an article about refereeing is saved as before (kind 'ref', it shows in the news feed), now linked to its match;
//  · any other article that is about the match is saved as the match's coverage (kind 'match'), shown only under the
//    match on Results — never in the refereeing feed.
// An article is about a match when its headline names both teams, or one of them (and no other club) within a few days
// of the match and this is that team's nearest match, or names no club but the venue ("след равния в Самоков").
// Plain JS so it runs in the Supabase Edge Function and can be tested with Node (matches.test.mjs).
import * as N from './news.js';

// (the Bulgarian Cup: its matches as league 'cup', the news feed's division 'cup')
export const MATCH_LEAGUES = ['efbet', 'mrbit', 'sw3', 'cup'];
export const LEAGUE_DIV = { efbet: 'd1', mrbit: 'd2', sw3: 'd3', cup: 'cup' };
// the European cups count when a club's nearest match is worked out ("Левски" two days after a Europa League game)
const EURO_LEAGUES = ['uefa.champions', 'uefa.europa', 'uefa.europa.conf'];
export const ALL_LEAGUES = [...MATCH_LEAGUES, ...EURO_LEAGUES];
// each played match is searched this many hours after its kickoff: the report and first reactions, the next day, the
// rulings two days on, and once more after five days (a match never searched yet is searched once, with the whole window)
export const SEARCH_AT_H = [3, 20, 48, 120];
const H = 3600e3, DAY = 864e5;
// the articles a search looks at: from three days before the kickoff (previews, appointments) to a week after
export const WINDOW = [-3 * DAY, 7 * DAY];

// the leagues' team names (efbetleague.com, mr-bit.bg, bulgarian-football.com, ESPN) → news.js CLUBS
const TEAM_KEY = {
  'Арда Кърджали': 'arda', 'Ботев Враца': 'botvr', 'Ботев Пловдив': 'botpd', 'Дунав Русе': 'dunav', 'Левски София': 'levski',
  'Локомотив Пловдив': 'lokpd', 'Лудогорец': 'ludo', 'Локомотив София 1929': 'loksf', 'Локомотив София': 'loksf', 'Септември София': 'septemvri',
  'Славия София': 'slavia', 'Спартак Варна': 'spartakvn', 'ЦСКА 1948': 'cska48', 'ЦСКА София': 'cska', 'Черно море Варна': 'chm', 'Черно море': 'chm',
  'Берое': 'beroe', 'Вихрен': 'vihren', 'Добруджа': 'dobrudzha', 'Етър Велико Търново': 'etar', 'Етър': 'etar', 'Локомотив Г. Оряховица': 'lokgo',
  'Лудогорец II': 'ludo2', 'Марек': 'marek', 'Монтана': 'montana', 'Несебър': 'nesebar', 'Пирин Благоевград': 'pirin', 'Пирин': 'pirin',
  'Рилски Спортист': 'rilski', 'Спартак Плевен': 'spartakpl', 'Спортист Своге': 'sportist', 'Фратрия': 'fratria', 'Хебър 1918': 'hebar', 'Хебър': 'hebar',
  'ЦСКА София II': 'cska2', 'ЦСКА II': 'cska2', 'Черноморец 1919 Бургас': 'chernomorets', 'Черноморец': 'chernomorets', 'Янтра 2019': 'yantra', 'Янтра': 'yantra',
  'Беласица': 'belasitsa', 'Миньор': 'minyor', 'Струмска слава 1927': 'strumska', 'Сливнишки герой': 'slivnishki',
  'Пирин 1941 (Разлог)': 'pirinrz', 'Септември (Симитли)': 'septsim', 'Ботев 1937 (Ихтиман)': 'botih', 'Балкан 1929 (Ботевград)': 'balkan',
  'Нефтохимик 1962': 'neftochimic', 'Нефтохимик': 'neftochimic', 'Банско тийм (Банско)': 'bansko', 'Етрополе (Етрополе)': 'etropole', 'Кюстендил (Кюстендил)': 'kyustendil',
  'ОФК Костинброд 2012 (Костинброд)': 'kostinbrod', 'Оборище (Панагюрище)': 'oborishte',
  'Levski Sofia': 'levski', 'CSKA Sofia': 'cska', 'Ludogorets Razgrad': 'ludo', 'Ludogorets': 'ludo', 'CSKA 1948 Sofia': 'cska48', 'CSKA 1948': 'cska48',
  'Lokomotiv Plovdiv': 'lokpd', 'Cherno More Varna': 'chm', 'Arda Kardzhali': 'arda', 'Botev Plovdiv': 'botpd', 'Slavia Sofia': 'slavia',
};
// how the search names a club (Google News): the word the media use, or the full name where one word says too little;
// several: any of them
const SEARCH_AS = { chm: ['Черно море'], rilski: ['Рилски спортист'], strumska: ['Струмска слава'], slivnishki: ['Сливнишки герой'],
  cska48: ['ЦСКА 1948'], lokpd: ['Локомотив', 'Локо'], loksf: ['Локомотив', 'Локо'], lokgo: ['Локомотив', 'Локо'] };
// the leading outlets, searched on their own too: Google gives only so many articles a search, and the big sites'
// reports are the ones that matter most (on 16 Nov Gong's report was only in this search)
const LEADING_SITES = ['gong.bg', 'sportal.bg', 'blitz.bg', 'topsport.bg', 'dsport.bg', '7sport.net', 'bta.bg', 'bntnews.bg', 'btvnovinite.bg', '24chasa.bg'];

const CS = p => new RegExp('(?<![\\p{L}\\p{N}])(?:' + p + ')(?![\\p{L}])', 'u');
const escRx = s => String(s).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const blank = s => ' '.repeat(s.length);
export const teamName = n => String(n || '').replace(/^(?:ПФК|ФК)\s+/, '').replace(/\s+\([^)]*\)\s*$/, '').trim();
const CLUB = Object.fromEntries(N.CLUBS.map(c => [c.k, c]));
// "Ботев – Дунав": a club's first word alone, loosely (as the page does). Not when that word is itself a club ("ЦСКА")
const looseWord = c => { const w = c.label.split(' ')[0];
  return c.label.includes(' ') && !N.CLUBS.some(o => o.re.test(w)) ? CS(w === 'Локомотив' ? 'Локо(?:мотив)?' : w) : null; };

// one team of a match: its club key, how a headline names it (strict, loose), how it is searched, its town
export function team(name){
  // (a town in brackets that is not the club's own: another club of that name — the cup's "Черноморец (Балчик)" is not
  // Черноморец Бургас)
  const own = String(name).match(/\(([^)]+)\)\s*$/), k0 = TEAM_KEY[name] || TEAM_KEY[teamName(name)];
  const k = k0 && !TEAM_KEY[name] && own && N.OWN_TOWN[k0] && !new RegExp(`^(?:${N.OWN_TOWN[k0]})$`, 'u').test(own[1].trim()) ? null : k0;
  if (k && CLUB[k]) {
    const c = CLUB[k];
    return { k, club: true, re: c.re, loose: looseWord(c), q: SEARCH_AS[k] || [c.label.split(' ')[0]],
      town: String(N.OWN_TOWN[k] || '').split('|')[0].replace(/\\/g, ''), reserve: /2$/.test(k) };
  }
  // a team the club list doesn't have (the Third League's reserve teams, "Национал (София)"): by its own name
  const town = (String(name).match(/\(([^)]+)\)\s*$/) || [])[1] || '';
  const n = teamName(name), r = n.match(/^(.*?)\s+(II|III)$/);
  if (!n || /^[A-Za-z]/.test(n)) return null;                        // a foreign club (ESPN's names)
  const base = (r ? r[1] : n).replace(/\s+\d{4}$/, '');
  const pat = escRx(base) + '(?:\\s*\\d{4})?' + (r ? `\\s*(?:${r[2]}|${r[2] === 'II' ? 2 : 3})(?![\\p{L}\\p{N}])` : '');
  return { k: 'x:' + n, club: false, re: CS(pat), loose: null, q: [base], town, reserve: !!r };
}

// everything a run needs about the season's matches: each match's two teams, every team's matches, the towns
export function context(rows){
  const teams = new Map(), byTeam = new Map(), towns = new Map();
  const tm = n => { if (!teams.has(n)) teams.set(n, team(n)); return teams.get(n); };
  const matches = [];
  for (const r of rows) {
    if (!r.kickoff || !ALL_LEAGUES.includes(r.league)) continue;
    const m = { ...r, id: String(r.id), _t: Date.parse(r.kickoff), _h: tm(r.home_name), _a: tm(r.away_name) };
    if (!isFinite(m._t)) continue;
    matches.push(m);
    for (const t of [m._h, m._a]) if (t) { if (!byTeam.has(t.k)) byTeam.set(t.k, []); byTeam.get(t.k).push(m); }
  }
  matches.sort((a, b) => a._t - b._t);
  // a town says which match only when one team of the leagues plays there ("в Самоков"; not "в София")
  for (const t of new Map([...teams.values()].filter(Boolean).map(t => [t.k, t])).values()) if (t.town) towns.set(t.town, (towns.get(t.town) || 0) + 1);
  for (const m of matches) {
    const T = m._h && m._h.town;
    m._venue = T && towns.get(T) === 1 ? new RegExp(`(?<![\\p{L}])(?:в|във|от|край)\\s+${escRx(T)}(?![\\p{L}])`, 'u') : null;
  }
  const nearest = (k, t) => { let best = null, d = Infinity;
    for (const m of byTeam.get(k) || []) { const x = Math.abs(t - m._t); if (x < d) { d = x; best = m; } }
    return best; };
  return { matches, byTeam, nearest };
}

// The Google News searches for one match; Google gives different articles for each:
//  · strict: both names exactly ("Рилски спортист" "Хебър") — the articles mention both clubs, so a headline that names
//    only one of them, or only the venue, can be trusted to be this football match;
//  · loose: the same words, and the same words on the leading outlets only. These find more (other sports too: Рилски
//    спортист plays basketball, Хебър volleyball), so from them only a headline that names both teams is kept.
const side = (T, quote) => { const a = T.q.map(x => quote ? `"${x}"` : x); return a.length > 1 ? `(${a.join(' OR ')})` : a[0]; };
export const searchQuery = m => `${side(m._h, true)} ${side(m._a, true)}`;
// The window ends tomorrow at the latest: given a "before:" in the future, Google drops the dates altogether and
// answers with older articles (on 16 Nov, "before:2026-11-22" gave July's and left out the match's own reports)
export function searches(m, now = Date.now()){
  const loose = `${side(m._h, false)} ${side(m._a, false)}`, to = Math.min(m._t + WINDOW[1], now + DAY);
  return [{ q: searchQuery(m), strict: true }, { q: loose, strict: false },
    { q: `${loose} (${LEADING_SITES.map(s => 'site:' + s).join(' OR ')})`, strict: false }]
    .map(s => ({ ...s, url: N.googleUrl(s.q, m._t + WINDOW[0], to) }));
}
export const searchUrl = (m, now) => searches(m, now)[0].url;

// the played matches due for a search, newest first (seen: match id → when it was last searched)
export function due(ctx, seen, now = Date.now()){
  const out = [];
  for (const m of ctx.matches) {
    if (!MATCH_LEAGUES.includes(m.league) || !m._h || !m._a || !/^(?:finished|live)$/.test(m.status || '')) continue;
    let at = -1;
    for (const h of SEARCH_AT_H) if (m._t + h * H <= now) at = m._t + h * H;
    if (at >= 0 && (Number(seen[m.id]) || 0) < at) out.push(m);
  }
  return out.sort((a, b) => b._t - a._t);
}

// a club's youth or reserve teams are not its first team ("ЦСКА U17 – Левски U17", "юношите на…", "дублиращите отбори")
const RX_YOUTH = /(?<![\p{L}\p{N}])(?:[UУ]\s?-?(?:1[0-9]|2[0-3])(?![\p{N}])|до\s?(?:1[0-9]|2[0-3])\s?(?:г\.|год\p{L}*)|юнош\p{L}*|девойк\p{L}*|детск\p{L}*|подрастващ\p{L}*|(?:младша|старша) възраст|младежк\p{L}*\s+(?:лига|отбор|национал\p{L}*|първенство|шампионат))/iu;
const RX_RESERVES = /(?<![\p{L}])дублиращ\p{L}*/iu;
const RX_WOMEN = /(?<![\p{L}])(?:жени(?:те)?|дами(?:те)?|женск\p{L}*)(?![\p{L}])/iu;

// a pattern made global once, for blanking out what it matches (the Edge Function's CPU time is short)
const GLOBAL = new Map();
const gre = re => { let g = GLOBAL.get(re.source); if (!g) GLOBAL.set(re.source, g = new RegExp(re.source, 'gu')); return g; };

// which match a headline is about (published at t), or null. Scores: both teams named 10+, one team 5+, the venue 3;
// two matches with the same score: neither. strict false (a loose search's result): both teams named only.
// The same headline comes back from many searches in a run: the answer is kept (ctx.seenTitles)
export function whichMatch(title, t, ctx, strict = true){
  title = String(title || '');
  const key = (strict ? 's' : 'l') + t + '|' + title, memo = ctx.seenTitles || (ctx.seenTitles = new Map());
  if (memo.has(key)) return memo.get(key);
  const m = findMatch(title, t, ctx, strict);
  memo.set(key, m);
  return m;
}
function findMatch(title, t, ctx, strict){
  // "Купа на България": only the cup's matches; the Supercup is not one of them
  const cupTitle = N.RX.cup.test(title);
  if (RX_YOUTH.test(title) || RX_WOMEN.test(title) || (cupTitle && /суперкуп/iu.test(title))) return null;
  const txt = N.teamText(title), named = new Set(N.clubsIn(title));
  // the loose names are looked for where no club is named in full ("Локомотив София" is not also a loose "Локо")
  let unnamed = null;
  const unnamedText = () => { if (unnamed === null) { unnamed = txt; for (const c of N.CLUBS) unnamed = unnamed.replace(gre(c.re), blank); } return unnamed; };
  const seen = new Map();
  const has = T => { if (!T) return 0; if (seen.has(T.k)) return seen.get(T.k);
    const s = (T.club ? named.has(T.k) : T.re.test(txt)) ? 2 : T.loose && T.loose.test(unnamedText()) ? 1 : 0;
    seen.set(T.k, s); return s; };
  // a time on the whole hour is a date without a time, and such dates can be days off (Google dated Gong's report on
  // the 15 Nov match "11 Nov, 08:00"): a headline naming both teams is then trusted a week either side
  const dayOnly = t % H === 0, lo = dayOnly ? -7 * DAY : -3 * DAY, hi = dayOnly ? 7 * DAY : 6 * DAY;
  let best = null, top = 0, tie = false;
  // the matches are in time order: start at the first one inside the window
  const L = ctx.matches, from = t - hi;
  let i = 0, j = L.length;
  while (i < j) { const k = (i + j) >> 1; if (L[k]._t < from) i = k + 1; else j = k; }
  for (; i < L.length; i++) {
    const m = L[i], dt = t - m._t;
    if (dt < lo) break;
    if (!MATCH_LEAGUES.includes(m.league) || !m._h || !m._a || (cupTitle && m.league !== 'cup')) continue;
    const sh = has(m._h), sa = has(m._a);
    // ("Левски II" is not Левски: clubsIn leaves out a club named only as its reserve team)
    let score = 0;
    if (sh && sa) score = 10 + sh + sa;
    else if (!strict || dayOnly) continue;          // one team or the venue: only with an exact search and a real time
    else if (sh || sa) {
      const T = sh ? m._h : m._a;
      if (dt >= -2 * DAY && dt <= 3 * DAY && ctx.nearest(T.k, t) === m) score = 5 + (sh || sa);
    } else if (m._venue && dt >= -H && dt <= 3 * DAY && m._venue.test(title)) score = 3;
    if (!score || score < top) continue;
    // any other club named: another match, or a round-up of the round
    let rest = txt;
    for (const [T, s] of [[m._h, sh], [m._a, sa]]) if (s) rest = rest.replace(gre(s === 2 ? T.re : T.loose), blank);
    if (N.clubsIn(rest).length) continue;
    // (the same two clubs in the cup and in the league days apart: the nearer match)
    if (score > top) { best = m; top = score; tie = false; }
    else if (best !== m) {
      const nb = Math.abs(t - best._t), nm = Math.abs(t - m._t);
      if (best.league !== m.league && (best.league === 'cup' || m.league === 'cup') && Math.abs(nb - nm) > DAY) { if (nm < nb) { best = m; tie = false; } }
      else tie = true;
    }
  }
  return tie ? null : best;
}

// outlets that are not news about the match: aggregators, social media, betting sites; and headlines that are betting
// tips, TV listings, the line-ups, or a live blog's minute-by-minute snapshots ("НА ЖИВО: Берое 0:2 Вихрен")
const LOW_SRC = /facebook|instagram|tiktok|youtube|vbox7|novini247|topnovini|unknown|букмейкър|bookmaker|betting|bet365|winbet|залози|прогнози/i;
const RX_NOT_NEWS = /прогноз\p{L}*|залог\p{L}*|залагани\p{L}*|коефициент\p{L}*|букмейк\p{L}*|бонус\p{L}*|(?:къде|как)(?: може)? да гледа\p{L}*|гледайте на живо|по коя телевизия|тв програма|телевизионн\p{L}* програма|стрийм\p{L}*|излъчване на живо|по ТВ(?![\p{L}])|по телевизията|НА ЖИВО\s*:|[Нн]а живо\s*:|съставите|\/\s*(?:стартови\s+)?състави\s*\/|стартови(?:те)? състави/iu;
// the other sports' leagues (the clubs share names: Рилски спортист and Балкан in basketball, Хебър and Монтана in volleyball)
const RX_OTHER_LEAGUE = /(?<![\p{L}])(?:НБЛ|НВЛ|Супер\s?[Вв]олей|Евролига\p{L}*|Евробаскет\p{L}*|ФИБА|FIBA|ABA|баскетбол\p{L}*|волейбол\p{L}*)(?![\p{L}])/u;

// one search result → a row for news_articles (or null). m: the match that was searched; strict: from the search that
// names both clubs exactly. An article found again in the same run gets the same answer without the work (ctx.rows)
export function toRow(raw, m, ctx, now = Date.now(), strict = true){
  const memo = ctx.rows || (ctx.rows = new Map());
  const key = [strict ? 1 : 0, LEAGUE_DIV[m.league], raw.date instanceof Date ? raw.date.getTime() : '', raw.title, raw.source, raw.srcUrl].join('|');
  if (memo.has(key)) return memo.get(key);
  const r = makeRow(raw, m, ctx, now, strict);
  memo.set(key, r);
  return r;
}
function makeRow(raw, m, ctx, now, strict){
  const q = { q: '', ctx: 'bg', div: LEAGUE_DIV[m.league] || null };
  let title = String(raw.title || '').replace(/\s+/g, ' ').trim(), src = String(raw.source || '').trim();
  const i = title.lastIndexOf(' - ');
  if (i > 15) { if (!src) src = title.slice(i + 3).trim(); title = title.slice(0, i).trim(); }
  if (!title) return null;
  let d = raw.date instanceof Date ? raw.date.getTime() : NaN;
  if (!isFinite(d) || d > now + DAY) d = now;
  // only what is about a match: the refereeing searches find the rest (and the refereeing filter is the costly part)
  const match = whichMatch(title, d, ctx, strict);
  if (!match) return null;
  // about refereeing: an ordinary news article (the feed), now knowing its match
  const ref = N.toArticle(raw, 'google', q, now);
  if (ref) return { ...ref, kind: 'ref', match_id: match.id };
  if (d < Date.parse(N.SEASON_START + 'T00:00:00Z') || N.notBulgarian(title, src, raw.link)) return null;
  if (LOW_SRC.test(src) || LOW_SRC.test(raw.srcUrl || '') || RX_NOT_NEWS.test(title) || N.RX.otherSport.test(title) || RX_OTHER_LEAGUE.test(title)) return null;
  if (N.RX.crime.test(title) && !N.RX.foot.test(title)) return null;            // a town that is also a club: "…накити в Кюстендил"
  if (RX_RESERVES.test(title) && !match._h.reserve && !match._a.reserve) return null;
  let desc = String(raw.desc || '').trim();
  const bare = src && desc.endsWith(src) ? desc.slice(0, -src.length).trim() : desc;
  if (desc && (N.norm(bare).startsWith(N.norm(title).slice(0, 40)) || N.norm(title).startsWith(N.norm(bare)))) desc = '';
  if (desc.length > 300) desc = desc.slice(0, 297) + '…';
  const base = N.norm(title).slice(0, 90);
  if (base.length < 8) return null;
  return { aid: base + '|' + N.norm(src || 'unknown').slice(0, 30), title, link: raw.link || '', descr: desc, src,
    published_at: new Date(d).toISOString(), scope: 'bg', divs: [LEAGUE_DIV[match.league]], comps: [], cats: ['match'], score: 1, hinted: false,
    clubs: [match._h, match._a].filter(T => T.club).map(T => T.k), vh: N.RX.video.test(title), lang: 'bg', kind: 'match', match_id: match.id };
}
