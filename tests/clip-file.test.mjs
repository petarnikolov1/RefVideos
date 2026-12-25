// Tests for the worker's uploaded clips (public/_worker.js, /clip). Run: node tests/clip-file.test.mjs
import worker from '../public/_worker.js';

let fails = 0, asked = [], valid = true;
const ok = (c, m) => { console.log((c ? 'PASS ' : 'FAIL ') + m); if (!c) fails++; };
const file = Uint8Array.from({ length: 5000 }, (_, i) => i % 251), part = (range, more) => {
  const m = range && range.match(/^bytes=(\d+)-(\d*)$/), h = { 'Content-Type': 'video/mp4', ...more };
  if (!m) return new Response(file, { headers: { ...h, 'Content-Length': '5000' } });
  const a = +m[1], b = Math.min(m[2] ? +m[2] : 4999, 4999);
  return new Response(file.subarray(a, b + 1), { status: 206, headers: { ...h, 'Content-Length': String(b - a + 1), 'Content-Range': `bytes ${a}-${b}/5000` } });
};
globalThis.fetch = async (u, o) => { const r = (o.headers || {}).Range || ''; asked.push([String(u), r]); return valid ? part(r, { 'Set-Cookie': 'x=1' }) : new Response('{}', { status: 400 }); };
const kept = new Map();
globalThis.caches = { default: { match: async q => kept.has(q.url) ? part(q.headers.get('Range')) : undefined, put: async (k, r) => { await r.arrayBuffer(); kept.set(typeof k === 'string' ? k : k.url, r.headers); } } };
const P = '/clip/eac1bb52-6ef6-4691-a620-1fcb4cb1fb2d/17-small-1.mp4';
const get = (p, headers = {}) => worker.fetch(new Request('https://x.test' + p, { headers }), {}, { waitUntil() {} });

let r = await get(P + '?token=a.b.c', { Range: 'bytes=100-199' }), b = new Uint8Array(await r.arrayBuffer());
ok(r.status === 206 && b.length === 100 && b[0] === 100 && r.headers.get('Content-Range') === 'bytes 100-199/5000', 'a part of the clip');
ok(/max-age=31536000/.test(r.headers.get('Cache-Control')) && !r.headers.get('Set-Cookie'), 'the browser keeps it');
ok(asked.filter(a => !a[1]).length === 1, 'read whole from Supabase once');
asked = []; r = await get(P + '?token=d.e.f');
ok(r.status === 200 && (await r.arrayBuffer()).byteLength === 5000 && asked.length === 1 && asked[0][1] === 'bytes=0-0', 'another member: from the copy, the link checked with one byte');
valid = false; r = await get(P + '?token=g.h.i');
ok(r.status === 403 && r.headers.get('Cache-Control') !== 'private, max-age=31536000, immutable', 'a link that is not valid: 403, copy or not');
valid = true; asked = [];
ok((await get(P)).status === 400 && (await get('/clip/x.mp4?token=a.b.c')).status === 400 && (await get(P.replace('.mp4', '.html') + '?token=a.b.c')).status === 400 && !asked.length, 'nothing else is opened');
ok((await get(P + '?token=a.b.c', { 'Sec-Fetch-Site': 'cross-site' })).status === 403, 'not for other sites');
process.exit(fails ? 1 : 0);
