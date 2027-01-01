// The sign-in screen on an upright iPhone: the montage goes on behind the clock. Petar asked for it and does not want it lost
// again. Run: node tests/gate-top.test.mjs
import { readFileSync } from 'node:fs';

let fails = 0;
const ok = (c, m) => { console.log((c ? 'PASS ' : 'FAIL ') + m); if (!c) fails++; };
const s = readFileSync(new URL('../public/index.html', import.meta.url), 'utf8');
const css = s.slice(s.indexOf('<style'), s.lastIndexOf('</style>'));
const rule = sel => { const i = css.indexOf(sel + '{'); return i < 0 ? '' : css.slice(i + sel.length + 1, css.indexOf('}', i)); };

ok(/viewport-fit=cover/.test(s), 'the page may go under the bars');
const over = Number((rule('html.gover').match(/--over:(\d+)px/) || [])[1]), scrolled = Number((s.match(/GATE_OVER = on \? (\d+) : 0/) || [])[1]);
ok(over >= 60 && over === scrolled, `the screen is taller by what the page is scrolled by: ${over}, ${scrolled}`);
ok(/position:absolute/.test(rule('html.gover .gate')), 'the screen is part of the page, not fixed: Safari gives a fixed one a flat colour');
ok(rule('html.gover .gin').includes('100dvh + var(--over)'), 'there is room to scroll by that much');
ok(rule('html.gover .gtop').includes('margin-top:var(--over)'), 'the name stands under the clock');
ok(/display:none/.test(rule('html.gate0 header.top')), "the site's header is not on screen before it");
ok(/position:static/.test(rule('html.gover #ebfuGate')) && /gateOver\(\); gateVideo\(\); \}\n  el\._key/.test(s) && /el\.remove\(\); gateOver\(\)/.test(s), "connecting ebfu.net is the same screen, not a fixed one");
ok(rule('html.gover body:has(>#ebfuGate)>:not(#ebfuGate,#toast,#live)').includes('display:none'), 'and nothing of the page under it is left on screen');
const under = Number((css.match(/html\.gover\{--under:(\d+)px\}/) || [])[1]);
ok(under >= 100 && s.includes(`'start' ? ${under} : 0`) && rule('html.gover .gate:not([data-step="start"]) .gin').includes('var(--under)'), "a form goes on behind Safari's bar at the bottom: " + under);
ok(!/html\.gover[^{}]*\{[^}]*position:(fixed|sticky)/.test(css), 'nothing in it is fixed');
const top = [...css.matchAll(/html\.gover [^{}]*\.gvid::after\{background:linear-gradient\(180deg,rgb\(11 42 30\/(\.\d+)\)/g)].map(m => Number(m[1]));
ok(top.length === 2 && top.every(a => a <= .3), 'the montage is light enough to be seen there: ' + top.join(', '));
ok(/history\.scrollRestoration = on \? 'manual'/.test(s) && /'pageshow', 'load', 'resize', 'focus'/.test(s) && /'visibilitychange', 'focusout'/.test(s), 'and it is kept after a reload, on coming back and after the keyboard');
if (fails) process.exit(1);
