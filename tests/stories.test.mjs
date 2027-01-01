// The stories in Новини: how the picture is framed (public/storyframe.js) and which match an uploaded clip is from
// (public/index.html: styMatch). Runs the page's own code. node tests/stories.test.mjs
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
const load = f => readFileSync(new URL('../public/' + f, import.meta.url), 'utf8');
const ctx = { module: { exports: {} } }; vm.runInNewContext(load('storyframe.js'), ctx);
const { make, W, H } = ctx.module.exports;
// a pitch with players ([x, y, width, height] in the 128×72 frame)
const frame = players => { const d = new Uint8ClampedArray(W * H * 4);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { const on = players.some(([a, b, w, h]) => x >= a && x < a + w && y >= b && y < b + h); d.set(on ? [235, 235, 240, 255] : [60, 130, 45, 255], (y * W + x) * 4); }
  return d; };
const play = (at, n = 45) => { const t = make(0.26); let r; for (let i = 0; i < n; i++) r = t.see(frame(at(i)), i / 15); return r; };
// two players close up, running to the right: the frame is narrow and after them
const near = play(i => [[20 + i, 15, 12, 45], [38 + i, 18, 12, 44]]);
assert.ok(near.w < 0.6, 'narrow: ' + near.w);
const mid = (20 + 44 + 15) / W;
assert.ok(Math.abs(near.c - mid) < 0.1, `after them: ${near.c} ${mid}`);
assert.ok(near.c - near.w / 2 >= -1e-9 && near.c + near.w / 2 <= 1 + 1e-9);
// the main camera, small players all over the pitch: whole
const far = play(i => Array.from({ length: 14 }, (_, k) => [(k * 37 + i / 4) % 120, 12 + (k * 23) % 50, 3, 7]));
assert.equal(far.w, 1);
// nothing to follow: whole
assert.equal(play(() => []).w, 1);

const html = load('index.html'), cut = (a, b) => { const i = html.indexOf(a); assert.ok(i >= 0, a); return html.slice(i, html.indexOf(b, i)); };
const page = { LG_DIV: { efbet: 'd1', se3: 'd3', u17: 'youth', mrbit: 'd2' } };
vm.runInNewContext(cut('const norm = s', '\n') + '\n' + cut('const teamName = n', '\n') + '\n' + cut('const styName', '// the match an uploaded') + cut('function styMatch(', 'function styList') + ';this.styMatch=styMatch;this.stySides=stySides', page);
const M = (id, league, kickoff, home_name, away_name) => ({ id, league, kickoff, home_name, away_name });
const ms = [M(1, 'se3', '2026-12-05T12:00:00Z', 'Нефтохимик 1962 (Бургас)', 'Гигант (Съединение)'), M(2, 'u17', '2026-12-05T09:00:00Z', 'Нефтохимик 1962 (Бургас)', 'Гигант (Съединение)'),
  M(3, 'mrbit', '2026-12-06T12:00:00Z', 'Рилски Спортист', 'Фратрия'), M(4, 'efbet', '2026-12-05T12:00:00Z', 'ЦСКА 1948', 'Арда Кърджали'), M(5, 'efbet', '2026-12-06T12:00:00Z', 'ЦСКА София', 'Арда Кърджали')];
const of = (t, day, div) => (page.styMatch(page.stySides(t), day, div, ms) || {}).id;
assert.equal(of('Нефтохимик - Гигант', '2026-12-05', 'd3'), 1);
assert.equal(of('Рилски спортист - Фратрия', '2026-12-07', 'd2'), 3);   // (the date a day off, a small letter)
assert.equal(of('ЦСКА 1948 – Арда Кърджали', '2026-12-05', 'd1'), 4);
assert.equal(of('ЦСКА София – Арда', '2026-12-05', 'd1'), 5);
assert.equal(of('Гигант - Нефтохимик', '2026-12-05', 'd3'), undefined);
assert.equal(page.stySides('Финалът'), null);
console.log('stories: ok');
