// The scoreboard in the corner of a whole match's recording: the clock to the second from the halves' marks (45:00 with
// the added time under it, ПВ, КРАЙ), the score and the red cards of the players on the pitch at that moment (a coach,
// a substitute on the bench or a player already substituted doesn't leave his team short; with 6 left the match stops).
// Runs the page's own code, taken from public/index.html.  node tests/scoreboard.test.mjs
import { readFileSync, writeFileSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const html = readFileSync(new URL('../public/index.html', import.meta.url), 'utf8');
const cut = (a, b) => { const i = html.indexOf(a), j = html.indexOf(b, i); if (i < 0 || j < 0) throw new Error('not found: ' + a); return html.slice(i, j); };
const src = `
let MARKS = {}, EVENTS = {}, SHEETS = { byMatch: new Map() }, LIST = [];
const mergedEvents = () => LIST, etMatch = () => false, loadJSON = () => ({ tvrec: 1, plainrec: 0 }), saveJSON = () => true;
export const set = o => { MARKS = o.MARKS || MARKS; EVENTS = o.EVENTS || EVENTS; LIST = o.LIST || LIST; if (o.sheet) SHEETS.byMatch.set(o.sheet[0], o.sheet[1]); };
` + cut('const HALF_MIN = ', 'const evSig = ') + cut('const evNameKey = ', '\n') + '\n' + cut('const teamName = ', '\n') + '\n'
  + cut('// the scoreboard\'s team codes', "// a match's events on the player's bar") + '\nexport { scoreboardAt, parseMin, teamAbbrs, tvAgree };\n';
const dir = mkdtempSync(join(tmpdir(), 'sb-')), file = join(dir, 'sb.mjs');
writeFileSync(file, src);
const { scoreboardAt, parseMin, set, teamAbbrs, tvAgree } = await import(file);
let fails = 0;
const eq = (a, b, w) => { const ok = JSON.stringify(a) === JSON.stringify(b); console.log(ok ? 'PASS' : 'FAIL', w, ok ? '' : JSON.stringify(a)); if (!ok) fails++; };

// Национал – Локомотив 1926, U17, 13th round: the halves marked in the home club's recording and the members' events
const m = { id: 'u17:x', league: 'u17', home_name: 'Национал (София)', away_name: 'Локомотив 1926 (Пловдив)' }, rec = 'r1';
const ev = (k, side, min, t, p, p2) => ({ k, side, ...parseMin(String(min)), rec: t == null ? null : rec, t, p, p2 });
set({ MARKS: { 'u17:x': { r1: { k1: 182.7, e1: 2909.2, k2: 3892.4, e2: 6768.6 } } }, EVENTS: { 'u17:x': { row: null, user: [] } },
  LIST: [ev('goal', 'a', 44, 2780, 'Деян Бетов'), ev('y', 'a', 67, 5176.2, 'Даниел Лилковски'), ev('goal', 'h', 68, 5256.3, 'Алекс Ахмедов'),
    ev('goal', 'a', 70, 5335.3, 'Мустафа Алиев'), ev('yr', 'a', 72, 5471.3, 'Даниел Лилковски')] });
const B = t => { const b = scoreboardAt(m, rec, t); return b && [b.clock, b.add, `${b.hs}:${b.as}`, b.rh, b.ra].join(' '); };
eq(teamAbbrs(m), ['НАЦ', 'ЛОК'], 'team codes');
const T = (h, a) => teamAbbrs({ home_name: h, away_name: a });
eq(T('Локомотив Пловдив', 'ПФК Локомотив София 1929'), ['ЛПД', 'ЛСФ'], 'Локомотив – Локомотив: both their own');
eq(T('Левски II (София)', 'Левски (Карлово)'), ['ЛЕВ II', 'ЛЕВ'], 'a second team: ЛЕВ II');
eq(T('Левски (София)', 'Левски (Карлово)'), ['ЛЕВ', 'ЛКА'], 'Левски – Левски Карлово: ЛКА');
eq(T('ЦСКА III (София)', 'Лудогорец 1945 III (Разград)'), ['ЦСКА III', 'ЛУД III'], 'third teams');
eq(T('Етър ВТ II (Велико Търново)', 'ФК ЦСКА 1948 (София)'), ['ЕТЪР II', 'ЦСКА1948'], 'the agreed codes');
eq(T('Непознат клуб (Град)', 'Марек'), ['НЕП', 'МАР'], 'a club not in the list: its first letters');
eq(B(100), '0:00  0:0 0 0', 'before the kick-off');
eq(B(182.7 + 1200), '20:00  0:0 0 0', '20 minutes in, to the second');
eq(B(2785), '43:22  0:1 0 0', 'right after the goal');
eq(B(182.7 + 2720), '45:00 +0:20 0:1 0 0', 'the first half\'s added time');
eq(B(3400), 'ПВ  0:1 0 0', 'half time');
eq(B(3892.4 + 163), '47:43  0:1 0 0', '47:43');
eq(B(5480), '71:27  1:2 0 1', 'the second yellow: a red');
eq(B(3892.4 + 2835), '90:00 +2:15 1:2 0 1', 'the second half\'s added time');
eq(B(6800), 'КРАЙ  1:2 0 1', 'after the end');
{ const b = scoreboardAt(m, 'other', 1000, 6000); eq(b && b.clock, '16:17', 'no marks: the first half from 0:23'); eq(b && b.hs + ':' + b.as, '0:0', 'no marks: the score then'); }
{ const b = scoreboardAt(m, 'other', 3000 + 40 * 60, 6000); eq(b && b.clock, '85:00', 'no marks: the second half from the recording\'s end'); eq(b && b.hs + ':' + b.as, '1:2', 'no marks: the goals by their minutes'); eq(b && b.ra, 1, 'no marks: the red'); }
{ const u15 = { ...m, league: 'u15' }, C = t => { const b = scoreboardAt(u15, rec, t); return b && [b.clock, b.add].join(' '); };   // (U15: 2 × 40)
  eq(C(182.7 + 2399), '39:59 ', 'U15: the first half to 40:00'); eq(C(182.7 + 2460), '40:00 +1:00', 'U15: added time after 40:00');
  eq(C(3892.4 + 600), '50:00 ', 'U15: the second half from 40:00'); eq(C(3892.4 + 2470), '80:00 +1:10', 'U15: added time after 80:00');
  const b = scoreboardAt(u15, 'other', 2483, 5600); eq(b && [b.clock, b.add].join(' '), '40:00 +1:00', 'U15, no marks: a 40-minute first half'); }
eq(scoreboardAt({ ...m, league: 'efbet' }, rec, 3000), null, 'efbet Лига: none (the TV has its own)');

// red cards of the players on the pitch: the team sheet and the substitutions
const SUR = ['Аров', 'Боев', 'Вълев', 'Гошев', 'Дянков', 'Енев', 'Жеков', 'Зарев', 'Илиев', 'Йотов', 'Кънев'];
const xi = n => SUR.map((x, i) => ({ n: String(i + 1), name: `${n} Бащин ${x}` }));
set({ sheet: ['u17:x', { found: true, home: { xi: xi('Домакин'), subs: [{ n: '12', name: 'Резерва Бащин Пейков' }, { n: '14', name: 'Смяна Бащин Влизащ' }], coach: 'Треньор Бащин Главен' },
  away: { xi: xi('Гост'), subs: [] } }] });
const t0 = 3892.4;
set({ LIST: [
  ev('r', 'h', 50, t0 + 300, 'Треньор Главен'),           // the coach: no player less
  ev('r', 'h', 52, t0 + 420, '12 Резерва Пейков'),         // a substitute on the bench: none
  ev('sub', 'h', 55, t0 + 600, 'Смяна Влизащ', 'Домакин Вълев'),
  ev('r', 'h', 60, t0 + 900, 'Домакин Вълев'),            // already substituted: none
  ev('r', 'h', 62, t0 + 1000, 'Смяна Влизащ'),             // came on, then sent off: one
  ev('r', 'h', 64, t0 + 1100, '5 Домакин Дянков'),           // two
  ev('r', 'a', 65, t0 + 1150, 'Гост Аров'), ev('r', 'a', 66, t0 + 1200, 'Гост Боев'), ev('yr', 'a', 67, t0 + 1250, 'Гост Вълев'),
  ev('r', 'a', 68, t0 + 1300, 'Гост Гошев'),
] });
eq(B(t0 + 1110), '63:30  0:0 2 0', 'coach, bench and a substituted player don\'t count: 2 reds, 9 on the pitch');
eq(B(t0 + 1310), '66:50  0:0 2 4', 'four reds: 7 players');
set({ LIST: [...Array.from({ length: 5 }, (_, i) => ev('r', 'a', 60 + i, t0 + 900 + i * 60, 'Гост ' + SUR[i]))] });
eq(B(t0 + 1200), 'ПРЕКР.  0:0 0 5', 'a fifth red: 6 players, the match is stopped');
// Втора лига: a televised match's recording has the TV's own scoreboard, so ours stays off
const m2 = { id: 'mrbit:x', league: 'mrbit', home_name: 'Марек', away_name: 'Ямбол' };
set({ LIST: [], EVENTS: { 'mrbit:x': { row: null, user: [] } }, MARKS: { 'mrbit:x': { auto: { k1: 30, k2: 3500, auto: true } } } });
eq(scoreboardAt(m2, 'auto', 600, 6000, 'u'), null, 'its halves read from the TV clock: no board of ours');
eq(scoreboardAt(m2, 'tvrec', 600, 6000, 'u'), null, 'found with a TV board on this device: no board of ours');
eq(!!scoreboardAt(m2, 'plainrec', 600, 6000, 'u'), true, 'found without one: ours');
eq(tvAgree([20, 900 - 845, 1500 - 1200]), false, 'a camera date or time of day read as a clock: no agreed start, ours shows');
eq(tvAgree([30, 400, 32.5]), true, 'two frames agree on the start: a board of its own');
console.log(fails ? fails + ' FAILED' : 'all passed'); if (fails) process.exitCode = 1;
