// kits-sync's reading of KitManager (kitmanager.app, the BFS's and the professional league's kit planner): which shirts
// the two teams wear in each match, paired with our matches. Plain functions, so they can be tested (kits.test.mjs).
export const API = 'https://api.kitmanager.app';
export const COMPS = { efbet: 'first-league', mrbit: 'second-league' };

// a kit's shirt colour: KitManager's own field, else the first part of the kit's name ("Зелено – Бяло – Зелено")
export function shirtOf(kit) {
  if (!kit) return '';
  const c = kit.colors && kit.colors.shirt ? String(kit.colors.shirt).trim() : '';
  if (c) return c;
  return String(kit.name || '').split(/[—–-]/).map(s => s.trim()).filter(Boolean)[0] || '';
}

const STOP = new Set(['фк', 'пфк', 'офк', 'фсв', 'ад', 'еад', 'оод', 'ск', 'fc']);
export const words = n => String(n || '').toLowerCase().replace(/["„“'().,]/g, ' ').replace(/\s+-\s+|\s+–\s+/g, ' ').split(/\s+/).filter(w => w && !STOP.has(w));
// how alike two team names are: 1 for the same words; a number ("1948", "1929", "ii") that only one has sets them apart
export function nameScore(a, b) {
  const A = words(a), B = words(b);
  if (!A.length || !B.length) return 0;
  const num = w => /^(\d+|i+)$/.test(w);
  const nA = A.filter(num), nB = B.filter(num);
  if (nA.some(w => !nB.includes(w)) && nB.length || nB.some(w => !nA.includes(w)) && nA.length) return 0;
  if (nA.length !== nB.length && (nA.includes('ii') || nB.includes('ii') || nA.includes('1948') || nB.includes('1948'))) return 0;
  const tA = A.filter(w => !num(w)), tB = B.filter(w => !num(w));
  const same = (x, y) => x === y || (x.length >= 5 && y.length >= 5 && (x.startsWith(y.slice(0, 5)) || y.startsWith(x.slice(0, 5))));
  const hit = tA.filter(x => tB.some(y => same(x, y))).length;
  if (!hit || !same(tA[0], tB[0])) return 0;   // the first word must agree: Локомотив Пловдив is not Ботев Пловдив
  return hit / Math.max(tA.length, tB.length);
}
const sofiaDay = t => new Date(t).toLocaleDateString('en-CA', { timeZone: 'Europe/Sofia' });
// KitManager's time: an ISO time, or "YYYY-MM-DD HH:MM" in Sofia (read as UTC+2, near enough for the day)
export function kmTime(v) {
  const s = String(v || '').trim();
  if (!s) return NaN;
  if (/[zZ]|[+-]\d\d:?\d\d$/.test(s)) return Date.parse(s);
  const m = s.match(/^(\d{4})-(\d\d)-(\d\d)[ T](\d\d):(\d\d)/);
  return m ? Date.UTC(+m[1], +m[2] - 1, +m[3], +m[4] - 2, +m[5]) : Date.parse(s);
}
// KitManager's matches → our matches (same day or the next or previous, both teams' names alike): [{ km, match, score }]
export function pair(kmMatches, ours) {
  const out = [], used = new Set();
  const cand = [];
  for (const k of kmMatches) {
    const t = kmTime(k.date_time), h = k.home && k.home.name, a = k.away && k.away.name;
    if (!h || !a) continue;
    for (const m of ours) {
      if (!m.kickoff) continue;
      if (isFinite(t) && Math.abs(Date.parse(m.kickoff) - t) > 36 * 3600e3) continue;
      const sh = nameScore(h, m.home_name), sa = nameScore(a, m.away_name);
      if (sh >= 0.5 && sa >= 0.5) cand.push({ km: k, match: m, score: sh + sa + (isFinite(t) && sofiaDay(t) === sofiaDay(m.kickoff) ? 0.5 : 0) });
    }
  }
  cand.sort((x, y) => y.score - x.score);
  for (const c of cand) if (!used.has('k' + c.km.id) && !used.has('m' + c.match.id)) { used.add('k' + c.km.id); used.add('m' + c.match.id); out.push(c); }
  return out;
}
// the row saved for a pair (null when KitManager doesn't say which shirts yet)
export function row(c, lg) {
  const kits = c.km.kits || {}, h = shirtOf(kits.home_outfield), a = shirtOf(kits.away_outfield);
  if (!h && !a) return null;
  return { match_id: c.match.id, league: lg, km_id: String(c.km.id), home_shirt: h || null, away_shirt: a || null,
    home_kit: (kits.home_outfield && kits.home_outfield.name) || null, away_kit: (kits.away_outfield && kits.away_outfield.name) || null, updated_at: new Date().toISOString() };
}
