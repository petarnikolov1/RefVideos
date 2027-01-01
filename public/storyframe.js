// The stories' picture on a phone held upright: a match is filmed wide, so the whole picture would be a thin strip. The
// frame here follows the play: where the players and the movement are decides which part of the picture fills the screen
// and how much of it (never less than what is going on; a wide shot of the pitch stays whole). Only the position on the
// screen changes, the clip is never touched or copied. Works on a 128×72 copy of the frame, in the member's own browser.
//   StoryFrame.make()                → a tracker: .see(rgba, t) → { c, w, cut } (the centre and the width to show, 0–1)
//   StoryFrame.run(video, box, back) → follows the video while it plays; .set(mode) 'auto' | 'whole'; .stop()
(function (root) {
  'use strict';
  const W = 128, H = 72, N = W * H;
  const clamp = (x, a, b) => Math.min(b, Math.max(a, x));
  // fill: the part of the width that fills the screen from top to bottom (a phone: about a third)
  function make(fill = 0.3) {
    const lum = new Uint8Array(N), prev = new Uint8Array(N), grass = new Uint8Array(N), col = new Float32Array(W), sm = new Float32Array(W);
    let has = false, c = 0.5, w = 1, lastT = 0, first = false, since = 0, seen = 0;
    // one frame on its own: what is where
    function look(d) {
      let g = 0;
      for (let i = 0, p = 0; i < N; i++, p += 4) {
        const r = d[p], gr = d[p + 1], b = d[p + 2];
        lum[i] = (r * 77 + gr * 150 + b * 29) >> 8;
        g += grass[i] = gr > 28 && gr > r * 1.06 && gr > b * 1.22 ? 1 : 0;
      }
      let cut = !has, dx = 0, dy = 0;
      if (has) {
        // the camera's own movement: the shift that lays the last frame best over this one
        let best = 1e9, still = 0;
        const cost = (sx, sy) => { let s = 0, n = 0; for (let y = 10; y < H - 10; y += 3) for (let x = 14; x < W - 14; x += 3) { s += Math.abs(lum[y * W + x] - prev[(y + sy) * W + x + sx]); n++; } return s / n; };
        still = cost(0, 0);
        for (let sy = -4; sy <= 4; sy += 2) for (let sx = -12; sx <= 12; sx += 2) { const s = cost(sx, sy) + (Math.abs(sx) + Math.abs(sy)) * 0.05; if (s < best) { best = s; dx = sx; dy = sy; } }
        for (const [ax, ay] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) { const s = cost(dx + ax, dy + ay); if (s < best) { best = s; dx += ax; dy += ay; } }
        cut = Math.min(best, still) > 26;
      }
      // the pitch: the rows from the first one that is mostly grass down
      let top = H;
      for (let y = 0; y < H; y++) { let n = 0; for (let x = 0; x < W; x++) n += grass[y * W + x]; if (n > W * 0.4) { top = y; break; } }
      const onPitch = g > N * 0.3 && top < H * 0.5;
      col.fill(0);
      const runs = [];
      let mass = 0, move = 0;
      for (let x = 1; x < W - 1; x++) {
        let run = 0, most = 0, s = 0;
        for (let y = 2; y < H - 2; y++) {
          const i = y * W + x, body = !grass[i] && !grass[i - 1] && !grass[i + 1];   // (a line on the pitch is thinner than this)
          if (body && y >= top) { run++; if (run > most) most = run; } else run = 0;
          let v = 0;
          if (!cut) { const px = clamp(x + dx, 0, W - 1), py = clamp(y + dy, 0, H - 1), q = Math.abs(lum[i] - prev[py * W + px]); if (q > 22) { v = Math.min(q, 90) / 90; move += v; } }
          if (body && onPitch && y >= top) s += 0.35;
          s += v * (y > H * 0.15 && y < H * 0.9 ? 1 : 0.3);
        }
        if (onPitch && most > 2) runs.push(most);
        col[x] = s;
      }
      // (the edges say less than the middle: the camera is on the play)
      for (let x = 0; x < W; x++) { const k = (x / (W - 1) - 0.5) * 2; col[x] *= 1 - 0.45 * k * k; }
      for (let x = 0; x < W; x++) { let s = 0, n = 0; for (let k = -4; k <= 4; k++) if (x + k >= 0 && x + k < W) { s += col[x + k]; n++; } sm[x] = s / n; mass += sm[x]; }
      runs.sort((a, b) => a - b);
      const tall = runs.length ? runs[Math.floor(runs.length * 0.9)] / H : 0;
      prev.set(lum); has = true;
      // the narrowest stretch with most of what is going on
      let l = 0, r = W - 1, need = 1, at = 0.5;
      if (mass > 12) {
        let a = 0, acc = 0, bestW = W;
        for (let b = 0; b < W; b++) { acc += sm[b]; while (acc - sm[a] >= mass * 0.86) acc -= sm[a++]; if (acc >= mass * 0.86 && b - a + 1 < bestW) { bestW = b - a + 1; l = a; r = b; } }
        need = bestW / W + 0.1; at = (l + r + 1) / 2 / W;
      }
      return { cut, at, need, wide: onPitch && g > N * 0.42 && tall < 0.2, sure: mass > 12, tall, grass: g / N };
    }
    return {
      see(d, t) {
        const k = look(d), dt = clamp(t - lastT, 0.02, 0.5); lastT = t;
        let want = k.wide || !k.sure ? 1 : clamp(k.need, fill, 1);
        if (want > 0.8) want = 1;   // (almost all of it is needed: the whole picture, not a little cut off it)
        const half = x => x / 2, at = want === 1 ? 0.5 : clamp(k.at, half(want), 1 - half(want));
        if (k.cut) {
          // (one frame alone doesn't show the movement: unless it is clearly wide, or the players stand on the grass, the
          //  width stays as it was and the next frames move it, instead of a jump out and back in)
          if (k.wide || (k.sure && want < 1) || !first) { c = at; w = want; } else { c = 0.5; }
          first = true; since = 0; seen = 0;
        }
        else {
          seen += dt;
          // a shot's width: wider soon when the play spreads, narrower only after a while
          if (want > w + 0.05) { since = Math.max(0, since) + dt; if (since > 0.25 || seen < 0.5) w += (want - w) * (1 - Math.exp(-dt * 3)); }
          else if (want < w - 0.1) { since = Math.min(0, since) - dt; if (since < -0.7 || seen < 0.5) w += (want - w) * (1 - Math.exp(-dt * 2.2)); }
          else since = 0;
          if (w > 0.985) w = 1;
          // the centre: still while the play is near the middle of the frame, then after it
          const off = k.at - c, slack = w * 0.1;
          if (Math.abs(off) > slack) c += (off - Math.sign(off) * slack) * (1 - Math.exp(-dt * 4.5));
          c = clamp(c, half(w), 1 - half(w));
        }
        return { c, w, cut: k.cut, k };
      },
    };
  }
  function run(video, box, back) {
    const cv = document.createElement('canvas'), g = cv.getContext('2d', { willReadFrequently: true });
    cv.width = W; cv.height = H;
    let mode = 'auto', alive = true, ok = true, tr = null, fill = 0, pos = { c: 0.5, w: 1 }, last = -1, id = 0;
    function place(p) {
      const bw = box.clientWidth, bh = box.clientHeight, va = (video.videoWidth || 16) / (video.videoHeight || 9);
      if (!bw || !bh) return;
      const ba = bw / bh;
      let vw, vh, x, y;
      if (mode === 'whole' || (!ok && mode === 'auto') || va <= ba * 1.02) {
        const cover = mode !== 'whole' && va <= ba * 1.02 && va > ba * 0.8;   // (filmed upright, nearly the screen's shape: it fills it)
        vw = (cover ? va < ba : va > ba) ? bw : bh * va; vh = vw / va; x = (bw - vw) / 2; y = (bh - vh) / 2;
      } else { const w = Math.max(p.w, ba / va); vw = bw / w; vh = vw / va; x = clamp(bw / 2 - p.c * vw, bw - vw, 0); y = (bh - vh) / 2; }
      video.style.width = vw + 'px'; video.style.height = vh + 'px';
      video.style.transform = `translate3d(${x.toFixed(1)}px,${y.toFixed(1)}px,0)`;
    }
    function step() {
      if (!alive || video.readyState < 2 || !video.videoWidth) return;
      const t = video.currentTime;
      if (t === last) return;
      if (ok) try {
        g.drawImage(video, 0, 0, W, H);
        if (back) back.getContext('2d').drawImage(cv, 0, 0, back.width, back.height);
        const f = clamp(box.clientWidth / box.clientHeight / (video.videoWidth / video.videoHeight), 0.15, 1);
        if (!tr || Math.abs(f - fill) > 0.02) { fill = f; tr = make(f); }
        pos = tr.see(g.getImageData(0, 0, W, H).data, t);
      } catch (e) { ok = false; }   // (a clip of another site: its frames can't be read, so it stays whole)
      last = t; place(pos);
    }
    const next = () => { if (!alive) return; id = video.requestVideoFrameCallback ? video.requestVideoFrameCallback(() => { step(); next(); }) : setTimeout(() => { step(); next(); }, 60); };
    const again = () => place(pos), ev = ['loadedmetadata', 'resize'], see = () => { step(); place(pos); };
    ev.forEach(k => video.addEventListener(k, again)); video.addEventListener('loadeddata', see); video.addEventListener('seeked', see);
    window.addEventListener('resize', again);
    place(pos); step(); next();
    return {
      set(m) { mode = m; place(pos); }, get mode() { return mode; }, get readable() { return ok; }, get pos() { return pos; },
      stop() { alive = false; if (video.cancelVideoFrameCallback) video.cancelVideoFrameCallback(id); else clearTimeout(id);
        ev.forEach(k => video.removeEventListener(k, again)); video.removeEventListener('loadeddata', see); video.removeEventListener('seeked', see); window.removeEventListener('resize', again); },
    };
  }
  const api = { make, run, W, H };
  if (typeof module === 'object' && module.exports) module.exports = api; else root.StoryFrame = api;
})(typeof window === 'undefined' ? globalThis : window);
