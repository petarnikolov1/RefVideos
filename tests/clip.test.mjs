// Tests for the worker's moments cut from a recording (public/_worker.js, /ebfu/clip). Run: node tests/clip.test.mjs
// fixtures/recording.mp4: 40 seconds of a test picture and a tone, its index at the end, a key frame every 2 seconds.
import { readFileSync } from 'node:fs';
import worker, { clipIndex } from '../public/_worker.js';

let fails = 0;
const ok = (c, m) => { console.log((c ? 'PASS ' : 'FAIL ') + m); if (!c) fails++; };
const file = readFileSync(new URL('./fixtures/recording.mp4', import.meta.url));
let src = file;
globalThis.fetch = async (u, o) => {   // ebfu.net
  const [, a, z] = o.headers.Range.match(/(\d+)-(\d+)/).map(Number), end = Math.min(z, src.length - 1);
  return new Response(src.subarray(a, end + 1), { status: 206, headers: { 'Content-Range': `bytes ${a}-${end}/${src.length}` } });
};
const get = (token, a, b, headers = {}) => worker.fetch(new Request(`https://x.test/ebfu/clip?u=${encodeURIComponent('https://ebfu.net/videoFile.php?stream_token=' + token)}&a=${a}&b=${b}`, { headers }), {}, { waitUntil() {} });
const bytes = async r => new Uint8Array(await r.arrayBuffer());
const u32 = (b, o) => new DataView(b.buffer, b.byteOffset).getUint32(o);

const r = await get('testtoken1', 13, 23), clip = await bytes(r);
ok(r.status === 200 && Number(r.headers.get('Content-Length')) === clip.length, 'a moment comes whole, with its length');
ok(clip.length < file.length / 2, 'it is a part of the recording: ' + clip.length + ' of ' + file.length);
const ix = await clipIndex(async (at, n) => clip.subarray(at, at + n), clip.length), v = ix.tracks.find(t => t.kind === 'vide'), s = ix.tracks.find(t => t.kind === 'soun');
ok(v && s, 'the picture and the sound are in it');
ok(u32(ix.mvhd, 24) === 10000, 'it lasts 10 seconds');
ok(v.shift === Math.round((13 - 12) * v.scale) + 2 * v.scale / 25, 'it starts at 0:13, from the key frame at 0:12: ' + v.shift / v.scale);
const at = Buffer.from(clip).indexOf('mdat') + 4;
ok(file.indexOf(clip.subarray(at)) > 0, 'the picture and the sound are the recording\'s own bytes');
const p = await get('testtoken1', 13, 23, { Range: 'bytes=500-9000' }), pb = await bytes(p);
ok(p.status === 206 && p.headers.get('Content-Range') === `bytes 500-9000/${clip.length}` && Buffer.from(pb).equals(Buffer.from(clip.subarray(500, 9001))), 'a part of it can be asked for');
ok((await get('testtoken1', 13, 23, { Range: 'bytes=99999999-' })).status === 416, 'a part after its end: 416');
ok((await get('testtoken1', 100, 160)).status === 415, 'a moment after the recording\'s end: 415');
ok((await get('testtoken1', 5, 5)).status === 400 && (await get('testtoken1', 0, 5000)).status === 400, 'not a moment: 400');
ok((await get('testtoken1', 13, 23, { 'Sec-Fetch-Site': 'cross-site' })).status === 403, 'only from this site');
// started at the key frame, got ready ahead, and the index from the cache
const kc = await bytes(await worker.fetch(new Request('https://x.test/ebfu/clip?k=1&a=13&b=23&u=' + encodeURIComponent('https://ebfu.net/videoFile.php?stream_token=testtoken1')), {}, { waitUntil() {} }));
const kx = await clipIndex(async (at, n) => kc.subarray(at, at + n), kc.length), kv = kx.tracks.find(t => t.kind === 'vide');
ok(u32(kx.mvhd, 24) === 11000 && kv.shift === 2 * kv.scale / 25, 'k=1: it starts at the key frame, 0:12, and lasts 11 seconds');
const kept = new Map(), waits = [], ctx = { waitUntil(p) { waits.push(p); } };
globalThis.caches = { default: { match: async k => { const r = kept.get(k.url); return r && r.clone(); }, put: async (k, r) => { kept.set(k.url, r); } } };
const ask = (w, q, headers = {}) => w.fetch(new Request('https://x.test/ebfu/clip?u=' + encodeURIComponent('https://ebfu.net/videoFile.php?stream_token=testtoken3') + q, { headers }), {}, ctx);
const plain = globalThis.fetch; let asked = 0;
globalThis.fetch = (u, o) => { asked++; return plain(u, o); };
const wr = await (await ask(worker, '&a=13&b=23&warm=1')).json(); await Promise.all(waits);
ok(wr.ok === true && asked <= 3, 'got ready ahead with ' + asked + ' requests to ebfu.net');
asked = 0;
const w1 = await bytes(await ask(worker, '&a=13&b=23', { Range: 'bytes=0-' })), w2 = await bytes(await ask(worker, '&a=13&b=23', { Range: 'bytes=700-9000' }));
ok(asked === 0 && Buffer.from(w1).equals(Buffer.from(clip)) && Buffer.from(w2).equals(Buffer.from(clip.subarray(700, 9001))), 'then it opens without ebfu.net, the same bytes');
const other = (await import('../public/_worker.js?again')).default;   // (another of Cloudflare's machines: nothing in memory)
const o1 = await bytes(await ask(other, '&a=5&b=12')); globalThis.fetch = plain;
ok(asked === 1 && Buffer.from(o1).equals(Buffer.from(await bytes(await get('testtoken1', 5, 12)))), 'another moment: the index from the cache, the same bytes');
delete globalThis.caches;
src = Buffer.from('<html>not a video</html>'.repeat(50));
ok((await get('testtoken2', 13, 23)).status === 415, 'not an MP4: 415, the page plays the recording itself');
ok((await (await worker.fetch(new Request('https://x.test/ebfu/clip?warm=1&a=13&b=23&u=' + encodeURIComponent('https://ebfu.net/videoFile.php?stream_token=testtoken2')), {}, { waitUntil() {} })).json()).whole === true, 'warm=1 says it can\'t be cut');
console.log(fails ? fails + ' FAILED' : 'all passed'); process.exit(fails ? 1 : 0);
