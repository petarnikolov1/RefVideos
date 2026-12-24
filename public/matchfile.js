// A referee's own list of matches (Excel or CSV) read into matches, for Профил → Статистика → „Качи файл“.
// In the page and in the tests it is window/globalThis.MatchFile; loaded as a worker it reads a file ({ buf } → { sheets }) with
// xlsx.js (SheetJS 0.18.5, Apache-2.0), kept away from the page: what a broken file does there can't touch the site.
// MatchFile.read(sheets, { name, now }) → [{ day, time, home, away, score, comp, venue, role, crew, sheet, row, warn }]
//   sheets: [{ name, rows: [[cell]] }], a cell being text, a number (dates and times as Excel keeps them) or ''.
//   Each sheet has a row of headers in Bulgarian or English, in any order. A match without a competition of its own takes the sheet's name.
//   role: the column the member's own name stands in, else '' (the list leaves out its owner: the page asks, „Асистент“ first).
//   warn: 'nodate' | 'date' (year or month put right by the weekday written beside it: was, the date in the file) | 'weekday' | 'off' (not played)
(function () {
  const HEAD = [   // (the first that fits; „4ти съдия“ before „съдия“, „ДАС/АВАР“ before „ДАС/ВАР“)
    ['no', /^(№|no\.?|n|#)$/], ['day', /^(дата|date)$/], ['wd', /^(ден|day)$/], ['time', /^(час|начало|hour|time|ko|kick.?off)$/],
    ['venue', /стадион|терен|място|stadium|venue|ground/], ['comp', /първенство|турнир|състезание|лига|група|competition|tournament|league/],
    ['match', /^(мач|среща|match|game|fixture)$/], ['home', /домакин|^home/], ['away', /^гост|^away/], ['score', /резултат|result|score/],
    ['role', /^(роля|длъжност|role|function)$/], ['delegate', /делегат|delegate/], ['obs', /наблюдател|observer|assessor/],
    ['avar', /авар|avar|втори (дас|допълн)|2.{0,3} ?дас|second add/], ['var', /вар|var|1.{0,3} ?дас|първи (дас|допълн)|first add|^дас/],
    ['four', /4|четвърт|fourth/], ['ar2', /(асистент|assistant|ar).{0,8}2|2.{0,5}(асистент|assistant)/], ['ar1', /асистент|assistant|^ar ?1?$/], ['ref', /съдия|рефер|referee/],
  ];
  const CREW = { ref: 'Главен съдия', ar1: 'Асистент', ar2: 'Асистент', four: 'Четвърти съдия', var: 'ВАР', avar: 'АВАР', obs: 'Съдийски наблюдател', delegate: 'Делегат' };
  const ROLE = { ref: 'Главен съдия', ar1: 'Асистент съдия', ar2: 'Асистент съдия', four: 'Четвърти съдия', var: 'ВАР', avar: 'АВАР', obs: 'Съдийски наблюдател', delegate: 'Делегат' };
  const WD = [/^(нед|sun)/i, /^(пон|mon)/i, /^(вт|tue)/i, /^(ср|wed)/i, /^(че|thu)/i, /^(пет|fri)/i, /^(съ|sat)/i];
  const text = v => String(v === null || v === undefined ? '' : v).replace(/[\u00ad\u200b]/g, '').replace(/\s+/g, ' ').trim();
  const val = v => { const t = text(v); return /^[-–—.]*$/.test(t) ? '' : t; };
  const iso = (y, m, d) => { const x = new Date(Date.UTC(y, m - 1, d)); return x.getUTCFullYear() === y && x.getUTCMonth() === m - 1 && x.getUTCDate() === d && y > 1950 && y < 2100 ? x.toISOString().slice(0, 10) : ''; };
  const wdOf = day => new Date(day + 'T00:00Z').getUTCDay();
  function dayOf(v) {
    if (typeof v === 'number') return v > 18000 && v < 73000 ? new Date(Math.round((Math.floor(v) - 25569) * 864e5)).toISOString().slice(0, 10) : '';
    let m = text(v).match(/^(\d{4})-(\d{1,2})-(\d{1,2})/); if (m) return iso(+m[1], +m[2], +m[3]);
    m = text(v).match(/^(\d{1,2})[.:/\- ]+(\d{1,2})[.:/\- ]+(\d{4}|\d{2})(?!\d)/);
    return m ? iso(m[3].length === 2 ? 2000 + +m[3] : +m[3], +m[2], +m[1]) : '';
  }
  function timeOf(v) {
    if (typeof v === 'number' && v > 0 && v < 1) { const n = Math.round(v * 1440); return `${String(Math.floor(n / 60)).padStart(2, '0')}:${String(n % 60).padStart(2, '0')}`; }
    const m = text(v).match(/^(\d{1,2})[.:](\d{2})/); return m && +m[1] < 24 && +m[2] < 60 ? m[1].padStart(2, '0') + ':' + m[2] : '';
  }
  // '"Марек" Дупница' → 'Марек (Дупница)', '"ЦСКА" София III' → 'ЦСКА III (София)', '"Левски" 1914' → 'Левски 1914'
  function team(v) {
    const t = text(v).replace(/^[-–\s']+(?=[^']*$)|[-–\s]+$/g, ''), m = t.match(/^(\S{1,4} )?"([^"]+)"\s*[-–]?\s*(.*)$/);
    if (!m) return t.replace(/"/g, '').replace(/\s+/g, ' ').trim();
    let name = ((m[1] || '') + m[2].trim()).replace(/\s*[-–]\s+/g, ' '), rest = m[3].replace(/"/g, '').replace(/^\((.*)\)$/, '$1').trim();
    const num = rest.match(/^(.*?)\s*\b(I{2,3}|[23])$/); if (num) { name += ' ' + num[2].replace('2', 'II').replace('3', 'III'); rest = num[1].trim(); }
    if (!rest || name.toLowerCase().endsWith(rest.toLowerCase())) return name;
    return /^\d/.test(rest) ? name.replace(/^(.*?)( I{2,3})?$/, (x, a, b) => `${a} ${rest}${b || ''}`) : /academy/i.test(rest) ? `${name} ${rest}` : `${name} (${rest})`;
  }
  // „Домакин - Гост“: the dash between them, not one inside a name ('"ЦСКА - София"', '"Берое" - Стара Загора - "Лудогорец"')
  function teams(v) {
    const t = text(v).replace(/[„“”«»]|''|``/g, '"').replace(/(^|[\s-])'(?=\S)|(\S)'(?=[\s-]|$)/g, (m, a, b) => (a || '') + (b || '') + '"').replace(/^([^"]*)""/, '$1"');
    const cut = [], quoted = i => (t.slice(0, i).match(/"/g) || []).length % 2;
    for (const m of t.matchAll(/\s*[-–—]\s*/g)) if (m.index && !quoted(m.index)) cut.push({ i: m.index, n: m[0].length, w: (/^\s/.test(m[0]) ? 2 : 0) + (/\s$/.test(m[0]) ? 1 : 0) + (t[m.index + m[0].length] === '"' ? 8 : 0) });
    if (!cut.length) { const j = t.search(/\)\s*"/); if (j > 0) cut.push({ i: j + 1, n: 0, w: 0 }); }
    if (!cut.length) return null;
    const c = cut.reduce((a, b) => b.w > a.w ? b : a), h = team(t.slice(0, c.i)), a = team(t.slice(c.i + c.n));
    return h && a ? [h, a] : null;
  }
  const words = s => text(s).toLowerCase().split(/[^\p{L}]+/u).filter(w => w.length > 2);
  function read(sheets, opt) {
    const me = words(opt && opt.name), out = [];
    for (const sh of sheets || []) {
      let cols = null; const list = [];
      (sh.rows || []).forEach((r, ri) => {
        const heads = r.map(c => { const t = text(c).toLowerCase(); return t && t.length < 40 ? (HEAD.find(h => h[1].test(t)) || [])[0] : ''; });
        if (heads.filter(Boolean).length >= 3 && (heads.includes('match') || (heads.includes('home') && heads.includes('away')))) {
          cols = {}; heads.forEach((h, i) => { if (h === 'ar1' && 'ar1' in cols) h = 'ar2'; if (h && !(h in cols)) cols[h] = i; }); return;
        }
        if (!cols) return;
        const at = k => k in cols ? r[cols[k]] : '';
        const two = 'match' in cols ? teams(at('match')) : val(at('home')) && val(at('away')) ? [team(at('home')), team(at('away'))] : null;
        if (!two) return;
        const raw = val(at('score')), s = raw.match(/^(\d{1,2})\s*[:\-–]\s*(\d{1,2})/), m = { day: dayOf(at('day')), time: timeOf(at('time')), home: two[0], away: two[1], score: s ? `${+s[1]}-${+s[2]}` : '', comp: val(at('comp')),
          venue: val(at('venue')).replace(/^"([^"]*)"$/, '$1').replace(/^''(.*?)''$/, '$1').replace(/''/g, '"'), role: val(at('role')), crew: [], sheet: text(sh.name), row: ri + 1, warn: '' };
        if (!m.day) m.warn = 'nodate'; else if (raw && !s) m.warn = 'off';
        m.wd = WD.findIndex(x => x.test(text(at('wd'))));
        for (const k of Object.keys(CREW)) {
          const n = val(at(k)); if (!n) continue;
          const w = words(n);
          if (me.length > 1 && w.includes(me[0]) && w.includes(me[me.length - 1])) { m.role = m.role || ROLE[k]; continue; }
          m.crew.push({ r: (k === 'var' || k === 'avar') && m.day && m.day < '2019-07-01' ? 'Допълнителен асистент' : CREW[k], n: n.slice(0, 80) });
        }
        list.push(m);
      });
      // a date out of its place in the list, whose weekday is not the one written beside it: the year (else the month) that fits both
      list.forEach((m, i) => {
        if (!m.day || m.wd < 0 || wdOf(m.day) === m.wd) return;
        const near = (a, step) => { for (let j = i + step; list[j]; j += step) if (list[j].day && (list[j].wd < 0 || wdOf(list[j].day) === list[j].wd)) return list[j].day; return a; };
        const lo = near('0', -1), hi = near('9', 1), [y, mo, d] = m.day.split('-').map(Number), fits = x => x && x >= lo && x <= hi && wdOf(x) === m.wd;
        if (m.day >= lo && m.day <= hi) { m.warn = m.warn || 'weekday'; return; }
        const c = [...Array(60)].map((_, k) => iso(1990 + k, mo, d)).filter(fits), c2 = c.length ? c : [...Array(12)].map((_, k) => iso(y, k + 1, d)).filter(fits);
        if (c2.length === 1) Object.assign(m, { was: m.day, day: c2[0], warn: 'date' }); else m.warn = m.warn || 'weekday';
      });
      out.push(...list);
    }
    out.forEach(m => { delete m.wd; });
    return out;
  }
  const api = { read, team, teams };
  if (typeof document === 'undefined' && typeof importScripts === 'function') {
    self.onmessage = e => {
      try {
        importScripts('/xlsx.js');
        const u8 = new Uint8Array(e.data.buf), opt = { cellFormula: false, cellHTML: false, cellStyles: false }, book = (u8[0] === 0x50 && u8[1] === 0x4B) || (u8[0] === 0xD0 && u8[1] === 0xCF);
        // a text file: its values as written (01.10.2026 is 1 October), in UTF-8 or the Bulgarian Excel's Windows-1251
        const str = () => { try { return new TextDecoder('utf-8', { fatal: true }).decode(u8); } catch (x) { return new TextDecoder('windows-1251').decode(u8); } };
        const wb = book ? self.XLSX.read(u8, { ...opt, type: 'array' }) : self.XLSX.read(str(), { ...opt, type: 'string', raw: true });
        const base = wb.Workbook && wb.Workbook.WBProps && wb.Workbook.WBProps.date1904 ? 1462 : 0;
        const sheets = wb.SheetNames.slice(0, 40).map(name => ({ name, rows: self.XLSX.utils.sheet_to_json(wb.Sheets[name], { header: 1, raw: true, defval: '', blankrows: true }).slice(0, 5000).map(r => r.slice(0, 60).map(c => c instanceof Date ? c.toISOString().slice(0, 10) : typeof c === 'number' && c > 18000 && base ? c + base : c)) }));
        self.postMessage({ sheets });
      } catch (x) { self.postMessage({ error: String(x && x.message || x).slice(0, 200) }); }
    };
  } else globalThis.MatchFile = api;
})();
