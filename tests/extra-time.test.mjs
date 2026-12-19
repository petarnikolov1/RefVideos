// A cup match's extra time (2×15) and penalty shootout: the minutes typed ("105+2", "дузпи"), where they are in a recording
// whose extra time is marked (or worked out from the second half's end), and the minute of a moment of the recording.
// Runs the page's own code, taken from public/index.html.  node tests/extra-time.test.mjs
import { readFileSync, writeFileSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const html = readFileSync(new URL('../public/index.html', import.meta.url), 'utf8');
const cut = (a, b) => { const i = html.indexOf(a), j = html.indexOf(b, i); if (i < 0 || j < 0) throw new Error('not found: ' + a); return html.slice(i, j); };
const src = cut('const HALF_MIN = ', 'const evSig = ') + '\nexport { parseMin, halves, recTime, minuteAt };\n';
const dir = mkdtempSync(join(tmpdir(), 'et-')), file = join(dir, 'et.mjs');
writeFileSync(file, src);
const { parseMin, halves, recTime, minuteAt } = await import(file);
let fails = 0;
const eq = (a, b, w) => { const ok = JSON.stringify(a) === JSON.stringify(b); console.log(ok ? 'PASS' : 'FAIL', w, ok ? '' : JSON.stringify(a)); if (!ok) fails++; };
eq(parseMin('93'), { min: '93', h: 3, m: 93, x: 0 }, '93 is extra time 1');
eq(parseMin('105+2'), { min: '105+2', h: 3, m: 105, x: 2 }, '105+2');
eq(parseMin("118'"), { min: '118', h: 4, m: 118, x: 0 }, '118');
eq(parseMin('120+1').h, 4, '120+1');
eq(parseMin('90+4').h, 2, '90+4 still 2nd half');
eq(parseMin('Дузпи'), { min: 'дузпи', h: 6, m: null, x: 0 }, 'shootout');
const mk = { k1: 600, k2: 600 + 47 * 60 + 15 * 60 };
const k = halves(mk, [2, 4]);
eq([k.e2, k.k3, k.k4, k.kp].map(x => Math.round(x)), [mk.k2 + 49 * 60, mk.k2 + 54 * 60, mk.k2 + 54 * 60 + 16 * 60 + 120, mk.k2 + 54 * 60 + 2 * 16 * 60 + 120 + 300], 'estimates');
const mk2 = { ...mk, k3: 9000, k4: 10200, kp: 11500 };
eq(recTime(parseMin('95'), mk2, []), { t: 9000 + 4 * 60, approx: false }, '95 from k3');
eq(recTime(parseMin('110'), mk2, []), { t: 10200 + 4 * 60, approx: false }, '110 from k4');
eq(recTime(parseMin('дузпи'), mk2, []), { t: 11500, approx: false }, 'shootout');
eq([minuteAt(9010, mk2, []), minuteAt(9000 + 16 * 60, mk2, []), minuteAt(10300, mk2, []), minuteAt(11600, mk2, [])], ['91', '105+2', '107', 'дузпи'], 'minuteAt in ET');
eq(minuteAt(mk.k2 + 60 * 60, mk, [2, 4]), '90+16', 'league: after the end stays 90+');
// U15: 2 × 40 (the recording's key names the league)
const u = { rec: 'u15|u15:x|0', k1: 100, k2: 100 + 42 * 60 + 10 * 60 };
eq([parseMin('40', 40).h, parseMin('43', 40).h, parseMin('80+2', 40).h, parseMin('почивка', 40).m], [1, 2, 2, 40], 'U15: 41–80 the second half');
eq(recTime(parseMin('41', 40), u, []), { t: u.k2, approx: false }, "U15: 41' at the second half's start");
eq([minuteAt(100 + 39 * 60 + 5, u, []), minuteAt(100 + 41 * 60, u, []), minuteAt(u.k2 + 5, u, []), minuteAt(u.k2 + 41 * 60, u, [])], ['40', '40+2', '41', '80+2'], 'U15: minuteAt');
eq(Math.round(halves(u, []).e2 - u.k2), 44 * 60, "U15: the second half's end 40 + 4 minutes on");
console.log(fails ? fails + ' FAILED' : 'all passed'); if (fails) process.exitCode = 1;
