// The video player of eRefBG: full screen, one clip after another, zoom, slow motion and frame by frame.
// A plain script: the page loads it as window.VPlayer.
//
//   VPlayer.open({ items, index, details, onChange, onClose, at, tab })   plays items[index] (from `at` seconds; `tab: 'info'`
//     opens the details beside it); the next ones follow on their own.  VPlayer.jump(t): to that moment, playing
//   VPlayer.update(items)            the same queue with fresh data (a deleted clip leaves it, signed links change)
//   VPlayer.close(), isOpen(), current(), refreshDetails(), root
//   VPlayer.thumb(item) → Promise<url>   a picture for the gallery: the item's own (Google Drive, YouTube), or a frame
//                                     of the file, kept in this browser
//   VPlayer.duration(id)             a clip's length once it is known (kept in this browser)
//   VPlayer.watch(container)         muted previews of the tiles [data-vprev]: on hover with a mouse, the tile in the
//                                     middle of the screen on a phone
//   VPlayer.range({ start, end, label }) plays only that stretch of the video on screen (a cut, "откъс"): the bar and the
//                                     time show the stretch, playing stops at its end (or starts it again with loop on),
//                                     and a badge names it with ✕ for the whole video. range(null): the whole video.
//                                     A new video on screen drops the range. opt.onRange(null) says the viewer left it.
//   VPlayer.getRange()               the stretch being played, or null
//                                     (update() with another file for the video on screen — another thumbKey — plays it)
//   VPlayer.marks({ a, b })          the start and end being chosen for a new cut, shown on the bar; marks(null) clears
//   VPlayer.refreshEvents()          draws again the item's events on the bar (item.events() → [{ t, k, label }])
//   VPlayer.time(), seek(t)          the position in the video on screen, in seconds (time() is null when the player
//                                     can't tell: another site's player); canCut() says whether it can
//
// item: { id, title, kind: 'file' | 'yt' | 'embed' | 'link', src, cors, poster, posterBig, fallback, href, host, thumbKey, ytid, msg, retry, alt,
//         heavy (a big original: not previewed or got ready ahead on a phone's mobile data),
//         retry (a long file from a site whose connection can drop: played again from the same moment, up to three times),
//         alt (a second address of the same file, tried from the second try on),
//         range ({ start, end, label }: only that stretch of the file is the clip — a moment of a match's recording; at its
//         end the next clip follows when "play the next one" is on, and ✕ on its badge plays the whole recording) }
//   opt.onFail(item, { why, code, t, duration, alt, tries })   a file that couldn't be played after all
//   file   a video file the page plays itself: everything works (an uploaded clip, a Google Drive file)
//   yt     YouTube, through its player API: speed (0.25–2×), the end of the clip, zoom
//   embed  another site's player in a frame: zoom only
//   link   a page that can't be shown here: a button to open it
// Gestures: a mouse clicks to play / pause and double-clicks to zoom in on a point (the wheel zooms too); a finger taps to
// show / hide the controls, taps twice on the left or right of the picture for 10 seconds back or forward (each further tap
// 10 more), pinches to zoom and pans with one finger while zoomed; a swipe across goes to the previous / next clip.
(function () {
  'use strict';
  const FPS = 25;                                      // a frame step: TV pictures in Europe are 25 a second
  const RATES = [0.1, 0.25, 0.5, 0.75, 1, 1.25, 1.5, 2];
  const ZMAX = 8;
  const SKIP = 10, SKIP_RUN = 700;                     // a tap on a side of the picture: seconds back or forward; how long a run of taps lasts (ms)
  const K = { rate: 'bgRefWatch.vrate', auto: 'bgRefWatch.vauto', vol: 'bgRefWatch.vvol', thumbs: 'bgRefWatch.vthumbs', dur: 'bgRefWatch.vdur', side: 'bgRefWatch.vside' };
  const load = k => { try { return JSON.parse(localStorage.getItem(k)); } catch (e) { return null; } };
  const save = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); return true; } catch (e) { return false; } };
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  const fmt = s => { if (!isFinite(s) || s < 0) s = 0; const m = Math.floor(s / 60), x = Math.floor(s % 60); return m + ':' + String(x).padStart(2, '0'); };
  const fmtFine = s => fmt(s) + '.' + String(Math.floor((s % 1) * 10));
  const rateLabel = r => (r === 0.1 ? '0.1' : String(r)) + '×';
  const sameSite = u => { try { return new URL(u, location.href).origin === location.origin; } catch (e) { return false; } };
  const hoverable = () => window.matchMedia && matchMedia('(hover: hover) and (pointer: fine)').matches;
  const lowData = () => { const c = navigator.connection; return !!(c && (c.saveData || /(^|-)2g|3g/.test(c.effectiveType || ''))); };
  const wifi = () => { const c = navigator.connection; return !!(c && /wifi|ethernet/.test(c.type || '')); };
  const reduced = () => window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches;

  const svg = d => `<svg viewBox="0 0 24 24" aria-hidden="true">${d}</svg>`;
  const IC = {
    play: svg('<path d="M8 5.5v13a1 1 0 0 0 1.5.86l10.2-6.5a1 1 0 0 0 0-1.72L9.5 4.64A1 1 0 0 0 8 5.5z"/>'),
    pause: svg('<path d="M6.5 5h4v14h-4zM13.5 5h4v14h-4z"/>'),
    prev: svg('<path d="M6 6h2.2v12H6zM9.6 12 18 18V6z"/>'),
    next: svg('<path d="M15.8 6H18v12h-2.2zM6 18l8.4-6L6 6z"/>'),
    fback: svg('<path d="M14.5 6.5 9 12l5.5 5.5" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/><path d="M17 6h2v12h-2z"/>'),
    ffwd: svg('<path d="M9.5 6.5 15 12l-5.5 5.5" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/><path d="M5 6h2v12H5z"/>'),
    zin: svg('<path d="M10.5 4a6.5 6.5 0 0 1 5.18 10.43l4.2 4.2-1.42 1.41-4.2-4.2A6.5 6.5 0 1 1 10.5 4zm0 2a4.5 4.5 0 1 0 0 9 4.5 4.5 0 0 0 0-9zm-1 1.75h2v1.75h1.75v2H11.5v1.75h-2V11.5H7.75v-2H9.5z"/>'),
    zout: svg('<path d="M10.5 4a6.5 6.5 0 0 1 5.18 10.43l4.2 4.2-1.42 1.41-4.2-4.2A6.5 6.5 0 1 1 10.5 4zm0 2a4.5 4.5 0 1 0 0 9 4.5 4.5 0 0 0 0-9zm-2.75 3.5h5.5v2h-5.5z"/>'),
    loop: svg('<path d="M7 7h10v3l4-4-4-4v3H5v6h2zm10 10H7v-3l-4 4 4 4v-3h12v-6h-2z"/>'),
    auto: svg('<path d="M3 6h11v2H3zm0 4h11v2H3zm0 4h7v2H3zm13-4v8l6-4z"/>'),
    vol: svg('<path d="M4 9v6h4l5 4V5L8 9zm12.5 3A4.5 4.5 0 0 0 14 8v8a4.5 4.5 0 0 0 2.5-4zM14 3.2v2.1a7 7 0 0 1 0 13.4v2.1a9 9 0 0 0 0-17.6z"/>'),
    mute: svg('<path d="M4 9v6h4l5 4V5L8 9zm12.6 3 2.7-2.7-1.4-1.4-2.7 2.7-2.7-2.7-1.4 1.4 2.7 2.7-2.7 2.7 1.4 1.4 2.7-2.7 2.7 2.7 1.4-1.4z"/>'),
    fs: svg('<path d="M4 4h6v2H6v4H4zm10 0h6v6h-2V6h-4zM4 14h2v4h4v2H4zm14 0h2v6h-6v-2h4z"/>'),
    fsx: svg('<path d="M8 4h2v6H4V8h4zm6 0h2v4h4v2h-6zM4 14h6v6H8v-4H4zm10 0h6v2h-4v4h-2z"/>'),
    close: svg('<path d="m6.4 5 5.6 5.6L17.6 5 19 6.4 13.4 12l5.6 5.6-1.4 1.4-5.6-5.6L6.4 19 5 17.6l5.6-5.6L5 6.4z"/>'),
    info: svg('<path d="M12 2a10 10 0 1 1 0 20 10 10 0 0 1 0-20zm0 2a8 8 0 1 0 0 16 8 8 0 0 0 0-16zm-1 7h2v6h-2zm0-4h2v2h-2z"/>'),
    list: svg('<path d="M3 5h12v2H3zm0 4h12v2H3zm0 4h8v2H3zm14 0v6l5-3z"/>'),
    reset: svg('<path d="M12 5a7 7 0 1 1-6.93 8h2.02A5 5 0 1 0 12 7v3L7.5 6 12 2z"/>'),
    ext: svg('<path d="M14 3h7v7h-2V6.4l-9.3 9.3-1.4-1.4L17.6 5H14zM5 5h6v2H7v10h10v-4h2v6H5z"/>'),
  };

  /* ───────────── styles ───────────── */
  const CSS = `
  .vp{position:fixed;inset:0;z-index:1000;background:#000;color:#f2f4f7;display:flex;font:14px/1.4 system-ui,-apple-system,"Segoe UI",Roboto,Arial,sans-serif;
    -webkit-tap-highlight-color:transparent;--vpa:#2dd4bf;
    --bg:#0b0d10;--card:#15181d;--text:#e7e9ec;--muted:#98a1ad;--line:#272c34;--chip:#20252d;--accent:#2dd4bf;--accent-ink:#06201d;--ok:#4ade80;--err:#f97066;color-scheme:dark}
  .vp[hidden],.vp [hidden]{display:none !important}
  .vp *{box-sizing:border-box}
  .vp-main{display:flex;flex:1;min-width:0;min-height:0}
  .vp-stage{position:relative;flex:1;min-width:0;min-height:0;overflow:hidden;background:#000;touch-action:none;user-select:none;-webkit-user-select:none;outline:none}
  .vp-layer{position:absolute;inset:0;transform-origin:0 0}
  .vp-layer>video,.vp-layer iframe,.vp-layer>.vp-frame{position:absolute;inset:0;width:100%;height:100%;border:0;background:#000}
  .vp-layer>video{object-fit:contain}
  .vp-layer>.vp-poster{position:absolute;inset:0;background:#000 center/contain no-repeat;transition:opacity .3s}
  .vp-shield{position:absolute;inset:0}
  .vp-shield.off{pointer-events:none}
  .vp-btn{appearance:none;border:0;background:transparent;color:inherit;width:42px;height:42px;border-radius:50%;display:inline-grid;place-items:center;cursor:pointer;padding:0;flex:0 0 auto;font:inherit}
  .vp-btn::after,.vp-tabs button::after,.vp-a::after{content:"";position:absolute;inset:-3px} .vp-tabs button::after{inset:-6px 0}
  .vp-btn,.vp-tabs button,.vp-a{position:relative}
  .vp-btn:hover{background:rgba(255,255,255,.14)}
  .vp-btn:focus-visible{outline:2px solid var(--vpa);outline-offset:-2px}
  .vp-btn svg{width:24px;height:24px;fill:currentColor}
  .vp-btn.on{color:var(--vpa)}
  .vp-btn[disabled]{opacity:.3;cursor:default;background:transparent}
  .vp-top{position:absolute;left:0;right:0;top:0;display:flex;align-items:center;gap:4px;padding:8px 8px 30px;
    background:linear-gradient(rgba(0,0,0,.72),rgba(0,0,0,0));transition:opacity .25s;z-index:3}
  .vp-title{flex:1;min-width:0;font-weight:600;font-size:15.5px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;padding:0 4px;text-shadow:0 1px 3px rgba(0,0,0,.6)}
  .vp-pos{opacity:.7;font-size:12.5px;font-variant-numeric:tabular-nums;padding:0 6px;white-space:nowrap}
  .vp-ctrl{position:absolute;left:0;right:0;bottom:0;padding:34px 6px max(6px,env(safe-area-inset-bottom));background:linear-gradient(rgba(0,0,0,0),rgba(0,0,0,.78));transition:opacity .25s;z-index:3}
  .vp-row{display:flex;align-items:center;gap:0}
  .vp-time{font-size:13px;font-variant-numeric:tabular-nums;margin:0 8px;white-space:nowrap;opacity:.92}
  .vp-gap{flex:1}
  .vp-rate{width:auto;min-width:48px;padding:0 10px;border-radius:21px;font-weight:700;font-size:13.5px;letter-spacing:.2px}
  .vp-rate.slow{background:var(--vpa);color:#04201c}
  .vp-rate.slow:hover{background:#5eead4}
  .vp-seek{position:relative;height:22px;margin:0 8px 2px;cursor:pointer;touch-action:none}
  .vp-tr{position:absolute;left:0;right:0;top:9px;height:4px;border-radius:2px;background:rgba(255,255,255,.24);overflow:hidden;transition:top .12s,height .12s}
  .vp-seek:hover .vp-tr,.vp-seek.drag .vp-tr{top:8px;height:6px}
  .vp-buf,.vp-played{position:absolute;left:0;top:0;bottom:0;width:0}
  .vp-buf{background:rgba(255,255,255,.32)} .vp-played{background:var(--vpa)}
  .vp-mk{position:absolute;top:0;bottom:0;background:rgba(238,243,236,.5);box-shadow:inset 2px 0 0 #eef3ec,inset -2px 0 0 #eef3ec;pointer-events:none}
  .vp-mk.one{width:3px !important;margin-left:-1px;background:#eef3ec;box-shadow:none}
  /* a match's events on the bar: goals, cards, substitutions (item.events() → [{ t, k, label }]) */
  /* a match's events on the bar: the home team's above it, the away team's below, each an icon on a stem */
  .vp-seek.has-ev{height:70px}
  .vp-seek.has-ev .vp-tr{top:32px}.vp-seek.has-ev:hover .vp-tr,.vp-seek.has-ev.drag .vp-tr{top:31px}
  .vp-seek.has-ev .vp-knob{top:28px}
  .vp-seek.has-ev .vp-tip{bottom:72px}
  .vp-evs{position:absolute;left:0;right:0;top:0;bottom:0;pointer-events:none}
  .vp-ev{position:absolute;top:0;bottom:0;width:0}
  .vp-ev i{position:absolute;left:-1px;width:2px;background:rgba(255,255,255,.55)}
  .vp-ev svg{position:absolute;left:-9px;width:18px;height:18px;transition:transform .12s;filter:drop-shadow(0 1px 2px rgba(0,0,0,.6))}
  .vp-ev.up i{top:20px;height:12px}.vp-ev.up svg{top:2px;transform-origin:50% 100%}
  .vp-ev.dn i{top:38px;height:12px}.vp-ev.dn svg{top:50px;transform-origin:50% 0}
  .vp-ev.near svg{transform:scale(1.35)}
  .vp-ev.mid i{top:24px;height:22px;background:#fff}.vp-ev.mid svg{top:6px;width:16px;height:16px;left:-8px;transform-origin:50% 100%}
  .vp-knob{position:absolute;top:5px;width:14px;height:14px;margin-left:-7px;border-radius:50%;background:var(--vpa);transform:scale(0);transition:transform .12s;box-shadow:0 0 0 3px rgba(45,212,191,.25)}
  .vp-seek:hover .vp-knob,.vp-seek.drag .vp-knob,.vp-seek:focus-visible .vp-knob{transform:scale(1)}
  .vp-seek:focus-visible{outline:none}
  .vp-tip{position:absolute;bottom:24px;transform:translateX(-50%);background:rgba(10,12,15,.92);padding:2px 7px;border-radius:5px;font-size:12px;font-variant-numeric:tabular-nums;pointer-events:none;display:none;white-space:nowrap}
  .vp-seek:hover .vp-tip,.vp-seek.drag .vp-tip{display:block}
  .vp-top,.vp-ctrl{pointer-events:none}
  .vp-top>*,.vp-ctrl>.vp-row>*,.vp-ctrl>.vp-seek{pointer-events:auto}
  .vp-ctrl>.vp-row>.vp-gap,.vp-top>.vp-title,.vp-top>.vp-pos{pointer-events:none}
  .vp.idle .vp-top,.vp.idle .vp-ctrl,.vp.idle .vp-menu{opacity:0;pointer-events:none}
  .vp.idle .vp-top *,.vp.idle .vp-ctrl *{pointer-events:none !important}
  .vp.idle .vp-stage{cursor:none}
  .vp-center{position:absolute;left:50%;top:50%;transform:translate(-50%,-50%);display:flex;align-items:center;gap:22px;z-index:2;pointer-events:none;transition:opacity .25s}
  .vp-center>*{pointer-events:auto}
  .vp.idle .vp-center .vp-big{opacity:0;pointer-events:none}
  .vp.fasting .vp-center{opacity:0;pointer-events:none}
  .vp.zoomed .vp-center{display:none}
  .vp-center .vp-big[disabled]{visibility:hidden}
  /* frame by frame: nothing over the picture (the big play / previous / next come back with play or the next clip) */
  .vp.stepping .vp-center{display:none}
  .vp-big{width:72px;height:72px;background:rgba(0,0,0,.5);backdrop-filter:blur(4px);-webkit-backdrop-filter:blur(4px)}
  .vp-big svg{width:38px;height:38px}
  .vp-big.sm{width:52px;height:52px} .vp-big.sm svg{width:28px;height:28px}
  .vp-big:hover{background:rgba(0,0,0,.7)}
  .vp.vswipe .vp-center .vp-big.sm{display:none}
  .vp.vswipe .vp-big:not(.sm){width:96px;height:96px;background:none;backdrop-filter:none;-webkit-backdrop-filter:none;opacity:.45;filter:drop-shadow(0 2px 6px rgba(0,0,0,.5))}
  .vp.vswipe .vp-big:not(.sm) svg{width:78px;height:78px}
  .vp.vswipe:not(.paused) .vp-center .vp-big{opacity:0;pointer-events:none}
  .vp-spin{width:46px;height:46px;border:4px solid rgba(255,255,255,.22);border-top-color:#fff;border-radius:50%;animation:vpspin .9s linear infinite;pointer-events:none}
  @keyframes vpspin{to{transform:rotate(360deg)}}
  .vp-flash{position:absolute;left:50%;top:16%;transform:translateX(-50%);background:rgba(0,0,0,.62);padding:6px 14px;border-radius:20px;font-weight:700;font-size:14px;
    opacity:0;transition:opacity .25s;pointer-events:none;z-index:4;white-space:nowrap}
  .vp-flash.on{opacity:1}
  /* a finger's taps on the left or right of the picture: back or forward 10 seconds a tap, as on YouTube */
  .vp-skip{position:absolute;top:0;bottom:0;width:38%;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:8px;z-index:3;
    pointer-events:none;opacity:0;transition:opacity .3s;background:rgba(255,255,255,.12);color:#fff;font-weight:700;font-size:14px;font-variant-numeric:tabular-nums;text-shadow:0 1px 3px rgba(0,0,0,.7)}
  .vp-skip .ar{filter:drop-shadow(0 1px 2px rgba(0,0,0,.6))}
  .vp-skip.l{left:0;border-radius:0 50% 50% 0/0 50% 50% 0} .vp-skip.r{right:0;border-radius:50% 0 0 50%/50% 0 0 50%}
  .vp-skip.on{opacity:1;transition:opacity .08s}
  .vp-skip .ar{display:flex;gap:2px} .vp-skip.l .ar{flex-direction:row-reverse}
  .vp-skip .ar i{width:0;height:0;border-top:8px solid transparent;border-bottom:8px solid transparent;border-left:12px solid #fff;opacity:.35;animation:vpskip .6s linear infinite}
  .vp-skip.l .ar i{border-left:0;border-right:12px solid #fff}
  .vp-skip .ar i:nth-child(2){animation-delay:.2s} .vp-skip .ar i:nth-child(3){animation-delay:.4s}
  @keyframes vpskip{0%,100%{opacity:.35}30%{opacity:1}}
  @media (prefers-reduced-motion:reduce){ .vp-skip .ar i{animation:none;opacity:1} }
  .vp-touch{display:none;color:#98a1ad;font-size:12px;margin:14px 4px 0;line-height:1.6}
  @media (pointer:coarse){ .vp-touch{display:block} }
  /* the scoreboard in the corner of a whole match's recording (item.scoreboard(t)): chalk on mown grass, the clock first;
     the added time in a white tab under the clock, the red cards standing on the board's top edge over the team (one card, then ×2, ×3, ×4) */
  .vp-sb{position:absolute;left:10px;top:16px;z-index:2;pointer-events:none;transform-origin:0 0;transition:top .2s,left .2s;font-family:'Sofia Sans Condensed','Sofia Sans',system-ui,sans-serif}
  .vp-sbb{display:inline-flex;align-items:center;gap:6px;height:24px;padding:0 8px;border-radius:5px;background:repeating-linear-gradient(90deg,#2a7a4b 0 12px,#2f8552 12px 24px);border:1.5px solid rgba(255,255,255,.9);color:#fff;box-shadow:0 1px 3px rgba(0,0,0,.35);font-weight:800;font-size:13px;white-space:nowrap}
  .vp-sbb .n{font-family:'Sofia Sans Extra Condensed','Sofia Sans Condensed',sans-serif;font-variant-numeric:tabular-nums;font-weight:800}
  .vp-sbb .clk{position:relative;display:inline-flex;justify-content:center;font-size:17px}
  .vp-sbb .clk.stop{font-size:14px;background:#ef3b36;padding:0 5px;border-radius:3px;line-height:18px}
  .vp-sbb .add{position:absolute;left:50%;top:100%;transform:translateX(-50%);margin-top:4px;padding:0 5px;border-radius:0 0 4px 4px;background:#fff;color:#0f2a1e;font-size:13px;line-height:16px;box-shadow:0 1px 2px rgba(0,0,0,.35)}
  .vp-sbb .sep{width:1.5px;align-self:stretch;margin:4px 0;background:rgba(255,255,255,.8)}
  .vp-sbb .tm{position:relative}
  .vp-sbb .rc{position:absolute;left:50%;bottom:calc(100% + 1px);transform:translateX(-50%);display:flex;gap:2px}
  .vp-sbb .rc i{display:block;width:7px;height:10px;border-radius:1.5px;background:#ef3b36;box-shadow:0 0 0 1px #fff}
  .vp-sbb .rc{align-items:flex-end;gap:3px} .vp-sbb .rc b{font-size:12px;font-weight:900;line-height:10px;color:#fff;text-shadow:0 0 2px #000,0 1px 2px #000}
  .vp-sbb .sc{font-size:18px}
  .vp-badges{position:absolute;right:10px;top:58px;display:flex;flex-direction:column;align-items:flex-end;gap:6px;z-index:3}
  .vp-badge{display:flex;align-items:center;gap:2px;background:rgba(0,0,0,.62);border-radius:18px;padding:0 0 0 11px;font-weight:700;font-size:13px;height:34px}
  button.vp-badge.mute{appearance:none;border:0;color:#fff;font:inherit;font-weight:700;font-size:13px;gap:6px;padding:0 13px 0 9px;cursor:pointer;background:rgba(220,38,38,.85)}
  button.vp-badge.mute svg{width:18px;height:18px;fill:currentColor}
  .vp-badge .vp-btn{width:34px;height:34px}
  .vp-badge .vp-btn svg{width:19px;height:19px}
  .vp-badge.rate{padding:0 11px;color:#04201c;background:var(--vpa)}
  .vp-badge.cut{max-width:min(78vw,420px);gap:8px;padding-left:12px}
  .vp-badge.cut .vp-cutt{overflow:hidden;text-overflow:ellipsis;white-space:nowrap;min-width:0}
  .vp-badge.cut .vp-cutr{font-weight:500;opacity:.8;font-variant-numeric:tabular-nums;white-space:nowrap}
  .vp-menu{position:absolute;right:8px;bottom:70px;background:rgba(18,20,24,.97);border:1px solid #2a2f37;border-radius:14px;padding:8px;z-index:5;box-shadow:0 8px 28px rgba(0,0,0,.5);width:236px}
  .vp-menu h4{margin:2px 4px 8px;font-size:12px;font-weight:600;color:#98a1ad;text-transform:uppercase;letter-spacing:.6px}
  .vp-menu .grid{display:grid;grid-template-columns:repeat(4,1fr);gap:5px}
  .vp-menu button{appearance:none;border:1px solid #2a2f37;background:#1b1f25;color:#e7e9ec;border-radius:9px;height:36px;font:inherit;font-weight:700;font-size:13px;cursor:pointer;padding:0}
  .vp-menu button.on{background:var(--vpa);border-color:var(--vpa);color:#04201c}
  .vp-menu button.slowk{border-color:#2f5f5a}
  .vp-menu p{margin:8px 4px 2px;font-size:12px;color:#98a1ad}
  .vp-nextc{position:absolute;left:14px;bottom:86px;max-width:min(78%,460px);background:rgba(10,12,15,.82);border-radius:12px;padding:8px 14px;z-index:4;
    opacity:0;transform:translateY(10px);transition:opacity .3s,transform .3s;pointer-events:none}
  .vp-nextc.on{opacity:1;transform:none}
  .vp-nextc small{display:block;color:#98a1ad;font-size:11.5px;text-transform:uppercase;letter-spacing:.6px}
  .vp-nextc b{display:block;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
  .vp-msg{position:absolute;left:50%;top:50%;transform:translate(-50%,-50%);width:min(88%,440px);text-align:center;background:rgba(14,16,20,.92);border:1px solid #2a2f37;border-radius:14px;padding:18px;z-index:4}
  .vp-msg p{margin:0 0 12px;color:#cbd2da}
  .vp-msg .acts{display:flex;gap:8px;justify-content:center;flex-wrap:wrap}
  .vp-a{display:inline-flex;align-items:center;gap:6px;border-radius:10px;padding:9px 14px;background:var(--vpa);color:#04201c;font-weight:700;text-decoration:none;border:0;cursor:pointer;font:inherit;font-weight:700}
  .vp-a.sec{background:#232830;color:#e7e9ec}
  .vp-a svg{width:18px;height:18px;fill:currentColor}
  .vp-note{position:absolute;left:50%;bottom:76px;transform:translateX(-50%);background:rgba(10,12,15,.85);border-radius:10px;padding:6px 12px;font-size:12.5px;color:#cbd2da;z-index:4;max-width:90%;text-align:center}
  .vp-side{width:372px;flex:0 0 372px;background:#0f1114;border-left:1px solid #20242b;display:flex;flex-direction:column;min-height:0;color:var(--text)}
  .vp.noside .vp-side{display:none}
  .vp-head{padding:14px 14px 4px}
  .vp-head h2{margin:0;font-size:16.5px;line-height:1.3}
  .vp-tabs{display:flex;gap:6px;padding:10px 12px 8px;border-bottom:1px solid #20242b}
  .vp-tabs button{flex:1;appearance:none;border:0;border-radius:9px;background:transparent;color:#98a1ad;font:inherit;font-weight:600;font-size:13.5px;padding:7px 8px;cursor:pointer}
  .vp-tabs button.on{background:#1d2128;color:#f2f4f7}
  .vp-pane{flex:1;overflow:auto;padding:10px 12px 18px;overscroll-behavior:contain}
  .vp-auto{display:flex;align-items:center;justify-content:space-between;gap:10px;padding:2px 4px 10px;font-size:13px;color:#cbd2da;cursor:pointer}
  .vp-sw{position:relative;width:38px;height:22px;border-radius:11px;background:#353b45;flex:0 0 auto;transition:background .2s}
  .vp-sw::after{content:"";position:absolute;left:3px;top:3px;width:16px;height:16px;border-radius:50%;background:#fff;transition:transform .2s}
  .vp-auto.on .vp-sw{background:var(--vpa)} .vp-auto.on .vp-sw::after{transform:translateX(16px)}
  .vp-q{list-style:none;margin:0;padding:0}
  .vp-qi{display:flex;gap:10px;align-items:center;padding:6px;border-radius:10px;cursor:pointer;width:100%;appearance:none;border:0;background:transparent;color:inherit;font:inherit;text-align:left}
  .vp-qi:hover{background:#171a20}
  .vp-qi.on{background:#1b2a2a}
  .vp-qi .th{position:relative;width:118px;flex:0 0 118px;aspect-ratio:16/9;border-radius:7px;background:#1b1f25 center/cover no-repeat;overflow:hidden}
  .vp-qi .th i{position:absolute;right:4px;bottom:4px;font-style:normal;font-size:11px;font-weight:700;background:rgba(0,0,0,.75);padding:0 4px;border-radius:3px}
  .vp-qi.on .th::after{content:"";position:absolute;inset:0;border:2px solid var(--vpa);border-radius:7px}
  .vp-qi .tt{font-size:13.5px;line-height:1.3;display:-webkit-box;-webkit-line-clamp:3;-webkit-box-orient:vertical;overflow:hidden}
  .vp-qi .n{font-size:11.5px;color:#7d8794;width:16px;text-align:center;flex:0 0 16px;font-variant-numeric:tabular-nums}
  .vp-qi.skip .tt{color:#98a1ad}
  .vp-info{font-size:14px}
  /* phones and narrow windows: the picture on top, the list under it */
  .vp.col .vp-main{flex-direction:column}
  .vp.col .vp-stage{flex:0 0 auto;height:var(--sh,56vw)}
  .vp.col .vp-side{width:auto;flex:1 1 auto;border-left:0;border-top:1px solid #20242b}
  .vp-head{display:none;align-items:flex-start;gap:8px} .vp-head h2{flex:1;min-width:0}
  .vp.col .vp-head{display:flex}
  .vp.col .vp-ctrl{padding-top:16px} .vp.col .vp-top{padding-bottom:14px}
  /* a phone on its side, or full screen: only the picture; the list slides in over it */
  .vp.full .vp-side{position:absolute;right:0;top:0;bottom:0;width:min(372px,88vw);z-index:6;box-shadow:-10px 0 30px rgba(0,0,0,.5);transform:translateX(105%);transition:transform .25s;display:flex}
  .vp.full.sideon .vp-side{transform:none}
  /* in full screen the details slide in over the picture: an X closes them, and so does sliding them to the right */
  .vp-sidex{display:none;flex:0 0 auto;margin:-6px -6px 0 0}
  .vp.full .vp-head{display:flex;padding:10px 10px 4px 22px} .vp.full .vp-sidex{display:inline-grid}
  .vp.full .vp-side{touch-action:pan-y;padding-left:0}
  .vp.full .vp-side::before{content:"";position:absolute;left:7px;top:50%;width:4px;height:48px;margin-top:-24px;border-radius:2px;background:rgba(255,255,255,.28)}
  .vp.full .vp-tabs,.vp.full .vp-pane{margin-left:12px}
  .vp.full .vp-side.drag{transition:none}
  /* the page-filling full screen (no full screen in the browser: an iPhone) */
  .vp.pfs{height:100vh;height:100dvh}
  /* a phone: full screen in place of "repeat" */
  /* (and "play the next one", which looks like it: it is a switch in the queue tab) */
  @media (max-width:560px), (pointer:coarse){ .vp .vp-loop,.vp .vp-row [data-a="auto"]{display:none} }
  .vp.full.noside .vp-side{display:flex}
  .vp .hide-s{display:inline-grid}
  .vp.col [data-a="side"]{display:none}
  @media (max-width:560px){ .vp .hide-s{display:none} .vp-btn{width:40px;height:40px} .vp-time{margin:0 4px;font-size:12.5px} .vp-title{font-size:14.5px} }
  .vp .when-paused{display:none} .vp.paused .when-paused{display:inline-grid} .vp.paused .when-playing{display:none}
  @media (max-width:560px){ .vp.paused .hide-paused-s{display:none} }
  /* a phone: frame by frame always at hand (a tap pauses), in place of the bar's previous / next (the big ones over the
     picture stay) */
  @media (max-width:560px){ .vp .vp-row .when-paused{display:inline-grid} .vp .vp-row [data-a="prev"],.vp .vp-row [data-a="next"]{display:none} }
  .vp .vp-btn[hidden]{display:none !important}
  .vp-kbd{color:#98a1ad;font-size:12px;margin:14px 4px 0;line-height:1.7}
  .vp-kbd kbd{display:inline-block;min-width:20px;padding:0 5px;border:1px solid #333a44;border-bottom-width:2px;border-radius:5px;background:#171a20;color:#e7e9ec;font:600 11.5px/18px system-ui;text-align:center}
  /* the gallery's previews */
  .vprev{position:absolute;inset:0;width:100%;height:100%;object-fit:cover;opacity:0;transition:opacity .35s;pointer-events:none;background:#000}
  .vprev.on{opacity:1}
  `;

  /* ───────────── the player's parts ───────────── */
  let R, SBD, ST, LAYER, POSTER, FRAME, SHIELD, CENTER, FLASH, SKIPEL, BADGES, MENU, NEXTC, MSG, NOTE, SIDE, PANE, TITLE, POS, SEEK, BUF, PLAYED, KNOB, TIP, TIME;
  const V = [];
  let items = [], idx = 0, opt = {}, mode = '', cur = 0, tab = 'queue';
  // the sound as last left: muted or not (a stored volume that makes no sense is full volume: the player has no volume slider)
  const vol0 = load(K.vol) || {};
  let rate = 1, auto = load(K.auto) !== false, loop = false, vol = { v: isFinite(vol0.v) && vol0.v > 0.05 ? Math.min(1, vol0.v) : 1, m: vol0.m === true };
  let sideWanted = load(K.side) !== false, sideOpen = false, pfs = false;
  let z = { s: 1, x: 0, y: 0 }, ar = 16 / 9;
  let yt = null, ytReady = null, ytTime = 0, ytDur = 0, ytState = -1;
  let rng = null, mk = null;          // a cut being played { start, end, label, wait }; the marks of a cut being made { a, b }
  let idleT = 0, flashT = 0, nextT = 0, noteT = 0, loadT = 0, raf = 0, wasPlaying = false, failed = false, opener = null;
  let tries = 0, okAt = 0, retryT = 0, stallT = 0;   // a file whose connection dropped: started again where it was (item.retry)
  const DUR = load(K.dur) || {};

  (() => { const st = document.createElement('style'); st.textContent = CSS; document.head.appendChild(st); })();
  function build(){
    if (R) return;
    R = document.createElement('div');
    R.className = 'vp'; R.hidden = true;
    R.setAttribute('role', 'dialog'); R.setAttribute('aria-modal', 'true'); R.setAttribute('aria-label', 'Видео');
    R.innerHTML = `<div class="vp-main">
      <div class="vp-stage" tabindex="-1">
        <div class="vp-layer"><div class="vp-poster"></div><video playsinline preload="auto"></video><video playsinline preload="auto" hidden></video><div class="vp-frame" hidden></div></div>
        <div class="vp-shield"></div>
        <div class="vp-sb" hidden aria-hidden="true"></div>
        <div class="vp-center"><button class="vp-btn vp-big sm" data-a="prev" aria-label="Предишно">${IC.prev}</button><button class="vp-btn vp-big" data-a="toggle" aria-label="Пусни">${IC.play}</button><button class="vp-btn vp-big sm" data-a="next" aria-label="Следващо">${IC.next}</button></div>
        <div class="vp-flash" aria-live="polite"></div>
        <div class="vp-skip" aria-live="polite"><span class="ar" aria-hidden="true"><i></i><i></i><i></i></span><b></b></div>
        <div class="vp-badges"></div>
        <div class="vp-nextc"></div>
        <div class="vp-top">
          <button class="vp-btn" data-a="close" aria-label="Затвори" title="Затвори (Esc)">${IC.close}</button>
          <div class="vp-title"></div><span class="vp-pos"></span>
          <button class="vp-btn" data-a="info" aria-label="Детайли" title="Детайли (I)">${IC.info}</button>
          <button class="vp-btn" data-a="side" aria-label="Списък" title="Списък">${IC.list}</button>
        </div>
        <div class="vp-ctrl">
          <div class="vp-seek" role="slider" tabindex="0" aria-label="Позиция" aria-valuemin="0"><div class="vp-tr"><div class="vp-buf"></div><div class="vp-played"></div><div class="vp-mk" hidden></div></div><div class="vp-evs" aria-hidden="true"></div><div class="vp-knob"></div><div class="vp-tip"></div></div>
          <div class="vp-row">
            <button class="vp-btn" data-a="toggle" aria-label="Пусни / спри" title="Пусни / спри (интервал)">${IC.play}</button>
            <button class="vp-btn when-paused" data-a="fback" aria-label="Кадър назад" title="Кадър назад (,)">${IC.fback}</button>
            <button class="vp-btn when-paused" data-a="ffwd" aria-label="Кадър напред" title="Кадър напред (.)">${IC.ffwd}</button>
            <button class="vp-btn hide-paused-s" data-a="prev" aria-label="Предишно" title="Предишно (P)">${IC.prev}</button>
            <button class="vp-btn hide-paused-s" data-a="next" aria-label="Следващо" title="Следващо (N)">${IC.next}</button>
            <span class="vp-time"></span>
            <span class="vp-gap"></span>
            <button class="vp-btn vp-rate" data-a="rate" aria-label="Скорост" title="Скорост ([ ])">1×</button>
            <button class="vp-btn hide-s" data-a="zout" aria-label="Намали" title="Намали (−)">${IC.zout}</button>
            <button class="vp-btn hide-s" data-a="zin" aria-label="Увеличи" title="Увеличи (+)">${IC.zin}</button>
            <button class="vp-btn vp-loop" data-a="loop" aria-label="Повтаряй клипа" title="Повтаряй клипа (L)">${IC.loop}</button>
            <button class="vp-btn hide-s" data-a="auto" aria-label="Пускай следващото" title="Пускай следващото (A)">${IC.auto}</button>
            <button class="vp-btn hide-s" data-a="mute" aria-label="Звук" title="Звук (M)">${IC.vol}</button>
            <button class="vp-btn" data-a="fs" aria-label="Цял екран" title="Цял екран (F)">${IC.fs}</button>
          </div>
        </div>
        <div class="vp-menu" hidden></div>
      </div>
      <aside class="vp-side">
        <div class="vp-head"><h2></h2><button class="vp-btn vp-sidex" data-a="sidex" aria-label="Затвори панела" title="Затвори панела">${IC.close}</button></div>
        <div class="vp-tabs" role="tablist"><button data-tab="queue" role="tab">Следващи</button><button data-tab="info" role="tab">Детайли</button></div>
        <div class="vp-pane"></div>
      </aside></div>`;
    document.body.appendChild(R);
    const q = s => R.querySelector(s);
    ST = q('.vp-stage'); LAYER = q('.vp-layer'); POSTER = q('.vp-poster'); FRAME = q('.vp-frame'); SHIELD = q('.vp-shield'); CENTER = q('.vp-center');
    SBD = q('.vp-sb'); FLASH = q('.vp-flash'); SKIPEL = q('.vp-skip'); BADGES = q('.vp-badges'); MENU = q('.vp-menu'); NEXTC = q('.vp-nextc'); SIDE = q('.vp-side'); PANE = q('.vp-pane');
    TITLE = q('.vp-title'); POS = q('.vp-pos'); SEEK = q('.vp-seek'); BUF = q('.vp-buf'); PLAYED = q('.vp-played'); KNOB = q('.vp-knob'); TIP = q('.vp-tip'); TIME = q('.vp-time');
    V.push(...R.querySelectorAll('.vp-layer>video'));
    V.forEach(bindVideo);
    R.addEventListener('click', onClick);
    R.addEventListener('pointermove', poke, { passive: true });
    document.addEventListener('keydown', e => { if (R && !R.hidden) onKey(e); });
    document.addEventListener('keyup', e => { if (R && !R.hidden && e.key === ' ') spaceUp(e); });
    window.addEventListener('blur', () => { if (fastOn) endFast(); spaceAt = 0; clearTimeout(holdT); });
    bindGestures(); bindSideSwipe();
    bindSeek();
    window.addEventListener('resize', layout);
    document.addEventListener('fullscreenchange', () => { layout(); paintButtons(); });
    document.addEventListener('webkitfullscreenchange', () => { layout(); paintButtons(); });
  }

  /* ───────────── what is playing ───────────── */
  const it = () => items[idx];
  const playable = x => x && x.kind !== 'link';
  const vid = () => V[cur];
  function mPlay(){
    if (mode === 'file') {
      const v = vid(), p = v.play();
      if (p && p.catch) p.catch(e => {
        if (!e || e.name !== 'NotAllowedError' || v !== vid()) return;
        const o = V[1 - cur];
        if (!v.dataset.ok && o.dataset.ok) {
          o.pause(); o.crossOrigin = v.crossOrigin; if (!v.crossOrigin) o.removeAttribute('crossorigin');
          o.dataset.src = v.dataset.src; o.dataset.id = v.dataset.id; o.src = v.getAttribute('src');
          v.pause(); v.hidden = true; o.hidden = false; cur = 1 - cur; applyVol(); applyRate();
          const p2 = o.play(); if (p2 && p2.catch) p2.catch(() => { paint(); poke(); });
        } else { paint(); poke(); }
      });
    }
    else if (mode === 'yt' && yt && yt.playVideo) yt.playVideo();
  }
  function mPause(){ if (mode === 'file') { vid()._paused = Date.now(); vid().pause(); } else if (mode === 'yt' && yt && yt.pauseVideo) yt.pauseVideo(); }
  function mPaused(){ if (mode === 'file') return vid().paused; if (mode === 'yt') return ytState !== 1 && ytState !== 3; return true; }
  function mTime(){ if (mode === 'file') return vid().currentTime || 0; if (mode === 'yt') return ytTime; return 0; }
  function mDur(){ if (mode === 'file') { const d = vid().duration; return isFinite(d) ? d : 0; } if (mode === 'yt') return ytDur; return 0; }
  function mSeek(t){
    t = clamp(t, 0, mDur() || 0);
    if (mode === 'file') vid().currentTime = t;
    else if (mode === 'yt' && yt && yt.seekTo) { yt.seekTo(t, true); ytTime = t; }
  }
  // the stretch the bar stands for: a cut being played, or the whole video
  const lo = () => (rng ? rng.start : 0);
  const hi = () => (rng ? Math.min(rng.end, mDur() || rng.end) : mDur());
  const span = () => Math.max(0, hi() - lo());
  const seekIn = t => mSeek(rng ? clamp(t, rng.start, hi()) : t);
  const atEnd = () => rng && mTime() >= hi() - 0.05;
  function mBuffered(){
    if (mode === 'yt' && yt && yt.getVideoLoadedFraction) try { return yt.getVideoLoadedFraction() || 0; } catch (e) { return 0; }
    if (mode !== 'file') return 0;
    const v = vid(), b = v.buffered, t = v.currentTime, d = mDur();
    for (let i = 0; i < b.length; i++) if (b.start(i) <= t + 0.5 && b.end(i) >= t) return d ? b.end(i) / d : 0;
    return 0;
  }
  function applyRate(){
    if (mode === 'file') { const v = vid(); try { v.playbackRate = rate; } catch (e) { rate = 0.25; v.playbackRate = rate; } v.preservesPitch = rate >= 0.5; }
    else if (mode === 'yt' && yt && yt.setPlaybackRate) {
      const avail = (yt.getAvailablePlaybackRates && yt.getAvailablePlaybackRates()) || [0.25, 0.5, 0.75, 1, 1.25, 1.5, 2];
      yt.setPlaybackRate(avail.reduce((a, b) => Math.abs(b - rate) < Math.abs(a - rate) ? b : a, 1));
    }
  }
  function applyVol(){
    V.forEach(v => { v.muted = vol.m; v.volume = vol.v; });
    if (mode === 'yt' && yt && yt.mute) vol.m ? yt.mute() : yt.unMute();
  }
  const canRate = () => mode === 'file' || mode === 'yt';
  const canFrames = () => mode === 'file';

  function bindVideo(v){
    const mine = () => v === vid() && mode === 'file';
    v.addEventListener('loadedmetadata', () => {
      if (v.dataset.id && !(it() && it().range)) { const d = v.duration; if (isFinite(d) && d > 0 && DUR[v.dataset.id] !== Math.round(d)) { DUR[v.dataset.id] = Math.round(d); save(K.dur, DUR); } }
      if (!mine()) return;
      if (!v.videoWidth) { fail('codec'); return; }
      ar = v.videoWidth / v.videoHeight || 16 / 9;
      clearTimeout(loadT); layout(); paint();
    });
    v.addEventListener('loadeddata', () => { if (mine()) { POSTER.style.opacity = 0; paint(); } });
    v.addEventListener('playing', () => { v.dataset.ok = '1'; if (mine()) { POSTER.style.opacity = 0; paint(); idle(); preloadNext(); } });
    v.addEventListener('pause', () => { if (mine()) { paint(); poke(); } });
    v.addEventListener('waiting', () => { if (mine()) paint(); });
    v.addEventListener('canplay', () => { if (mine()) paint(); });
    v.addEventListener('ended', () => { if (mine()) ended(); });
    v.addEventListener('error', () => { if (mine() && v.getAttribute('src') && !recover(v)) fail('error'); });
    v.addEventListener('timeupdate', () => { if (!v.paused) v._on = Date.now(); if (mine() && tries && v.currentTime > okAt + 30) tries = 0; });   // playing well again
    v.addEventListener('seeking', () => { if (!v.paused) v._on = Date.now(); });
    // a download that never comes (the browser trying again and again without saying so): after 15 s, the same
    // moment from the second address
    const stall = () => {
      clearTimeout(stallT);
      if (!mine() || !(it() || {}).retry) return;
      const t = v.currentTime;
      stallT = setTimeout(() => { if (mine() && !failed && v.readyState < 3 && !v.paused && Math.abs(v.currentTime - t) < 0.5) recover(v, true); }, 15000);
    };
    v.addEventListener('waiting', stall);
    v.addEventListener('seeking', stall);
    ['playing', 'canplay', 'pause'].forEach(e => v.addEventListener(e, () => { if (mine()) clearTimeout(stallT); }));
    v.addEventListener('ratechange', () => { if (mine()) paintButtons(); });
  }

  // a long file from a site whose connection drops now and then (a jump far into a full match): the same file again,
  // from the same moment, a little later each time — from its second address (item.alt) after the first try — before
  // giving up
  function recover(v, stalled){
    const x = it();
    if (!x || !x.retry || failed || tries >= (x.alt ? 4 : 3)) return false;
    if (stalled && x.alt && !x.altOn) tries = Math.max(tries, 1);
    // (the browser pauses a video whose download failed: it was playing when it last played after the last pause)
    const t = isFinite(v.currentTime) ? v.currentTime : 0, wasOn = !v.paused || (v._on || 0) > (v._paused || 0);
    tries++; okAt = t;
    if (x.alt && tries >= 2) x.altOn = true;
    note(`Връзката с ${x.host || 'сайта'} прекъсна — пускаме отново от ${fmt(t)}…`, 6000);
    clearTimeout(retryT);
    retryT = setTimeout(() => {
      if (it() !== x || mode !== 'file' || vid() !== v) return;
      const go = () => { v.removeEventListener('loadedmetadata', go); try { v.currentTime = t; } catch (e) {} if (wasOn) mPlay(); };
      v.addEventListener('loadedmetadata', go);
      v.src = x.altOn ? x.alt : x.src; v.load();
    }, 800 * Math.min(tries, 2));
    return true;
  }

  // what a clip that can't be played here becomes: the source's own player (Google Drive), or a link
  function fail(why){
    const x = it();
    if (failed || !x) return;
    failed = true;
    clearTimeout(loadT);
    const v = vid();
    if (opt.onFail) try { opt.onFail(x, { why, code: v.error ? v.error.code : 0, t: v.currentTime || 0, duration: isFinite(v.duration) ? v.duration : 0, alt: !!x.altOn, tries }); } catch (e) {}
    v.pause(); v.removeAttribute('src'); delete v.dataset.src; try { v.load(); } catch (e) {}
    if (x.fallback) {
      showEmbed(x.fallback);
      note('Този клип се пуска в плейъра на Google Drive: без забавяне и кадър по кадър.');
      return;
    }
    mode = 'none';
    message(`${why === 'codec' ? 'Браузърът не може да покаже този видео формат.' : 'Видеото не може да се пусне тук.'}`, x.href);
  }

  function message(text, href){
    clearMsg();
    MSG = document.createElement('div');
    MSG.className = 'vp-msg';
    MSG.innerHTML = `<p>${esc(text)}</p><div class="acts">${href ? `<a class="vp-a" href="${esc(href)}" target="_blank" rel="noopener noreferrer">${IC.ext} Отвори</a>` : ''}
      ${items.length > 1 ? '<button class="vp-a sec" data-a="next">Следващо</button>' : ''}</div>`;
    ST.appendChild(MSG);
    paint();
  }
  const clearMsg = () => { if (MSG) { MSG.remove(); MSG = null; } };
  function note(t, ms = 5000){
    if (!NOTE) { NOTE = document.createElement('div'); NOTE.className = 'vp-note'; ST.appendChild(NOTE); }
    NOTE.textContent = t; NOTE.hidden = false; NOTE.onclick = null;
    clearTimeout(noteT); noteT = setTimeout(() => { if (NOTE) NOTE.hidden = true; }, ms);
  }

  function showEmbed(src){
    V.forEach(v => { v.pause(); v.hidden = true; });
    mode = 'embed';
    FRAME.hidden = false;
    FRAME.innerHTML = `<iframe src="${esc(src)}" allow="autoplay; encrypted-media; picture-in-picture; fullscreen" allowfullscreen referrerpolicy="strict-origin-when-cross-origin"></iframe>`;
    POSTER.style.opacity = 0;
    SHIELD.classList.toggle('off', z.s === 1);
    paint();
  }

  // YouTube: its player API, without its own controls, so the speed, the end of the clip and zoom work like the rest
  function ytApi(){
    if (window.YT && window.YT.Player) return Promise.resolve();
    if (ytReady) return ytReady;
    ytReady = new Promise((res, rej) => {
      const prev = window.onYouTubeIframeAPIReady;
      window.onYouTubeIframeAPIReady = () => { if (prev) try { prev(); } catch (e) {} res(); };
      const s = document.createElement('script'); s.src = 'https://www.youtube.com/iframe_api'; s.async = true;
      s.onerror = () => { ytReady = null; rej(new Error('YouTube')); };
      document.head.appendChild(s);
    });
    return ytReady;
  }
  function showYT(x){
    V.forEach(v => { v.pause(); v.hidden = true; });
    mode = 'yt'; ytTime = 0; ytDur = 0; ytState = -1;
    FRAME.hidden = false; FRAME.innerHTML = '<div></div>';
    const host = FRAME.firstChild, my = x;
    ytApi().then(() => {
      if (it() !== my) return;
      yt = new window.YT.Player(host, { videoId: x.ytid, width: '100%', height: '100%',
        playerVars: { autoplay: 1, controls: 0, rel: 0, modestbranding: 1, playsinline: 1, iv_load_policy: 3, disablekb: 1, fs: 0, origin: location.origin },
        events: {
          onReady: () => { if (it() !== my) return; applyRate(); applyVol(); ytDur = yt.getDuration() || 0; yt.playVideo(); paint(); },
          onStateChange: e => { if (it() !== my) return; ytState = e.data; if (e.data === 1) { POSTER.style.opacity = 0; idle(); } if (e.data === 0) ended(); paint(); poke(); },
          onError: () => { if (it() === my) { mode = 'none'; message('YouTube не пусна това видео тук.', x.href); } },
        } });
    }).catch(() => { if (it() === my) { mode = 'none'; message('YouTube не се зареди.', x.href); } });
  }
  function ytTick(){
    if (mode !== 'yt' || !yt || !yt.getCurrentTime) return;
    try { ytTime = yt.getCurrentTime() || 0; ytDur = yt.getDuration() || ytDur; } catch (e) {}
  }

  function show(i, how){
    if (!items.length) return;
    idx = clamp(i, 0, items.length - 1);
    const x = it();
    failed = false; tries = 0; okAt = 0; clearTimeout(retryT); clearTimeout(stallT); clearMsg(); if (NOTE) NOTE.hidden = true;
    clearTimeout(loadT); hideMenu();
    rng = null; mk = null; drawMarks();
    resetZoom(true);
    if (yt) { try { yt.destroy(); } catch (e) {} yt = null; }
    FRAME.innerHTML = ''; FRAME.hidden = true;
    SHIELD.classList.remove('off');
    ar = 16 / 9;
    POSTER.style.backgroundImage = x.posterBig || x.poster ? `url("${(x.posterBig || x.poster).replace(/"/g, '%22')}")` : 'none';
    POSTER.style.opacity = 1;
    R.classList.remove('stepping');
    TITLE.textContent = x.title || '';
    R.querySelector('.vp-head h2').textContent = x.title || '';
    POS.textContent = items.length > 1 ? `${idx + 1} / ${items.length}` : '';
    if (x.kind === 'file') {
      mode = 'file';
      // the clip that was got ready while the one before it played starts straight away
      let k = V.findIndex(v => v.dataset.src === x.src && v.getAttribute('src') && !v.error);
      if (k < 0) k = V[cur].paused || V[cur].ended ? cur : 1 - cur;
      const other = V[1 - k];
      other.pause(); other.hidden = true;
      // (the recording watched before lets go of its connection: a site that takes few has one for this one)
      if (x.retry && other.getAttribute('src')) { other.removeAttribute('src'); delete other.dataset.src; try { other.load(); } catch (e) {} }
      cur = k;
      const v = V[cur];
      v.hidden = false;
      if (v.dataset.src !== x.src || !v.getAttribute('src')) {
        v.crossOrigin = x.cors ? 'anonymous' : null;
        if (!x.cors) v.removeAttribute('crossorigin');
        v.dataset.src = x.src; v.dataset.id = x.id;
        v.preload = 'auto';
        v.src = x.src;
      } else if (v.ended || v.currentTime > 0.5 && how !== 'auto') v.currentTime = 0;
      if (v.readyState >= 1 && v.videoWidth) { ar = v.videoWidth / v.videoHeight; layout(); }
      applyVol(); applyRate();
      mPlay();
      // a slow start: Google Drive's own player is offered
      loadT = setTimeout(() => {
        if (it() !== x || mode !== 'file' || vid().readyState >= 2 || !x.fallback || failed) return;
        note('Зарежда бавно… Докоснете тук, за да го пуснете в плейъра на Google Drive.', 15000);
        NOTE.onclick = () => { NOTE.onclick = null; NOTE.hidden = true; fail('slow'); };
      }, 9000);
    } else if (x.kind === 'yt') showYT(x);
    else if (x.kind === 'embed') { showEmbed(x.src); note('Плейърът на източника: увеличението работи, скоростта — в неговите настройки.', 4500); }
    else { V.forEach(v => { v.pause(); v.hidden = true; }); mode = 'none'; message(x.msg || (x.host ? `Видеото е в ${x.host}.` : 'Видеото е на друг сайт.'), x.href); }
    if (how === 'auto') nextCard(x); else { clearTimeout(nextT); NEXTC.classList.remove('on'); }
    drawSide();
    paint(); poke();
    media(x);
    if (x.range) setRange(x.range);
    if (opt.onChange) try { opt.onChange(x); } catch (e) {}
  }

  // the next clip is got ready in the other <video> while this one plays, so it starts without a wait
  function preloadNext(){
    const n = nextIndex(1);
    if (n < 0 || lowData()) return;
    const x = items[n];
    if (!x || x.kind !== 'file' || (x.heavy && !hoverable() && !wifi())) return;
    // a site that takes few connections (item.retry): nothing is downloaded beside the video being watched
    if (x.retry || (it() || {}).retry) return;
    const o = V[1 - cur];
    if (o.dataset.src === x.src && o.getAttribute('src')) return;
    o.crossOrigin = x.cors ? 'anonymous' : null;
    if (!x.cors) o.removeAttribute('crossorigin');
    o.dataset.src = x.src; o.dataset.id = x.id;
    o.preload = x.stored ? 'metadata' : 'auto'; o.muted = true;   // (an uploaded clip: only its beginning, its traffic is counted)
    o.src = x.src;
    o.load();
  }
  function nextIndex(step){
    for (let k = 1; k <= items.length; k++) {
      const j = idx + step * k;
      if (j < 0 || j >= items.length) return -1;
      if (playable(items[j])) return j;
    }
    return -1;
  }
  function go(step, how){
    const j = how === 'auto' ? nextIndex(step) : idx + step;
    if (j < 0 || j >= items.length) { if (how === 'auto') { paint(); poke(); } return; }
    show(j, how);
  }
  function ended(){
    if (rng) { if (loop) { mSeek(rng.start); mPlay(); } else { paint(); poke(); } return; }
    if (loop) { mSeek(0); mPlay(); return; }
    if (auto && nextIndex(1) >= 0) { go(1, 'auto'); return; }
    paint(); poke();
  }
  function nextCard(x){
    NEXTC.innerHTML = `<small>Пуска се · ${idx + 1} / ${items.length}</small><b>${esc(x.title)}</b>`;
    NEXTC.classList.add('on');
    clearTimeout(nextT); nextT = setTimeout(() => NEXTC.classList.remove('on'), 2600);
  }

  /* ───────────── controls ───────────── */
  function paint(){
    if (!R || R.hidden) return;
    const paused = mPaused(), loading = mode === 'file' && !paused && vid().readyState < 3 && !failed;
    R.classList.toggle('paused', paused && mode !== 'embed' && mode !== 'none');
    if (!paused) R.classList.remove('stepping');
    R.querySelectorAll('[data-a="toggle"]').forEach(b => { b.innerHTML = paused ? IC.play : IC.pause; b.setAttribute('aria-label', paused ? 'Пусни' : 'Спри'); });
    const big = CENTER.querySelector('.vp-big:not(.sm)');
    big.hidden = loading || mode === 'embed' || mode === 'none' || !!MSG;
    // previous / next beside the big play-pause, playing or paused (they fade with it while a clip plays)
    CENTER.querySelectorAll('.vp-big.sm').forEach(b => { b.hidden = big.hidden; });
    let sp = CENTER.querySelector('.vp-spin');
    if (loading && !sp) { sp = document.createElement('div'); sp.className = 'vp-spin'; CENTER.appendChild(sp); }
    if (!loading && sp) sp.remove();
    R.querySelector('.vp-ctrl').style.visibility = mode === 'none' ? 'hidden' : '';
    paintButtons();
  }
  function paintButtons(){
    const has = j => j >= 0 && j < items.length;
    R.querySelectorAll('[data-a="prev"]').forEach(b => b.disabled = !has(idx - 1));
    R.querySelectorAll('[data-a="next"]').forEach(b => b.disabled = !has(idx + 1));
    const rb = R.querySelector('[data-a="rate"]');
    rb.textContent = rateLabel(rate); rb.classList.toggle('slow', rate < 1); rb.hidden = !canRate();
    R.querySelectorAll('[data-a="fback"],[data-a="ffwd"]').forEach(b => b.hidden = !canFrames());
    R.querySelector('[data-a="loop"]').classList.toggle('on', loop);
    R.querySelector('[data-a="auto"]').classList.toggle('on', auto);
    const mb = R.querySelector('[data-a="mute"]'); mb.innerHTML = vol.m ? IC.mute : IC.vol;
    const fsOn = !!(document.fullscreenElement || document.webkitFullscreenElement) || pfs;
    const fb = R.querySelector('[data-a="fs"]'); fb.innerHTML = fsOn ? IC.fsx : IC.fs; fb.hidden = false;
    fb.setAttribute('aria-label', fsOn ? 'Изход от цял екран' : 'Цял екран');
    R.querySelector('[data-a="side"]').classList.toggle('on', R.classList.contains('full') ? sideOpen : !R.classList.contains('noside'));
    SEEK.style.visibility = canRate() ? '' : 'hidden';
    TIME.style.visibility = canRate() ? '' : 'hidden';
    // what is changed from normal stays on screen: the speed and the zoom
    BADGES.innerHTML = (z.s > 1.01 ? `<div class="vp-badge">${z.s.toFixed(1)}×<button class="vp-btn" data-a="zreset" aria-label="Нормален размер" title="Нормален размер (0)">${IC.reset}</button></div>` : '')
      + (rate !== 1 && canRate() ? `<div class="vp-badge rate">${rateLabel(rate)}</div>` : '')
      // a cut: its name and stretch, and ✕ for the whole video
      + (rng ? `<div class="vp-badge cut" title="${esc(rng.label || '')}"><span class="vp-cutt">✂ ${esc(rng.label || 'Откъс')}</span><span class="vp-cutr">${fmt(rng.start)}–${fmt(rng.end)}</span><button class="vp-btn" data-a="rangex" aria-label="Цялото видео" title="Цялото видео">${IC.close}</button></div>` : '')
      // muted (remembered from before): said plainly, and one tap brings the sound back
      + (vol.m && (mode === 'file' || mode === 'yt') ? `<button class="vp-badge mute" data-a="unmute" title="Пусни звука (M)">${IC.mute}Без звук · пусни звука</button>` : '');
  }
  // the scoreboard of a whole match's recording: drawn again only when what it shows changes
  // in the picture's own top left corner (not on the black bands beside it), under the top bar while that shows, and a
  // little larger on a large picture
  let SBP = '';
  function placeBoard(){
    const v = vid(), sw = ST.clientWidth, sh = ST.clientHeight, ar = v && v.videoWidth ? v.videoWidth / v.videoHeight : 16 / 9;
    let w = sw, h = sw / ar;
    if (h > sh) { h = sh; w = sh * ar; }
    const ox = (sw - w) / 2, oy = (sh - h) / 2, bar = R.classList.contains('idle') ? 0 : 62;
    const pos = Math.round(ox + 10) + '|' + Math.round(Math.max(oy + 16, bar)) + '|' + clamp(w / 640, 1, 1.6).toFixed(2);
    if (pos === SBP) return;
    SBP = pos;
    const [l, t, z] = pos.split('|');
    SBD.style.left = l + 'px'; SBD.style.top = t + 'px'; SBD.style.transform = 'scale(' + z + ')';
  }
  let SBK = '';
  function drawBoard(){
    const x = it(), b = x && typeof x.scoreboard === 'function' && canRate() && mode === 'file' ? x.scoreboard(mTime(), mDur()) : null;
    const key = b ? [b.hc, b.ac, b.hs, b.as, b.rh, b.ra, b.clock, b.add, b.stop].join('|') : '';
    if (b) placeBoard();
    if (key === SBK) return;
    SBK = key;
    SBD.hidden = !b;
    if (!b) { SBD.innerHTML = ''; return; }
    // (one red: a card; more: one card and ×2, ×3, ×4 beside it)
    const reds = n => n ? `<span class="rc"><i></i>${n > 1 ? `<b class="n">×${n}</b>` : ''}</span>` : '';
    SBD.innerHTML = `<div class="vp-sbb"><span class="clk n${b.stop ? ' stop' : ''}">${esc(b.clock)}${b.add ? `<span class="add n">${esc(b.add)}</span>` : ''}</span><span class="sep"></span>`
      + `<span class="tm">${esc(b.hc)}${reds(b.rh)}</span><span class="sc n">${b.hs}:${b.as}</span><span class="tm">${esc(b.ac)}${reds(b.ra)}</span></div>`;
  }
  function tick(){
    raf = requestAnimationFrame(tick);
    if (!R || R.hidden) return;
    if (mode === 'yt') ytTick();
    if (rng) {
      // a cut: start at its beginning once the video can seek, and stop (or loop) at its end
      if (rng.wait && mDur()) { rng.wait = false; mSeek(rng.start); }
      else if (!rng.wait && !SEEK.classList.contains('drag') && !mPaused()) {
        if (mTime() >= hi() - 0.03) {
          if (loop) mSeek(rng.start);
          else if (it().range && auto && nextIndex(1) >= 0) go(1, 'auto');   // (a moment of a recording: the next moment)
          else { mPause(); mSeek(hi()); paint(); poke(); }
        }
        else if (mTime() < rng.start - 0.3) mSeek(rng.start);
      }
    }
    if (mk) drawMarks();
    drawEvents();
    drawBoard();
    const d = span(), t = clamp(mTime() - lo(), 0, d || 0);
    if (!SEEK.classList.contains('drag')) {
      const p = d ? t / d : 0;
      PLAYED.style.width = (p * 100) + '%'; KNOB.style.left = (p * 100) + '%';
      SEEK.setAttribute('aria-valuemax', Math.round(d)); SEEK.setAttribute('aria-valuenow', Math.round(t));
      SEEK.setAttribute('aria-valuetext', fmt(t) + ' от ' + fmt(d));
    }
    BUF.style.width = (mBuffered() * 100) + '%';
    const txt = d ? `${rate < 1 || mPaused() ? fmtFine(t) : fmt(t)} / ${fmt(d)}` : '';
    if (TIME.textContent !== txt) TIME.textContent = txt;
  }
  function flash(t){
    FLASH.textContent = t; FLASH.classList.add('on');
    clearTimeout(flashT); flashT = setTimeout(() => FLASH.classList.remove('on'), 900);
  }
  function setRate(r){
    rate = r; applyRate(); paintButtons(); flash(rateLabel(r) + (r < 1 ? ' · забавено' : ''));
    if (!MENU.hidden) drawMenu();
  }
  const stepRate = d => { const i = RATES.indexOf(rate); setRate(RATES[clamp((i < 0 ? 4 : i) + d, 0, RATES.length - 1)]); };
  function frame(d){
    if (!canFrames()) return;
    mPause();
    R.classList.add('stepping');
    seekIn(mTime() + d / FPS);
    flash(d < 0 ? '‹ кадър' : 'кадър ›');
  }
  function drawMenu(){
    MENU.innerHTML = `<h4>Скорост</h4><div class="grid">${RATES.filter(r => mode !== 'yt' || r >= 0.25).map(r =>
      `<button data-rate="${r}" class="${r === rate ? 'on' : ''}${r < 1 ? ' slowk' : ''}">${rateLabel(r)}</button>`).join('')}</div>
      <p>Забавен каданс: 0.25× или 0.1×. Кадър по кадър: спрете и натиснете ‹ ›.</p>`;
  }
  function hideMenu(){ if (MENU) MENU.hidden = true; }
  function toggleMenu(){ if (MENU.hidden) { drawMenu(); MENU.hidden = false; } else hideMenu(); poke(); }

  // full screen: the browser's own, or where it has none for a page (an iPhone) or refuses, the player fills the whole page
  // (pfs) with the same layout: the picture edge to edge, the details sliding in over it
  const fsAble = () => !!(document.fullscreenEnabled || document.webkitFullscreenEnabled) && !!(R.requestFullscreen || R.webkitRequestFullscreen);
  function setPfs(on){ pfs = on; R.classList.toggle('pfs', on); layout(); paintButtons(); }
  function toggleFs(){
    const on = document.fullscreenElement || document.webkitFullscreenElement;
    if (on) (document.exitFullscreen || document.webkitExitFullscreen).call(document);
    else if (pfs) setPfs(false);
    else if (!fsAble()) setPfs(true);
    else {
      let p;
      try { p = (R.requestFullscreen || R.webkitRequestFullscreen).call(R); } catch (e) { setPfs(true); return; }
      // a phone turns the picture sideways for a wide clip
      const lock = () => { try { if (ar > 1.2 && screen.orientation && screen.orientation.lock) screen.orientation.lock('landscape').catch(() => {}); } catch (e) {} };
      if (p && p.then) p.then(lock).catch(() => setPfs(true)); else lock();
    }
  }

  // the controls hide themselves while a clip plays; any movement brings them back
  function poke(){
    if (!R || R.hidden) return;
    R.classList.remove('idle');
    clearTimeout(idleT);
    idle();
  }
  function idle(){
    clearTimeout(idleT);
    idleT = setTimeout(() => {
      if (mPaused() || !MENU.hidden || SEEK.classList.contains('drag') || R.querySelector('.vp-ctrl:hover,.vp-top:hover')) return;
      R.classList.add('idle');
    }, 2600);
  }

  /* ───────────── zoom and pan ───────────── */
  // the picture's place inside the stage (a clip of another shape has black bands)
  function content(){
    const W = ST.clientWidth, H = ST.clientHeight;
    const a = mode === 'file' ? ar : W / H;
    let cw = W, ch = W / a;
    if (ch > H) { ch = H; cw = H * a; }
    return { W, H, cw, ch, ox: (W - cw) / 2, oy: (H - ch) / 2 };
  }
  function clampZ(){
    const c = content();
    const fit = (pos, size, off, view) => size * z.s > view ? clamp(pos, view - z.s * (off + size), -z.s * off) : (view - z.s * size) / 2 - z.s * off;
    z.x = fit(z.x, c.cw, c.ox, c.W); z.y = fit(z.y, c.ch, c.oy, c.H);
  }
  function applyZ(anim){
    if (z.s <= 1.001) { z.s = 1; z.x = 0; z.y = 0; } else clampZ();
    LAYER.style.transition = anim ? 'transform .22s ease-out' : 'none';
    LAYER.style.transform = z.s === 1 ? '' : `translate(${z.x}px,${z.y}px) scale(${z.s})`;
    R.classList.toggle('zoomed', z.s > 1);
    // a frame (YouTube, another site's player) takes the gestures only while zoomed in
    if (mode === 'embed') SHIELD.classList.toggle('off', z.s === 1);
    paintButtons();
  }
  function zoomAt(s, px, py, anim){
    const r = ST.getBoundingClientRect();
    if (px == null) { px = r.width / 2; py = r.height / 2; } else { px -= r.left; py -= r.top; }
    s = clamp(s, 1, ZMAX);
    const k = s / z.s;
    z.x = px - (px - z.x) * k; z.y = py - (py - z.y) * k; z.s = s;
    applyZ(anim);
  }
  function resetZoom(now){ z = { s: 1, x: 0, y: 0 }; if (LAYER) applyZ(!now); }

  // in full screen the details slide away to the right under a finger (or a mouse dragging them); the list still scrolls
  function bindSideSwipe(){
    let d = null;
    SIDE.addEventListener('pointerdown', e => {
      if (!R.classList.contains('full') || !sideOpen || e.button > 0) return;
      if (e.target.closest && e.target.closest('input,select,textarea,[contenteditable]')) return;
      d = { id: e.pointerId, x: e.clientX, y: e.clientY, t: performance.now(), on: false };
    });
    SIDE.addEventListener('pointermove', e => {
      if (!d || e.pointerId !== d.id) return;
      const dx = e.clientX - d.x, dy = e.clientY - d.y;
      if (!d.on) {
        if (Math.abs(dy) > 12 && Math.abs(dy) > Math.abs(dx)) { d = null; return; }   // (scrolling the list)
        if (!(dx > 12 && dx > Math.abs(dy) * 1.2)) return;
        d.on = true; SIDE.classList.add('drag');
        try { SIDE.setPointerCapture(e.pointerId); } catch (er) {}
      }
      SIDE.style.transform = `translateX(${Math.max(0, dx)}px)`;
      e.preventDefault();
    });
    const end = e => {
      if (!d || e.pointerId !== d.id) return;
      const was = d; d = null;
      if (!was.on) return;
      SIDE.classList.remove('drag');
      const dx = e.clientX - was.x, v = dx / Math.max(1, performance.now() - was.t);
      SIDE.style.transform = '';
      if (dx > SIDE.offsetWidth * 0.3 || v > 0.5) { closeSide(); paintButtons(); ST.focus({ preventScroll: true }); }
      // (the click a drag ends with does nothing)
      const stop = ev => { ev.stopPropagation(); ev.preventDefault(); };
      SIDE.addEventListener('click', stop, { capture: true, once: true });
      setTimeout(() => SIDE.removeEventListener('click', stop, { capture: true }), 400);
    };
    SIDE.addEventListener('pointerup', end);
    SIDE.addEventListener('pointercancel', e => { if (d && d.on) { SIDE.classList.remove('drag'); SIDE.style.transform = ''; } d = null; });
  }
  function bindGestures(){
    const P = new Map();
    let pinch = null, pan = null, tap = null, lastTap = null, swipe = null, touchHold = 0, touchFast = false;
    const onStage = e => e.target === SHIELD || e.target === ST || e.target === LAYER || (e.target.closest && e.target.closest('.vp-layer'));
    ST.addEventListener('pointerdown', e => {
      if (!onStage(e)) return;
      try { ST.setPointerCapture(e.pointerId); } catch (er) {}
      P.set(e.pointerId, { x: e.clientX, y: e.clientY });
      hideMenu();
      if (P.size === 2) {
        const [a, b] = [...P.values()];
        pinch = { d: Math.hypot(a.x - b.x, a.y - b.y) || 1, s: z.s, x: z.x, y: z.y, mx: (a.x + b.x) / 2, my: (a.y + b.y) / 2 };
        pan = null; tap = null; swipe = null;
      } else if (P.size === 1) {
        pan = { x: e.clientX, y: e.clientY, zx: z.x, zy: z.y, moved: false };
        tap = { x: e.clientX, y: e.clientY, t: performance.now(), type: e.pointerType };
        swipe = z.s === 1 && e.pointerType === 'touch' ? { x: e.clientX, y: e.clientY, t: performance.now() } : null;
        // a finger held still on the picture: 2× while it is held (as Space on a keyboard)
        clearTimeout(touchHold);
        if (e.pointerType !== 'mouse') touchHold = setTimeout(() => { if (P.size === 1 && pan && !pan.moved && z.s === 1) { tap = null; swipe = null; touchFast = true; startFast(); } }, 400);
      }
    });
    ST.addEventListener('pointermove', e => {
      if (!P.has(e.pointerId)) return;
      if (pan && Math.abs(e.clientX - pan.x) + Math.abs(e.clientY - pan.y) > 14) clearTimeout(touchHold);
      P.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (pinch && P.size >= 2) {
        const [a, b] = [...P.values()];
        const d = Math.hypot(a.x - b.x, a.y - b.y), mx = (a.x + b.x) / 2, my = (a.y + b.y) / 2;
        const r = ST.getBoundingClientRect();
        const s = clamp(pinch.s * d / pinch.d, 1, ZMAX);
        // the point under the fingers stays under them
        const lx = (pinch.mx - r.left - pinch.x) / pinch.s, ly = (pinch.my - r.top - pinch.y) / pinch.s;
        z.s = s; z.x = mx - r.left - lx * s; z.y = my - r.top - ly * s;
        applyZ(false);
        return;
      }
      if (pan) {
        const dx = e.clientX - pan.x, dy = e.clientY - pan.y;
        if (Math.abs(dx) + Math.abs(dy) > (tap && tap.type !== 'mouse' ? 14 : 6)) { pan.moved = true; tap = null; }   // (a finger wobbles a little while tapping)
        if (z.s > 1 && pan.moved) { z.x = pan.zx + dx; z.y = pan.zy + dy; applyZ(false); }
      }
    });
    // a finger (on a phone or a tablet): one tap shows or hides the controls; two quick taps on the left or the right of the
    // picture go back or forward 10 seconds, and each further quick tap on that side 10 more (as on YouTube); two taps
    // in the middle zoom back out. Zooming in is two fingers (pinch).
    let burst = null;   // a run of taps on one side: { dir, n, at, timer }
    const sideOf = x => { const r = ST.getBoundingClientRect(), f = (x - r.left) / (r.width || 1); return f < 0.35 ? -1 : f > 0.65 ? 1 : 0; };
    const canSkip = () => (mode === 'file' || mode === 'yt') && mDur() > 0;
    function skipTap(dir, now){
      if (!burst || burst.dir !== dir) { clearTimeout(burst && burst.timer); burst = { dir, n: 0 }; }
      burst.n++; burst.at = now;
      seekIn(mTime() + dir * SKIP);
      SKIPEL.className = 'vp-skip on ' + (dir < 0 ? 'l' : 'r');
      SKIPEL.querySelector('b').textContent = burst.n * SKIP + ' секунди';
      clearTimeout(burst.timer);
      burst.timer = setTimeout(() => { burst = null; SKIPEL.classList.remove('on'); }, SKIP_RUN);
      if (!R.classList.contains('idle')) poke();
    }
    function touchTap(x, y, now){
      const dir = sideOf(x);
      if (burst && dir === burst.dir && now - burst.at < SKIP_RUN) { skipTap(dir, now); return; }    // the run goes on
      if (lastTap && now - lastTap.t < 360 && (dir ? sideOf(lastTap.x) === dir : Math.hypot(x - lastTap.x, y - lastTap.y) < 60)) {
        clearTimeout(lastTap.timer); lastTap = null;
        if (dir && canSkip()) skipTap(dir, now);
        else if (z.s > 1) resetZoom();
        return;
      }
      const t0 = { x, y, t: now };
      t0.timer = setTimeout(() => { lastTap = null; if (R.classList.contains('idle')) poke(); else if (!mPaused()) { clearTimeout(idleT); R.classList.add('idle'); } else poke(); }, 340);
      lastTap = t0;
    }
    const up = e => {
      if (!P.has(e.pointerId)) return;
      clearTimeout(touchHold);
      if (touchFast) { touchFast = false; endFast(); P.delete(e.pointerId); tap = null; swipe = null; pan = null; return; }
      P.delete(e.pointerId);
      if (P.size < 2) pinch = null;
      if (P.size) return;
      const now = performance.now();
      if (swipe && pan && pan.moved) {
        const dx = e.clientX - swipe.x, dy = e.clientY - swipe.y;
        if (Math.abs(dx) > 70 && Math.abs(dy) < 50 && now - swipe.t < 600) go(dx < 0 ? 1 : -1);
        // (Кадри: a swipe up or down too, as in their list — on its side in full screen as well)
        else if (opt.vswipe && Math.abs(dy) > 70 && Math.abs(dx) < 60 && now - swipe.t < 600) { tap = null; go(dy < 0 ? 1 : -1); }
      }
      if (tap && now - tap.t < 300) {
        if (tap.type !== 'mouse') touchTap(e.clientX, e.clientY, now);
        // a mouse: one click plays / pauses, two zoom in on that point (or back out)
        else if (lastTap && now - lastTap.t < 320 && Math.hypot(e.clientX - lastTap.x, e.clientY - lastTap.y) < 40) {
          lastTap = null;
          if (mode !== 'embed') togglePlay();      // the first click had toggled it
          if (z.s > 1) resetZoom(); else zoomAt(2.5, e.clientX, e.clientY, true);
        } else {
          if (mode !== 'embed' || z.s > 1) { if (mode !== 'embed') togglePlay(); }
          lastTap = { x: e.clientX, y: e.clientY, t: now };
        }
      }
      pan = null; tap = null; swipe = null;
    };
    ST.addEventListener('pointerup', up);
    ST.addEventListener('pointercancel', up);
    ST.addEventListener('wheel', e => {
      if (!onStage(e)) return;
      e.preventDefault();
      zoomAt(z.s * Math.exp(-e.deltaY * (e.ctrlKey ? 0.01 : 0.0022)), e.clientX, e.clientY, false);
      poke();
    }, { passive: false });
    // Safari's own pinch on a trackpad
    ST.addEventListener('gesturestart', e => e.preventDefault());
  }

  function bindSeek(){
    let wasP = true;
    const at = e => { const r = SEEK.getBoundingClientRect(); return clamp((e.clientX - r.left) / r.width, 0, 1); };
    // (a whole match's recording also says the minute of the match there: item.matchMinute(seconds) → '67′', 'Почивка'…)
    const showTip = p => { const x = it(), mm = x && typeof x.matchMinute === 'function' ? x.matchMinute(lo() + p * span()) : '';
      const evs = eventsNear(p);
      // (on an event: only what it is — its minute, its player and number; elsewhere: the match's minute and the time)
      TIP.textContent = evs.length ? evs.slice(0, 3).join(' · ') : mm ? `${mm} · ${fmt(p * span())}` : fmt(p * span());
      // (kept inside the bar at its ends: a long tip with events would go off the screen)
      const W = SEEK.clientWidth, w = TIP.offsetWidth || 0;
      TIP.style.left = (W && w ? clamp(p * W, w / 2, Math.max(w / 2, W - w / 2)) + 'px' : (p * 100) + '%'); };
    SEEK.addEventListener('pointerleave', () => R.querySelectorAll('.vp-ev.near').forEach(el => el.classList.remove('near')));
    SEEK.addEventListener('pointermove', e => { if (!SEEK.classList.contains('drag')) showTip(at(e)); });
    SEEK.addEventListener('pointerdown', e => {
      if (!canRate() || !mDur()) return;
      e.stopPropagation();
      try { SEEK.setPointerCapture(e.pointerId); } catch (er) {}
      SEEK.classList.add('drag');
      wasP = mPaused(); if (!wasP) mPause();
      // on an event (its icon, or the bar within 12 px of it): exactly its second, not the place the pixel stands for
      const W = SEEK.clientWidth || 1, x = at(e) * W, hit = evList.map(ev => ({ ev, d: Math.abs(ev.p * W - x) })).filter(z => z.d <= 12).sort((a, b) => a.d - b.d)[0];
      if (hit) { snap = { x: e.clientX }; mSeek(hit.ev.t); showTip(hit.ev.p); PLAYED.style.width = KNOB.style.left = (hit.ev.p * 100) + '%'; return; }
      snap = null;
      const p = at(e); mSeek(lo() + p * span()); showTip(p); PLAYED.style.width = KNOB.style.left = (p * 100) + '%';
    });
    SEEK.addEventListener('pointermove', e => {
      if (!SEEK.classList.contains('drag')) return;
      if (snap) { if (Math.abs(e.clientX - snap.x) < 6) return; snap = null; }   // (a little wobble keeps the event's second; a real drag scrubs)
      const p = at(e); mSeek(lo() + p * span()); showTip(p); PLAYED.style.width = KNOB.style.left = (p * 100) + '%';
    });
    const end = () => { if (!SEEK.classList.contains('drag')) return; SEEK.classList.remove('drag'); if (!wasP) mPlay(); idle(); };
    SEEK.addEventListener('pointerup', end); SEEK.addEventListener('pointercancel', end);
    SEEK.addEventListener('keydown', e => {
      if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') { e.preventDefault(); e.stopPropagation(); seekIn(mTime() + (e.key === 'ArrowLeft' ? -5 : 5)); }
    });
  }

  function togglePlay(){
    if (mode === 'none' || mode === 'embed') return;
    if (mPaused()) { if (atEnd()) mSeek(rng.start); else if (mode === 'file' && vid().ended) mSeek(0); mPlay(); } else mPause();
    paint(); poke();
  }
  function closeSide(){ sideOpen = false; if (R) { R.classList.remove('sideon'); SIDE.style.transform = ''; SIDE.style.transition = ''; } }
  function toggleSide(){
    if (R.classList.contains('full')) { sideOpen = !sideOpen; R.classList.toggle('sideon', sideOpen); }
    else { sideWanted = R.classList.contains('noside'); save(K.side, sideWanted); layout(); }
    paintButtons();
  }

  function onClick(e){
    const r = e.target.closest('[data-rate]');
    if (r) { setRate(Number(r.dataset.rate)); hideMenu(); return; }
    // the tab buttons only (the list under them is not a tab: a clip in it opens the clip)
    const t = e.target.closest('.vp-tabs [data-tab]');
    if (t && SIDE.contains(t)) { tab = t.dataset.tab; drawSide(); return; }
    const q = e.target.closest('[data-qi]');
    if (q) { show(Number(q.dataset.qi)); if (R.classList.contains('full')) { sideOpen = false; R.classList.remove('sideon'); } return; }
    if (e.target.closest('.vp-auto')) { setAuto(!auto); return; }
    const b = e.target.closest('[data-a]');
    if (!b || b.disabled) { if (!e.target.closest('.vp-menu') && !e.target.closest('[data-a="rate"]')) hideMenu(); return; }
    const a = b.dataset.a;
    if (a !== 'rate') hideMenu();
    if (a === 'toggle') togglePlay();
    else if (a === 'prev') go(-1);
    else if (a === 'next') go(1);
    else if (a === 'fback') frame(-1);
    else if (a === 'ffwd') frame(1);
    else if (a === 'rate') toggleMenu();
    else if (a === 'zin') zoomAt(z.s * 1.5, null, null, true);
    else if (a === 'zout') zoomAt(z.s / 1.5, null, null, true);
    else if (a === 'zreset') resetZoom();
    else if (a === 'rangex') { setRange(null); if (opt.onRange) try { opt.onRange(null); } catch (er) {} }
    else if (a === 'loop') { loop = !loop; flash(loop ? 'Повтаря клипа' : 'Без повторение'); paintButtons(); }
    else if (a === 'auto') setAuto(!auto);
    else if (a === 'mute') { vol.m = !vol.m; save(K.vol, vol); applyVol(); paintButtons(); }
    else if (a === 'unmute') { vol.m = false; save(K.vol, vol); applyVol(); paintButtons(); flash('Звук'); }
    else if (a === 'fs') toggleFs();
    else if (a === 'close') close();
    else if (a === 'side') toggleSide();
    else if (a === 'sidex') { closeSide(); paintButtons(); ST.focus({ preventScroll: true }); }
    else if (a === 'info') {
      tab = 'info'; drawSide();
      if (R.classList.contains('full')) { sideOpen = true; R.classList.add('sideon'); }
      else if (R.classList.contains('noside')) { sideWanted = true; save(K.side, true); layout(); }
      paintButtons();
    }
    poke();
  }
  // holding Space: 2× while it is held (the speed chosen before comes back when it is let go)
  let spaceAt = 0, holdT = 0, fastOn = false, fastFrom = 1;
  function startFast(){
    if (fastOn || (mode !== 'file' && mode !== 'yt')) return;
    fastOn = true; fastFrom = rate; rate = 2; applyRate();
    if (mPaused()) mPlay();
    clearTimeout(flashT); FLASH.textContent = '2× ▸▸'; FLASH.classList.add('on', 'hold');
    R.classList.add('fasting');   // (no play / pause bubble in the middle while it runs at 2×)
  }
  function endFast(){
    if (!fastOn) return;
    fastOn = false; rate = fastFrom; applyRate(); paintButtons();
    FLASH.classList.remove('hold'); flash(rateLabel(rate));
    R.classList.remove('fasting');
  }
  function spaceUp(e){
    const btn = e.target.closest && e.target.closest('button');
    if ((e.target.closest && e.target.closest('input,textarea,select,[contenteditable]')) || (btn && !PANE.contains(btn))) { spaceAt = 0; return; }
    e.preventDefault(); clearTimeout(holdT);
    const was = spaceAt; spaceAt = 0;
    if (fastOn) endFast();
    else if (was) togglePlay();
    poke();
  }
  function setAuto(on){ auto = on; save(K.auto, auto); flash(auto ? 'Следващото се пуска само' : 'Спира след клипа'); paintButtons(); drawSide(); }

  function onKey(e){
    if (e.target.closest && e.target.closest('input,textarea,select,[contenteditable]')) { if (e.key === 'Escape') e.target.blur(); return; }
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    const k = e.key;
    const done = () => { e.preventDefault(); poke(); };
    if (k === ' ') {   // a tap plays or pauses (on letting go); held, the video runs at 2× until it is let go
      // (Space on one of the player's own buttons presses it; on a button in the list or the details, it is the video's)
      const btn = e.target.closest && e.target.closest('button');
      if (btn && !PANE.contains(btn)) return;
      if (btn) btn.blur();
      done();
      if (e.repeat || spaceAt) return;
      spaceAt = Date.now(); clearTimeout(holdT);
      holdT = setTimeout(() => { if (spaceAt) startFast(); }, 280);
    }
    else if (k === 'k' || k === 'K') { togglePlay(); done(); }
    else if (k === 'Escape') { if (!MENU.hidden) hideMenu(); else if (document.fullscreenElement || document.webkitFullscreenElement) return; else if (sideOpen) toggleSide(); else if (pfs) setPfs(false); else close(); done(); }
    else if (k === 'ArrowLeft' && e.target !== SEEK) { seekIn(mTime() - (e.shiftKey ? 1 : 5)); flash('− ' + (e.shiftKey ? 1 : 5) + ' с'); done(); }
    else if (k === 'ArrowRight' && e.target !== SEEK) { seekIn(mTime() + (e.shiftKey ? 1 : 5)); flash('+ ' + (e.shiftKey ? 1 : 5) + ' с'); done(); }
    else if (k === ',') { frame(-1); done(); }
    else if (k === '.') { frame(1); done(); }
    else if (k === '[' || k === '<') { stepRate(-1); done(); }
    else if (k === ']' || k === '>') { stepRate(1); done(); }
    else if (k === 's' || k === 'S') { setRate(rate < 1 ? 1 : 0.25); done(); }
    else if (k === '+' || k === '=') { zoomAt(z.s * 1.5, null, null, true); done(); }
    else if (k === '-' || k === '_') { zoomAt(z.s / 1.5, null, null, true); done(); }
    else if (k === '0') { resetZoom(); done(); }
    else if (k === 'n' || k === 'N' || k === 'PageDown') { go(1); done(); }
    else if (k === 'p' || k === 'P' || k === 'PageUp') { go(-1); done(); }
    else if (k === 'f' || k === 'F') { if (fsAble()) toggleFs(); done(); }
    else if (k === 'm' || k === 'M') { vol.m = !vol.m; save(K.vol, vol); applyVol(); paintButtons(); flash(vol.m ? 'Без звук' : 'Звук'); done(); }
    else if (k === 'l' || k === 'L') { loop = !loop; flash(loop ? 'Повтаря клипа' : 'Без повторение'); paintButtons(); done(); }
    else if (k === 'a' || k === 'A') { setAuto(!auto); done(); }
    else if (k === 'i' || k === 'I') { R.querySelector('[data-a="info"]').click(); done(); }
    else if (k === 'Home') { mSeek(lo()); done(); }
    else if (k === 'End') { mSeek(hi() - 0.1); done(); }
    else if (/^[1-9]$/.test(k) && span()) { mSeek(lo() + span() * Number(k) / 10); done(); }
  }

  /* ───────────── the list and the details ───────────── */
  function drawSide(){
    if (!R) return;
    SIDE.querySelectorAll('[data-tab]').forEach(b => { b.classList.toggle('on', b.dataset.tab === tab); b.setAttribute('aria-selected', b.dataset.tab === tab); });
    if (tab === 'queue') {
      const keep = PANE.querySelector('.vp-q') && PANE.dataset.view === 'queue' ? PANE.scrollTop : null;
      PANE.dataset.view = 'queue';
      PANE.innerHTML = `<div class="vp-auto${auto ? ' on' : ''}" role="switch" aria-checked="${auto}" tabindex="0"><span>Пускай следващото автоматично</span><span class="vp-sw"></span></div>
        <ul class="vp-q">${items.map((x, i) => { const d = x.range ? x.range.end - x.range.start : DUR[x.id];   // (a moment: its stretch's length, not the recording's)
          return `<li><button class="vp-qi${i === idx ? ' on' : ''}${playable(x) ? '' : ' skip'}" data-qi="${i}">
            <span class="n">${i === idx ? '▶' : i + 1}</span>
            <span class="th" data-th="${i}">${d ? `<i>${fmt(d)}</i>` : ''}${playable(x) ? '' : '<i>↗</i>'}</span>
            <span class="tt">${esc(x.title)}</span></button></li>`; }).join('')}</ul>
        <div class="vp-kbd"><kbd>Интервал</kbd> пусни/спри, задръжте за 2× · <kbd>,</kbd> <kbd>.</kbd> кадър · <kbd>[</kbd> <kbd>]</kbd> скорост · <kbd>S</kbd> забавено ·
          <kbd>+</kbd> <kbd>−</kbd> <kbd>0</kbd> увеличение · <kbd>←</kbd> <kbd>→</kbd> 5 с · <kbd>N</kbd> <kbd>P</kbd> следващо/предишно · <kbd>L</kbd> повтаряй · <kbd>F</kbd> цял екран</div>
        <div class="vp-touch">Докоснете два пъти вляво или вдясно: 10 секунди назад или напред, всяко следващо докосване още 10. Увеличение: с два пръста.</div>`;
      PANE.querySelectorAll('[data-th]').forEach(el => {
        const x = items[Number(el.dataset.th)];
        thumb(x).then(u => { if (u) el.style.backgroundImage = 'url("' + u.replace(/["\\\n]/g, encodeURIComponent) + '")'; });
      });
      const on = PANE.querySelector('.vp-qi.on');
      if (keep != null) PANE.scrollTop = keep;
      if (on) { const r = on.getBoundingClientRect(), pr = PANE.getBoundingClientRect(); if (r.top < pr.top || r.bottom > pr.bottom) PANE.scrollTop += r.top - pr.top - 8; }
    } else {
      if (PANE.dataset.view !== 'info' || PANE.dataset.id !== String(it() && it().id)) PANE.innerHTML = '<div class="vp-info"></div>';
      PANE.dataset.view = 'info'; PANE.dataset.id = String(it() && it().id);
      if (opt.details && it()) try { opt.details(it(), PANE.querySelector('.vp-info')); } catch (e) { PANE.querySelector('.vp-info').textContent = String(e); }
    }
  }

  /* ───────────── cuts: a stretch of the video, and the marks of a new one ───────────── */
  function setRange(r){
    if (!R) return;
    const ok = r && isFinite(r.start) && isFinite(r.end) && r.end > r.start && canRate();
    rng = ok ? { start: Math.max(0, +r.start), end: +r.end, label: r.label || '', wait: !mDur() } : null;
    if (rng && !rng.wait) mSeek(rng.start);
    if (rng) { R.classList.remove('stepping'); mPlay(); }
    drawMarks(); paint(); poke();
  }
  // the events of a match's recording on the bar (redrawn when the item, its length or its events change)
  let evKey = '', evList = [], evAt = 0, snap = null;   // snap: the bar pressed on an event (its exact second kept)
  function drawEvents(force){
    if (!R) return;
    if (!force && Date.now() - evAt < 1000) return;   // (at most once a second while it plays)
    evAt = Date.now();
    const box = R.querySelector('.vp-evs'), x = it(), d = span();
    const list = d && x && typeof x.events === 'function' ? (x.events() || []).filter(e => e && isFinite(e.t)) : [];
    const key = (x && x.id) + '|' + Math.round(d) + '|' + lo() + '|' + list.map(e => e.k + Math.round(e.t)).join(',');
    if (!force && key === evKey) return;
    evKey = key; evList = list.map(e => ({ ...e, p: (e.t - lo()) / d })).filter(e => e.p >= 0 && e.p <= 1);
    SEEK.classList.toggle('has-ev', evList.length > 0);
    box.innerHTML = evList.map((e, i) => `<span class="vp-ev ${e.side === 'mid' ? 'mid' : e.side === 'a' ? 'dn' : 'up'}" data-i="${i}" style="left:${(e.p * 100).toFixed(3)}%"><i></i><svg viewBox="0 0 24 24" aria-hidden="true">${evIcon(e.k, i)}</svg></span>`).join('');
  }
  // the icons: a football (shaded), a yellow / red / second yellow card, a substitution (green in, red out), an offside
  // flag, a VAR screen, and a grey diamond for the rest
  const BALL = (() => {
    const P = (cx, cy, r, rot) => [0, 1, 2, 3, 4].map(i => [cx + r * Math.cos((rot + 72 * i) * Math.PI / 180), cy + r * Math.sin((rot + 72 * i) * Math.PI / 180)]);
    const pt = L => L.map(p => p[0].toFixed(2) + ',' + p[1].toFixed(2)).join(' ');
    const inner = P(12, 12, 3.8, -90), outer = [], seams = [];
    for (let i = 0; i < 5; i++) { const a = -90 + 72 * i, o = P(12 + 10 * Math.cos(a * Math.PI / 180), 12 + 10 * Math.sin(a * Math.PI / 180), 3.4, a + 180); outer.push(o); seams.push([inner[i], o[0]]); }
    for (let i = 0; i < 5; i++) { seams.push([outer[i][4], outer[(i + 1) % 5][1]]); for (const v of [outer[i][2], outer[i][3]]) { const dx = v[0] - 12, dy = v[1] - 12, k = 12.6 / Math.hypot(dx, dy); seams.push([v, [12 + dx * k, 12 + dy * k]]); } }
    const d = seams.map(([a, b]) => `M${a[0].toFixed(2)} ${a[1].toFixed(2)}L${b[0].toFixed(2)} ${b[1].toFixed(2)}`).join('');
    return id => `<defs><radialGradient id="vpg${id}" cx="38%" cy="32%" r="75%"><stop offset="0" stop-color="#fff"/><stop offset=".72" stop-color="#e6e9ec"/><stop offset="1" stop-color="#8f979f"/></radialGradient><clipPath id="vpc${id}"><circle cx="12" cy="12" r="10.6"/></clipPath></defs>`
      + `<circle cx="12" cy="12" r="10.6" fill="url(#vpg${id})"/><g clip-path="url(#vpc${id})"><path d="${d}" stroke="#111" stroke-width=".7" fill="none" stroke-linecap="round"/>${outer.map(o => `<polygon points="${pt(o)}" fill="#111"/>`).join('')}<polygon points="${pt(inner)}" fill="#111"/></g><circle cx="12" cy="12" r="10.6" fill="none" stroke="#111" stroke-width=".8"/>`;
  })();
  const EV_IC = {
    y: '<rect x="6" y="3" width="12" height="18" rx="2.2" fill="#ffd23f"/>',
    r: '<rect x="6" y="3" width="12" height="18" rx="2.2" fill="#ef3b36"/>',
    yr: '<rect x="4" y="2" width="11" height="16" rx="2" fill="#ffd23f"/><rect x="9" y="6" width="11" height="16" rx="2" fill="#ef3b36" stroke="#141414" stroke-width="1"/>',
    sub: '<rect x="1.5" y="1.5" width="21" height="21" rx="5" fill="#1b1d22"/><path d="M5.5 8.5h12M14.5 5.3l3.2 3.2-3.2 3.2" stroke="#22c55e" stroke-width="2.3" fill="none" stroke-linecap="round" stroke-linejoin="round"/><path d="M18.5 15.5h-12M9.5 12.3l-3.2 3.2 3.2 3.2" stroke="#ef4444" stroke-width="2.3" fill="none" stroke-linecap="round" stroke-linejoin="round"/>',
    off: '<path d="M6 2.5v19.5" stroke="#e8e8e8" stroke-width="2" stroke-linecap="round"/><rect x="7" y="3" width="14" height="10" fill="#ffd23f"/><rect x="7" y="3" width="7" height="5" fill="#ef3b36"/><rect x="14" y="8" width="7" height="5" fill="#ef3b36"/>',
    var: '<rect x="1.5" y="3.5" width="21" height="14" rx="2.5" fill="#7c6cf6"/><path d="M9 21.5h6M12 17.5v4" stroke="#7c6cf6" stroke-width="2" stroke-linecap="round"/><text x="12" y="13.4" text-anchor="middle" font-family="Arial, sans-serif" font-weight="900" font-size="7.4" fill="#fff">VAR</text>',
    half: '<circle cx="9.5" cy="14" r="6.5" fill="#f2f4f3"/><path d="M12.5 8.2H22v4.6h-7.4" fill="#f2f4f3"/><circle cx="9.5" cy="14" r="2.2" fill="#2b2f33"/>',
    o: '<rect x="5" y="5" width="14" height="14" rx="2.5" fill="#6b7380" transform="rotate(45 12 12)"/><circle cx="8.6" cy="12" r="1.3" fill="#fff"/><circle cx="12" cy="12" r="1.3" fill="#fff"/><circle cx="15.4" cy="12" r="1.3" fill="#fff"/>'
  };
  const evIcon = (k, i) => ['goal', 'pen', 'og'].includes(k) ? BALL(i) : EV_IC[k === 'void' ? 'var' : k] || EV_IC.o;
  // the events near a place on the bar (within 1.2% of it, the nearest first) — for the tip
  function eventsNear(p){
    const near = evList.map((e, i) => ({ e, i, d: Math.abs(e.p - p) })).filter(z => z.d <= 0.012).sort((a, b) => a.d - b.d);
    R.querySelectorAll('.vp-ev.near').forEach(el => el.classList.remove('near'));
    near.forEach(z => { const el = R.querySelector(`.vp-ev[data-i="${z.i}"]`); if (el) el.classList.add('near'); });
    return near.map(z => z.e.label).filter(Boolean);
  }
  function drawMarks(){
    if (!R) return;
    const el = R.querySelector('.vp-mk');
    const d = span(), ok = mk && d && (isFinite(mk.a) || isFinite(mk.b));
    el.hidden = !ok;
    if (!ok) return;
    const pos = t => clamp((t - lo()) / d, 0, 1) * 100;
    const a = isFinite(mk.a) ? pos(mk.a) : null, b = isFinite(mk.b) ? pos(mk.b) : null;
    el.style.left = (a ?? b) + '%';
    el.style.width = a != null && b != null ? Math.max(0, b - a) + '%' : '0';
    el.classList.toggle('one', a == null || b == null);
  }
  function layout(){
    if (!R || R.hidden) return;
    const W = innerWidth, H = innerHeight, fs = !!(document.fullscreenElement || document.webkitFullscreenElement) || pfs;
    const full = fs || (W < 900 && W > H * 1.15);
    const col = !full && W < 900;
    R.classList.toggle('full', full); R.classList.toggle('col', col);
    R.classList.toggle('noside', !full && !col && !sideWanted);
    if (!full) { sideOpen = false; R.classList.remove('sideon'); }
    if (col) R.style.setProperty('--sh', Math.round(clamp(W / ar, Math.min(220, H * 0.4), H * 0.66)) + 'px');
    applyZ(false);
  }

  function media(x){
    if (!('mediaSession' in navigator)) return;
    try {
      navigator.mediaSession.metadata = new window.MediaMetadata({ title: x.title || '', artist: 'eRefBG', artwork: x.poster ? [{ src: x.poster }] : [] });
      const h = { play: () => mPlay(), pause: () => mPause(), previoustrack: () => go(-1), nexttrack: () => go(1),
        seekbackward: () => mSeek(mTime() - 5), seekforward: () => mSeek(mTime() + 5) };
      Object.entries(h).forEach(([k, f]) => { try { navigator.mediaSession.setActionHandler(k, f); } catch (e) {} });
    } catch (e) {}
  }

  /* ───────────── open / close ───────────── */
  function open(o){
    build();
    opt = o || {};
    items = (opt.items || []).slice();
    if (!items.length) return;
    opener = document.activeElement;
    stopPreview();
    rng = null; mk = null;
    R.hidden = false;
    document.documentElement.style.overflow = 'hidden';
    tab = opt.tab === 'info' ? 'info' : 'queue';
    R.classList.toggle('vswipe', !!opt.vswipe);
    layout();
    if (!raf) raf = requestAnimationFrame(tick);
    show(clamp(opt.index || 0, 0, items.length - 1));
    ST.focus({ preventScroll: true });
    if (opt.at > 0) startAt(opt.at, it());
  }
  // a moment to start from (opt.at, VPlayer.jump): as soon as the video knows its length, and playing
  function startAt(t, x, tries = 0){
    if (!R || R.hidden || it() !== x) return;
    if (!canRate() || !mDur()) { if (tries < 200) setTimeout(() => startAt(t, x, tries + 1), 150); return; }
    seekIn(Math.min(t, mDur() - 1)); mPlay(); paint();
  }
  function close(silent){
    if (!R || R.hidden) return;
    V.forEach(v => { v.pause(); v.removeAttribute('src'); delete v.dataset.src; v.load(); });
    if (yt) { try { yt.destroy(); } catch (e) {} yt = null; }
    FRAME.innerHTML = '';
    if (document.fullscreenElement || document.webkitFullscreenElement) try { (document.exitFullscreen || document.webkitExitFullscreen).call(document); } catch (e) {}
    if (pfs) { pfs = false; R.classList.remove('pfs'); }
    closeSide();
    R.hidden = true;
    NEXTC.classList.remove('on'); clearMsg();
    document.documentElement.style.overflow = '';
    cancelAnimationFrame(raf); raf = 0;
    clearTimeout(loadT); clearTimeout(idleT);
    mode = '';
    if (opener && opener.focus) try { opener.focus({ preventScroll: true }); } catch (e) {}
    const cb = opt.onClose, at = idx; opt = {}; R.classList.remove('vswipe');
    if (cb) try { cb(!!silent, at); } catch (e) {}
  }
  // fresh data for the same queue: the clip playing keeps playing
  function update(list){
    if (!R || R.hidden) return;
    const id = it() && it().id;
    const fresh = (list || []).slice();
    const j = fresh.findIndex(x => x.id === id);
    if (j < 0) { items = fresh; if (!items.length) return close(); show(clamp(idx, 0, items.length - 1)); return; }
    const was = it();
    items = fresh; idx = j;
    // another file for the same video (a cut made into the video itself), or the file of one that was waiting for it (a
    // match's recording found): play it
    if (was && ((was.thumbKey && fresh[j].thumbKey && was.thumbKey !== fresh[j].thumbKey) || was.kind !== fresh[j].kind)) { show(j); return; }
    // a moment's stretch changed (its start and end moved): the new one
    const r0 = was && was.range, r1 = fresh[j].range;
    if (r1 && (!r0 || r0.start !== r1.start || r0.end !== r1.end) && rng) setRange(r1);
    // a new signed link for the same file: the <video> keeps the one it has
    if (was && was.kind === 'file' && items[j].kind === 'file' && was.src !== items[j].src) {
      V.forEach(v => { if (v.dataset.src === was.src) v.dataset.src = items[j].src; });
    }
    TITLE.textContent = it().title || '';
    R.querySelector('.vp-head h2').textContent = it().title || '';
    POS.textContent = items.length > 1 ? `${idx + 1} / ${items.length}` : '';
    drawSide(); paintButtons();
  }

  /* ───────────── thumbnails and previews for the gallery ───────────── */
  const THC = load(K.thumbs) || {};
  const tq = []; let tBusy = 0;
  function thumb(x){
    if (!x) return Promise.resolve('');
    if (x.poster) return Promise.resolve(x.poster);
    if (x.kind !== 'file' || !x.src) return Promise.resolve('');
    // another site's video without CORS can't be drawn into a picture (and a site that takes few connections isn't asked)
    if (x.retry || (!x.cors && !sameSite(x.src))) return Promise.resolve('');
    const key = x.thumbKey || x.src;
    if (THC[key]) return Promise.resolve(THC[key].u);
    return new Promise(res => { tq.push({ x, key, res }); pump(); });
  }
  function pump(){
    while (tBusy < 2 && tq.length) {
      const job = tq.shift();
      if (THC[job.key]) { job.res(THC[job.key].u); continue; }
      tBusy++;
      grab(job.x).then(u => {
        if (u) { THC[job.key] = { u, t: Date.now() }; keepThumbs(); }
        job.res(u || '');
      }).finally(() => { tBusy--; pump(); });
    }
  }
  function keepThumbs(){
    const keys = Object.keys(THC);
    if (keys.length > 80) keys.sort((a, b) => THC[a].t - THC[b].t).slice(0, keys.length - 70).forEach(k => delete THC[k]);
    while (!save(K.thumbs, THC)) { const ks = Object.keys(THC); if (!ks.length) break; ks.sort((a, b) => THC[a].t - THC[b].t); delete THC[ks[0]]; }
  }
  // a frame from a tenth of the way in (the first frame is often black), as a small JPEG
  function grab(x){
    return new Promise(res => {
      const v = document.createElement('video');
      let done = false;
      const fin = u => { if (done) return; done = true; clearTimeout(to); v.removeAttribute('src'); try { v.load(); } catch (e) {} res(u); };
      const to = setTimeout(() => fin(''), 20000);
      v.muted = true; v.playsInline = true; v.preload = 'auto';
      if (x.cors) v.crossOrigin = 'anonymous';
      v.addEventListener('loadedmetadata', () => {
        const d = v.duration;
        if (isFinite(d) && d > 0) { DUR[x.id] = Math.round(d); save(K.dur, DUR); }
        v.currentTime = isFinite(d) && d > 0 ? Math.min(3, d * 0.12) : 0.5;
      });
      v.addEventListener('seeked', () => {
        try {
          const w = 480, h = Math.round(w * (v.videoHeight || 270) / (v.videoWidth || 480));
          const c = document.createElement('canvas'); c.width = w; c.height = h;
          c.getContext('2d').drawImage(v, 0, 0, w, h);
          fin(c.toDataURL('image/jpeg', 0.7));
        } catch (e) { fin(''); }
      });
      v.addEventListener('error', () => fin(''));
      v.src = x.src;
    });
  }

  // previews: a muted clip in the tile under the mouse, or in the tile in the middle of a phone's screen
  let PREV = null, prevT = 0, io = null, watched = null, ioTimer = 0;
  const vis = new Map();
  function startPreview(tile, x){
    if (!x || x.kind !== 'file' || !x.src || x.stored || reduced()) return;   // (an uploaded clip is downloaded only when it's played)
    if (x.heavy && !hoverable() && !wifi()) return;
    if (PREV && PREV.tile === tile) return;
    stopPreview();
    const box = tile.querySelector('.vthumb') || tile;
    const v = document.createElement('video');
    v.className = 'vprev'; v.muted = true; v.playsInline = true; v.loop = true; v.preload = 'auto';
    v.setAttribute('aria-hidden', 'true');
    if (x.cors) v.crossOrigin = 'anonymous';
    v.addEventListener('playing', () => v.classList.add('on'));
    v.addEventListener('loadedmetadata', () => { const d = v.duration; if (isFinite(d) && d > 0) { DUR[x.id] = Math.round(d); save(K.dur, DUR); } if (isFinite(d) && d > 20) v.currentTime = d * 0.1; });
    v.addEventListener('error', () => stopPreview());
    v.src = x.src;
    box.insertBefore(v, box.querySelector('.vplay'));
    const p = v.play(); if (p && p.catch) p.catch(() => {});
    PREV = { tile, v, stop: setTimeout(stopPreview, hoverable() ? 30000 : 8000) };
  }
  function stopPreview(){
    if (!PREV) return;
    clearTimeout(PREV.stop);
    const v = PREV.v; PREV = null;
    v.classList.remove('on');
    setTimeout(() => { v.pause(); v.removeAttribute('src'); try { v.load(); } catch (e) {} v.remove(); }, 300);
  }
  function watch(container, getItem){
    if (!container) return;
    if (!container._vpw) {
      container._vpw = true;
      container.addEventListener('pointerover', e => {
        if (e.pointerType !== 'mouse') return;
        const t = e.target.closest('[data-vprev]'); if (!t || !container.contains(t)) return;
        clearTimeout(prevT);
        prevT = setTimeout(() => startPreview(t.closest('.vtile') || t, getItem(t.dataset.vprev)), 350);
      });
      container.addEventListener('pointerout', e => {
        if (e.pointerType !== 'mouse') return;
        const t = e.target.closest('[data-vprev]'); if (!t) return;
        if (e.relatedTarget && t.contains(e.relatedTarget)) return;
        clearTimeout(prevT);
        if (PREV && (PREV.tile === t || PREV.tile.contains(t))) stopPreview();
      });
    }
    if (hoverable() || !('IntersectionObserver' in window)) return;
    // a phone: the tile most in view, once the scrolling stops
    if (io && watched !== container) { io.disconnect(); vis.clear(); }
    watched = container;
    if (!io) io = new IntersectionObserver(es => {
      es.forEach(en => { if (en.isIntersecting && en.intersectionRatio >= 0.85) vis.set(en.target, en.intersectionRatio); else vis.delete(en.target); });
      clearTimeout(ioTimer);
      ioTimer = setTimeout(() => {
        if (lowData() || (R && !R.hidden)) { stopPreview(); return; }
        const mid = innerHeight / 2;
        let best = null, bd = 1e9;
        vis.forEach((r, el) => { if (!document.body.contains(el)) { vis.delete(el); return; } const b = el.getBoundingClientRect(); const d = Math.abs((b.top + b.bottom) / 2 - mid); if (d < bd) { bd = d; best = el; } });
        if (best) startPreview(best.closest('.vtile') || best, getItem(best.dataset.vprev)); else stopPreview();
      }, 450);
    }, { threshold: [0, 0.85, 1] });
    container.querySelectorAll('[data-vprev]').forEach(el => { if (el.dataset.vprev) io.observe(el); });
  }

  window.VPlayer = {
    open, close, update, thumb, watch, stopPreview,
    isOpen: () => !!(R && !R.hidden),
    current: () => (R && !R.hidden ? it() : null),
    refreshDetails: () => { if (R && !R.hidden && tab === 'info') drawSide(); },
    duration: id => DUR[id] || 0,
    range: r => setRange(r),
    // full screen at once (from a tap that opened the player: a phone turns the picture sideways for a wide clip)
    fullscreen: () => { if (R && !R.hidden && !(document.fullscreenElement || document.webkitFullscreenElement) && !pfs) toggleFs(); },
    getRange: () => (rng ? { start: rng.start, end: rng.end, label: rng.label } : null),
    marks: m => { mk = m && (isFinite(m.a) || isFinite(m.b)) ? { a: m.a, b: m.b } : null; drawMarks(); },
    refreshEvents: () => drawEvents(true),
    evIcon: (k, id) => evIcon(k, id),   // (a goal's or card's icon, for the round's line on Results)
    time: () => (R && !R.hidden && canRate() ? mTime() : null),
    seek: t => { if (R && !R.hidden && canRate()) { mPause(); seekIn(t); paint(); } },
    jump: t => { if (R && !R.hidden) startAt(Math.max(0, t), it()); },
    canCut: () => !!(R && !R.hidden && canRate()),
    get root(){ build(); return R; },
  };
})();
