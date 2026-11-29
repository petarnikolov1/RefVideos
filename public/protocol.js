// protocol.js — the match's events from its report (протокол), as ebfu.net shows and prints it: the cautions
// (1. Предупреждения), the sendings-off (2. Отстранени от игра), the goals (3. Отбелязани голове) and each team's
// substitutions (Смени, in the team's part: ОТБОР ДОМАКИН / ОТБОР ГОСТ), with the teams' squads to check names and numbers.
//
// The member gives photos or screenshots (several), a PDF or a Word file (.docx); everything is read on their device and
// nothing is uploaded. Photos are read with Tesseract (Bulgarian), PDFs with pdf.js (a scanned page is read as a picture),
// Word files by their own XML. The libraries come from jsdelivr the first time (window.PROTOCOL_LIBS can point elsewhere).
//
//   Protocol.read(files, onProgress)  → [[line, …], …]      the text of each file (or page), line by line
//   Protocol.parse(pages, sheet)      → { events, squads, clubs, unread, stop }
//       sheet: the match sheet's squads { h: [{ n, name }], a: [...] } (to tell the teams apart and fix misread numbers)
//       events: [{ k: 'y'|'yr'|'r'|'goal'|'pen'|'og'|'sub', min: '27', side: 'h'|'a'|'', n, p, p2, why, s }]
// Plain functions; parse() runs in Node too (tests/protocol.test.mjs).
(function (root) {
  'use strict';
  const CDN = 'https://cdn.jsdelivr.net/npm/';
  const LIBS = Object.assign({
    tesseract: CDN + 'tesseract.js@5.1.1/dist/tesseract.min.js',
    tessWorker: CDN + 'tesseract.js@5.1.1/dist/worker.min.js',
    tessCore: CDN + 'tesseract.js-core@5.1.1',
    tessLang: CDN + '@tesseract.js-data/bul/4.0.0_best_int',
    pdf: CDN + 'pdfjs-dist@4.10.38/build/pdf.min.mjs',
    pdfWorker: CDN + 'pdfjs-dist@4.10.38/build/pdf.worker.min.mjs',
    fflate: CDN + 'fflate@0.8.2/umd/index.js',
  }, (root && root.PROTOCOL_LIBS) || {});

  /* ───────────── reading the lines ───────────── */
  // OCR's usual slips: table rules read as | or !, a minute's ' as " or ’
  const clean = s => String(s || '').replace(/[|¦!]/g, ' ').replace(/[“”„"’`´′]/g, "'").replace(/\s+/g, ' ').trim();
  // a shirt number as OCR may read it: з1 → 31, О → 0, б → 6, l → 1
  const num = s => {
    const t = String(s || '').replace(/[зЗ]/g, '3').replace(/[оОoO]/g, '0').replace(/[бБ]/g, '6').replace(/[lIіІ]/g, '1').replace(/[.,]/g, '');
    return /^\d{1,2}$/.test(t) ? String(Number(t)) : null;
  };
  // "ПЕТЪР ИВАНОВ ПЕТРОВ" → "Петър Иванов Петров"; "(вратар)", "(капитан)" and stray dots go
  const nameCase = s => /[a-zа-я]/.test(s) ? s : s.toLowerCase().replace(/(^|[\s-])(\S)/g, (m, p, c) => p + c.toUpperCase());
  const fullName = s => nameCase(String(s || '').replace(/\((?:[^)]*)\)/g, ' ').replace(/[.,;:'*]+(?=\s|$)/g, '').replace(/^[-–—.,:;'*\s]+/, '').replace(/\s+/g, ' ').trim());   // ("- Мартин …": a stray dash before the name)
  const shortName = n => { const w = String(n || '').split(/\s+/).filter(Boolean); return w.length >= 3 ? `${w[0]} ${w[w.length - 1]}` : w.join(' '); };
  const words = s => String(s || '').toLowerCase().replace(/ё/g, 'е').split(/[^a-zа-яѝ]+/).filter(w => w.length >= 3);

  const SIDE = { домакин: 'h', гост: 'a' };
  const MIN = "(\\d{1,3})(?:\\s*\\+\\s*(\\d{1,2}))?'?";
  const CARD_RE = new RegExp(`^(\\S{1,3})\\s+(.+?)\\s+(домакин|гост)\\s+${MIN}\\s*(.*)$`, 'i');
  const GOAL_RE = new RegExp(`^(\\S{1,3})\\s+(.+?)\\s+(домакин|гост)\\s+(\\d{1,2})\\s*[-–—:]\\s*(\\d{1,2})\\s+${MIN}\\s*(.*)$`, 'i');
  // the score read as one number ("1-1" → "11"), before the minute
  const GOAL2_RE = new RegExp(`^(\\S{1,3})\\s+(.+?)\\s+(домакин|гост)\\s+(\\d)\\s?(\\d)\\s+${MIN}\\s*(.*)$`, 'i');
  const SUB_RE = new RegExp(`^(\\S{1,3})[.,]\\s*(.+?)\\s+(\\S{1,3})[.,]\\s*(.+?)\\s+${MIN}\\s*$`);
  const SQUAD_RE = /^(\S{1,3})\s+(.+?)\s+((?:19|20)\d{2})\s+(\d{1,2})\s*$/;
  const minute = (m, x) => x ? `${Number(m)}+${Number(x)}` : String(Number(m));
  // "а/ опасно атакуване в игрова обстановка" → "опасно атакуване в игрова обстановка"
  const reason = s => clean(s).replace(/^[а-яa-z0-9]{1,2}\s*\/\s*/i, '').replace(/^[-–—:\s]+/, '').trim();

  function parse(pages, sheet){
    const squads = { h: [], a: [], '': [] }, clubs = { h: '', a: '' }, raw = [], unread = [];
    let stop = null;
    pages.forEach((lines, pi) => {
      let sec = '', team = '', pending = [];   // pending: substitutions seen before any team heading on this page
      lines.forEach(line0 => {
        const line = clean(line0), low = line.toLowerCase();
        if (!line) return;
        // "ОТБОР ГОСТ: …" (ebfu.net writes "ОРБОР"; a PDF may put the colon elsewhere), not "Подадена жалба: Отбор домакин НЕ …"
        const th = low.match(/(?:^|\s)(?:о[рт]бор|отбор)\s+(домакин|гост)(?![а-яa-z])\s*:?\s*(.*)$/);
        if (th && !/^(?:не|да)(?![а-яa-z])|о[рт]бор\s+(?:домакин|гост)/.test(th[2])) {
          const side = SIDE[th[1]];
          // a page that starts inside a team's part: its substitutions before "ОТБОР ГОСТ" are the home team's
          if (!team && side === 'a') pending.forEach(e => { if (!e.side) e.side = 'h'; });
          team = side; sec = 'team'; pending = [];
          const club = th[2] && line.slice(line.length - th[2].length).replace(/[:]/g, ' ')
            .replace(/\s*[-–—]\s*(?:гр|с)[.\s].*$|\s+(?:гр|с)\.\s*\S.*$/i, '').replace(/[\s.,;:-]+$/, '').replace(/\s+/g, ' ').trim();
          if (club) clubs[side] = clubs[side] || club;
          return;
        }
        if (/\d{4}-\d{2}-\d{2}\s+\d{1,2}:\d{2}|електронно\s+първенство|ebfu\.net/.test(low)) return;   // (the page's footer: who printed it, when)
        if (/предупреждения/.test(low)) { sec = 'y'; return; }
        if (/отстранени/.test(low)) { sec = 'r'; return; }
        if (/отбелязани\s+голове/.test(low)) { sec = 'goal'; return; }
        if (/^смени(?![а-яa-z])/.test(low)) { sec = 'sub'; return; }   // (\b knows no Cyrillic)
        if (/стартов\s+състав/.test(low)) { sec = 'xi'; return; }
        if (/^резерви(?![а-яa-z])/.test(low)) { sec = 'res'; return; }
        if (/време\s+продължено/.test(low)) { const d = line.match(/\d+/g); if (d && d.length >= 2) stop = [Number(d[0]), Number(d[1])]; sec = ''; return; }
        if (/служебни\s+лица|допълнителна\s+скамейка|забележки|подадена\s+жалба|бележки|цвят\s+на\s+екипа|^име(?![а-яa-z])|^no|^мо[:.;\s]/.test(low)) {
          if (!/^мо|^no|^име/.test(low)) sec = sec === 'xi' || sec === 'res' || sec === 'sub' || sec === 'team' ? 'teamx' : '';
          return;
        }
        let m;
        if ((sec === 'y' || sec === 'r') && (m = line.match(CARD_RE))) {
          const why = reason(m[6]);
          raw.push({ k: sec === 'r' && /втор\S*\s+жълт|два\s+жълти|2\s*жълти/i.test(why) ? 'yr' : sec, n: num(m[1]), name: fullName(m[2]), side: SIDE[m[3].toLowerCase()], min: minute(m[4], m[5]), why, page: pi });
        } else if (sec === 'goal' && (m = line.match(GOAL_RE))) {
          const kind = /дузп|наказат/i.test(m[8]) ? 'pen' : /автогол|собств/i.test(m[8]) ? 'og' : 'goal';
          raw.push({ k: kind, n: num(m[1]), name: fullName(m[2]), side: SIDE[m[3].toLowerCase()], s: `${Number(m[4])}-${Number(m[5])}`, min: minute(m[6], m[7]), page: pi });
        } else if (sec === 'goal' && (m = line.match(GOAL2_RE))) {
          const kind = /дузп|наказат/i.test(m[8]) ? 'pen' : /автогол|собств/i.test(m[8]) ? 'og' : 'goal';
          raw.push({ k: kind, n: num(m[1]), name: fullName(m[2]), side: SIDE[m[3].toLowerCase()], s: `${Number(m[4])}-${Number(m[5])}`, min: minute(m[6], m[7]), page: pi });
        } else if (sec === 'goal' && (m = line.match(CARD_RE))) {   // (the score not read)
          const kind = /дузп|наказат/i.test(m[6]) ? 'pen' : /автогол|собств/i.test(m[6]) ? 'og' : 'goal';
          raw.push({ k: kind, n: num(m[1]), name: fullName(m[2]), side: SIDE[m[3].toLowerCase()], min: minute(m[4], m[5]), page: pi });
        } else if (['sub', '', 'team', 'teamx'].includes(sec) && (m = line.match(SUB_RE)) && num(m[1]) && num(m[3])) {
          const e = { k: 'sub', n: num(m[3]), name: fullName(m[4]), n2: num(m[1]), name2: fullName(m[2]), side: team || '', min: minute(m[5], m[6]), page: pi };
          raw.push(e); if (!team) pending.push(e);
        } else if ((sec === 'xi' || sec === 'res') && (m = line.match(SQUAD_RE))) {
          squads[team || ''].push({ n: num(m[1]), name: fullName(m[2]), sub: sec === 'res' });
        } else if (['y', 'r', 'goal', 'sub'].includes(sec) && /\d/.test(line) && line.length > 8) unread.push(line);
      });
    });

    // the players: the match sheet's and the report's squads, to tell the teams apart and fix misread numbers
    const pool = [];
    for (const s of ['h', 'a']) {
      for (const p of (sheet && sheet[s]) || []) pool.push({ ...p, side: s, w: words(p.name), sheet: true });   // (the match sheet first: typed, not read)
      for (const p of squads[s]) pool.push({ ...p, side: s, w: words(p.name) });
    }
    const unsided = squads[''].map(p => ({ ...p, w: words(p.name) }));
    // a page's squad without its heading: the team whose known players it shares
    for (const p of unsided) { const hit = best(p.name, null); if (hit) p.side = hit.side; }
    function best(name, side){
      const w = words(name);
      let top = null, score = 0;
      for (const p of pool) {
        if (side && p.side !== side) continue;
        const sc = w.filter(x => p.w.includes(x)).length;
        if (sc > score) { top = p; score = sc; }
      }
      return top && (score >= 2 || (score >= 1 && (w.length <= 2 || top.w.length <= 2))) ? top : null;
    }
    const fix = (n, name, side) => {
      const hit = best(name, side) || best(name, null);
      // the number: the match sheet's (typed); else the row's own as read, else the report's squad's
      return hit ? { n: hit.sheet ? hit.n || n : n || hit.n, name: hit.name, side: hit.side } : { n, name, side: '' };
    };
    const events = [], seen = new Set();
    for (const r of raw) {
      const a = fix(r.n, r.name, r.k === 'sub' ? r.side || null : r.side);
      const e = { k: r.k, min: r.min, n: a.n, p: shortName(a.name) };
      if (r.k === 'sub') {
        const b = fix(r.n2, r.name2, r.side || a.side || null);
        e.p2 = shortName(b.name);
        e.side = r.side || a.side || b.side || '';
      } else if (r.k === 'og') e.side = r.side === 'h' ? 'a' : 'h';   // (an own goal counts for the other team)
      else e.side = r.side;
      if (r.why) e.why = r.why;
      if (r.s) e.s = r.s;
      const key = [e.k, e.min, e.n || '', e.p.toLowerCase()].join('|');
      if (seen.has(key)) continue;   // (two screenshots of the same table)
      seen.add(key); events.push(e);
    }
    const order = e => { const [m, x] = e.min.split('+').map(Number); return m * 100 + (x || 0); };
    events.sort((a, b) => order(a) - order(b));
    return { events, squads: { h: squads.h, a: squads.a.concat(unsided.filter(p => p.side === 'a')) }, clubs, unread, stop };
  }

  /* ───────────── reading the files (in the browser) ───────────── */
  const loaded = {};
  const script = src => loaded[src] || (loaded[src] = new Promise((ok, no) => {
    const s = document.createElement('script'); s.src = src; s.async = true; s.onload = ok; s.onerror = () => no(new Error('Не се зареди ' + src.replace(/^https?:\/\/[^/]+\//, '')));
    document.head.appendChild(s);
  }));
  let tess = null;
  async function ocrWorker(onLog){
    await script(LIBS.tesseract);
    if (!tess) tess = root.Tesseract.createWorker('bul', 1, { workerPath: LIBS.tessWorker, corePath: LIBS.tessCore, langPath: LIBS.tessLang, gzip: true,
      logger: m => tess && tess.log && tess.log(m) });
    const w = await tess; tess.log = onLog;
    return w;
  }
  const image = file => new Promise((ok, no) => {
    const u = URL.createObjectURL(file), im = new Image();
    im.onload = () => { ok(im); setTimeout(() => URL.revokeObjectURL(u), 1000); };
    im.onerror = () => { URL.revokeObjectURL(u); no(new Error('Снимката не се отвори: ' + file.name)); };
    im.src = u;
  });
  // larger and starker reads better: up to twice the size (a phone's canvas stays under 16 million dots), grey, the paper
  // white and the letters black
  function sharpen(src, w, h){
    const k = Math.max(0.5, Math.min(2, Math.sqrt(16e6 / (w * h)), 3400 / w));
    const c = document.createElement('canvas'); c.width = Math.round(w * k); c.height = Math.round(h * k);
    const x = c.getContext('2d', { willReadFrequently: true });
    x.imageSmoothingQuality = 'high'; x.drawImage(src, 0, 0, c.width, c.height);
    const d = x.getImageData(0, 0, c.width, c.height), p = d.data;
    let lo = 255, hi = 0;
    for (let i = 0; i < p.length; i += 4 * 61) { const g = (p[i] * 299 + p[i + 1] * 587 + p[i + 2] * 114) / 1000; if (g < lo) lo = g; if (g > hi) hi = g; }
    const span = Math.max(1, hi - lo);
    for (let i = 0; i < p.length; i += 4) {
      let g = ((p[i] * 299 + p[i + 1] * 587 + p[i + 2] * 114) / 1000 - lo) * 255 / span;
      g = g > 170 ? 255 : g < 110 ? 0 : g;
      p[i] = p[i + 1] = p[i + 2] = g;
    }
    x.putImageData(d, 0, 0);
    return c;
  }
  async function ocr(canvas, say){
    const w = await ocrWorker(m => { if (m.status === 'recognizing text') say(m.progress); });
    const { data } = await w.recognize(canvas);
    return String(data.text || '').split(/\r?\n/);
  }
  // a PDF page's text pieces ({ str, transform: [.., .., .., .., x, y], width, height }) as lines: the pieces at the same
  // height, left to right, those that touch joined into one cell. A table cell too narrow for its text wraps onto lines of
  // their own just below, with nothing in the number column: those go back to the end of the cell above them.
  function pdfRows(items){
    const rows = [];
    for (const it of items) {
      if (!it.str || !it.str.trim()) continue;
      const y = it.transform[5], x = it.transform[4], h = it.height || 8;
      let r = rows.find(r => Math.abs(r.y - y) < Math.max(2, h * 0.45));
      if (!r) rows.push(r = { y, h, parts: [] });
      r.parts.push({ x, w: it.width || 0, s: it.str.trim() });
    }
    for (const r of rows) {
      r.parts.sort((a, b) => a.x - b.x);
      // a lone mark drawn over another piece ("ОТБОР ДОМАКИН ФК …" with its ":" laid inside): its place is unknown
      const parts = r.parts.filter(p => !(/^[:;.,'-]+$/.test(p.s) && r.parts.some(q => q !== p && q.w && p.x > q.x + 1 && p.x < q.x + q.w - 1)));
      r.cells = [];
      for (const p of parts) {
        const c = r.cells[r.cells.length - 1];
        if (c && p.w && p.x <= c.end + r.h * 0.8) { c.s += (p.x > c.end + r.h * 0.1 ? ' ' : '') + p.s; c.end = Math.max(c.end, p.x + p.w); }
        else r.cells.push({ x: p.x, end: p.x + (p.w || 0), s: p.s });
      }
    }
    rows.sort((a, b) => b.y - a.y);
    const out = [];
    let row = null, last = null;   // row: the last numbered row; last: the line above
    for (const r of rows) {
      if (row && last.y - r.y < r.h * 1.8 && r.cells[0].x > row.cells[0].x + 4) {
        for (const p of r.cells) {
          let c = row.cells[0];
          for (const q of row.cells) if (q.x <= p.x + 3) c = q;
          c.s += ' ' + p.s;
        }
        last = r; continue;
      }
      out.push(r.cells);
      row = r.cells.length > 1 && /^\S{0,2}\d{1,2}[.,]?(?:\s|$)/.test(r.cells[0].s) ? r : null;
      last = r;
    }
    return out.map(cells => cells.map(c => c.s).join(' ').replace(/\s+/g, ' ').trim());
  }
  async function pdfLines(file, say){
    const pdfjs = await import(LIBS.pdf);
    pdfjs.GlobalWorkerOptions.workerSrc = LIBS.pdfWorker;
    const doc = await pdfjs.getDocument({ data: new Uint8Array(await file.arrayBuffer()) }).promise, out = [];
    for (let i = 1; i <= doc.numPages; i++) {
      const page = await doc.getPage(i), tc = await page.getTextContent();
      const lines = pdfRows(tc.items);
      if (lines.join('').replace(/\s/g, '').length > 40) { out.push(lines); say(i / doc.numPages); continue; }
      // a scanned page: read as a picture
      const vp = page.getViewport({ scale: 2.5 }), c = document.createElement('canvas');
      c.width = vp.width; c.height = vp.height;
      await page.render({ canvasContext: c.getContext('2d'), viewport: vp }).promise;
      out.push(await ocr(sharpen(c, c.width, c.height), p => say((i - 1 + p) / doc.numPages)));
    }
    return out;
  }
  async function docxLines(file){
    await script(LIBS.fflate);
    const z = root.fflate.unzipSync(new Uint8Array(await file.arrayBuffer()), { filter: f => f.name === 'word/document.xml' });
    if (!z['word/document.xml']) throw new Error('Това не прилича на Word файл (.docx): ' + file.name);
    const xml = new DOMParser().parseFromString(root.fflate.strFromU8(z['word/document.xml']), 'application/xml');
    const W = 'http://schemas.openxmlformats.org/wordprocessingml/2006/main', out = [];
    const text = el => { let s = ''; el.querySelectorAll('*').forEach(n => { if (n.namespaceURI !== W) return; if (n.localName === 't') s += n.textContent; else if (n.localName === 'tab') s += ' '; else if (n.localName === 'br') s += '\n'; }); return s; };
    const walk = el => {
      for (const n of el.children) {
        if (n.namespaceURI === W && n.localName === 'p') out.push(...text(n).split('\n'));
        else if (n.namespaceURI === W && n.localName === 'tbl') {
          for (const tr of n.children) if (tr.localName === 'tr') out.push([...tr.children].filter(c => c.localName === 'tc').map(text).join(' '));
        } else walk(n);
      }
    };
    walk(xml.documentElement);
    return [out];
  }
  // every file: its lines (a PDF: one list a page). onProgress(i, n, part 0–1, file name)
  async function read(files, onProgress){
    files = [...files];
    const pages = [], say = (i, f) => p => onProgress && onProgress(i, files.length, Math.max(0, Math.min(1, p || 0)), f.name);
    for (let i = 0; i < files.length; i++) {
      const f = files[i], name = f.name.toLowerCase(), type = f.type || '';
      say(i, f)(0);
      if (type === 'application/pdf' || name.endsWith('.pdf')) pages.push(...await pdfLines(f, say(i, f)));
      else if (name.endsWith('.docx') || type.includes('wordprocessingml')) pages.push(...await docxLines(f));
      else if (name.endsWith('.doc')) throw new Error('Старият формат .doc не се чете — запазете файла като .docx или PDF.');
      else if (type.startsWith('image/') || /\.(png|jpe?g|webp|heic|heif|gif|bmp)$/.test(name)) {
        const im = await image(f);
        pages.push(await ocr(sharpen(im, im.naturalWidth, im.naturalHeight), say(i, f)));
      } else throw new Error('Този файл не се чете: ' + f.name + ' (снимка, PDF или Word .docx)');
      say(i, f)(1);
    }
    return pages;
  }

  const api = { parse, read, pdfRows, clean, num, fullName, shortName, LIBS };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  if (root) root.Protocol = api;
})(typeof window !== 'undefined' ? window : null);
