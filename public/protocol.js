// protocol.js — the match's events from its report (протокол), as ebfu.net shows and prints it: the cautions
// (1. Предупреждения), the sendings-off (2. Отстранени от игра), the goals (3. Отбелязани голове) and each team's
// substitutions (Смени, in the team's part: ОТБОР ДОМАКИН / ОТБОР ГОСТ), with the teams' squads to check names and numbers.
//
// The member gives photos or screenshots (several), a PDF, a Word file (.docx), a text file (.txt) or text they paste;
// everything is read on their device and nothing is uploaded. Photos are read with Tesseract (Bulgarian), PDFs with pdf.js
// (a scanned page is read as a picture), Word files by their own XML, text files as they are (UTF-8, UTF-16 or
// Windows-1251, as Notepad saves Bulgarian). The libraries come from jsdelivr the first time (window.PROTOCOL_LIBS can
// point elsewhere). Text that isn't the report ("23' жълт картон Иван Петров", "67 гол Петров 1:0") is read line by line.
//
//   Protocol.read(files, onProgress)  → [[line, …], …]      the text of each file (or page), line by line
//   Protocol.lines(text)              → [[line, …]]          pasted text
//   Protocol.parse(pages, sheet, teams) → { events, squads, clubs, unread, stop, free }
//       sheet: the match sheet's squads { h: [{ n, name }], a: [...] } (to tell the teams apart and fix misread numbers)
//       teams: the words of the teams' names { h: ['левски'], a: ['цска'] } (for text that names a team)
//       events: [{ k: 'y'|'yr'|'r'|'goal'|'pen'|'og'|'sub'|'miss'|'var'|'void'|'dispute'|'warn'|'other', min: '27',
//                  side: 'h'|'a'|'', n, p, p2, why, s }]   (free: read line by line, not as the report)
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

  function parse(pages, sheet, teams){
    const squads = { h: [], a: [], '': [] }, clubs = { h: '', a: '' }, raw = [], unread = [];
    let stop = null, report = false;   // (report: a heading of the report was seen)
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
          team = side; sec = 'team'; pending = []; report = true;
          const club = th[2] && line.slice(line.length - th[2].length).replace(/[:]/g, ' ')
            .replace(/\s*[-–—]\s*(?:гр|с)[.\s].*$|\s+(?:гр|с)\.\s*\S.*$/i, '').replace(/[\s.,;:-]+$/, '').replace(/\s+/g, ' ').trim();
          if (club) clubs[side] = clubs[side] || club;
          return;
        }
        if (/\d{4}-\d{2}-\d{2}\s+\d{1,2}:\d{2}|електронно\s+първенство|ebfu\.net/.test(low)) return;   // (the page's footer: who printed it, when)
        if (/^\s*\d?[.)]?\s*предупреждения/.test(low)) { sec = 'y'; report = true; return; }
        if (/^\s*\d?[.)]?\s*отстранени/.test(low)) { sec = 'r'; report = true; return; }
        if (/отбелязани\s+голове/.test(low)) { sec = 'goal'; report = true; return; }
        if (/^смени(?![а-яa-z])/.test(low)) { sec = 'sub'; report = true; return; }   // (\b knows no Cyrillic)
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
    events.sort((a, b) => order(a) - order(b));
    const out = { events, squads: { h: squads.h, a: squads.a.concat(unsided.filter(p => p.side === 'a')) }, clubs, unread, stop };
    // not the report (no heading of it): the text line by line
    if (!events.length && !report) { const f = freeLines(pages, sheet, teams); if (f.events.length || !unread.length) Object.assign(out, f, { free: true }); }
    return out;
  }
  const order = e => { const [m, x] = String(e.min).split('+').map(Number); return (m || 0) * 100 + (x || 0); };

  /* ───────────── text that isn't the report, line by line ───────────── */
  // "23' жълт картон Иван Петров (Левски) – нарушение", "67 гол Петров 1:0", "80' смяна: влиза 9 Иванов, излиза 7 Петров",
  // "52 мин. спорна дузпа": each line with a minute is an event. Its kind comes from its words (none: "Друго", the line its
  // description); its team from "домакин" / "гост", a team's name or the player's team; its player from the match sheet's
  // squads, else the line's capitalised words. A line without a minute is listed as not read.
  const LT = '[а-яёa-z]';
  // (in Bulgarian, and the plain English words: "23' yellow card Smith", "67 goal Jones 1-1")
  const KINDS = [
    ['void', /отмен\S*\s+(?:\S+\s+)?(?:гол|дузп|попадение)|(?:гол|дузп|попадение)\S*\s+(?:\S+\s+){0,2}(?:е\s+|беше\s+|бе\s+)?отмен|disallowed|ruled\s+out|overturned/],
    ['yr', /втор\S*\s+жълт|(?<!\d)2\s*(?:-?р[иа])?\s*жълт|два\s+жълти|жълт\S*\s*\+\s*червен|second\s+yellow|2nd\s+yellow/],
    ['r', /червен|изгон|отстран|(?<![a-z])red(?![a-z])|sent\s+off/],
    ['y', /жълт|картон|yellow|booked|caution/],
    ['miss', /(?:пропус|изпус|спаси|спасена|отрази|не\s+реализира)\S*\s+(?:\S+\s+)?дузп|дузп\S*\s+(?:в\s+)?(?:гредата|напречната|аут)|missed\s+(?:a\s+|the\s+)?penalty|penalty\s+(?:missed|saved)/],
    ['og', /автогол|собствен\S*\s+врата|own\s+goal/],
    ['pen', /(?:гол|отбеляза|реализира|вкара|бележи)\S*\s+(?:\S+\s+){0,2}(?:от\s+)?(?:дузп|бялата\s+точка|единадесетметров|наказателен\s+удар)|от\s+дузп|от\s+бялата\s+точка|дузп\S*\s*[-–—:,]?\s*гол|penalty\s+goal|(?:scored|goal)\s+(?:from\s+)?(?:the\s+)?penalty|\(pen\.?\)/],
    ['goal', new RegExp(`(?<!${LT})(?:гол|гола|голът|попадение\\S*|отбеляза\\S*|вкара\\S*|бележи|голмайстор|изравни\\S*|удвои\\S*|утрои\\S*|намали\\S*|поведе|поведоха|разписа\\S*|пречупи\\S*|goal|scored|scores|equali[sz]ed)(?!${LT})|откри\\s+резултата|(?:във|в)\\s+(?:вратата|мрежата)|даде\\s+аванс|изведе\\s+(?:\\S+\\s+)?напред`)],
    ['sub', new RegExp(`(?<!${LT})(?:смяна|смени|влиза\\S*|излиза\\S*|замени\\S*|заменен\\S*|sub|substitution|replaced|replaces)(?!${LT})|[↑↓⇄↔]`)],
    ['var', new RegExp(`(?<!${LT})(?:вар|var)(?!${LT})`)],
    ['dispute', /(?<![а-яё])спор(?!т)|dispute/],
    ['warn', /устно|предупр|(?<![a-z])warn/],
  ];
  // the minute: "23'", "45+2'", "23 мин.", "23-та минута", "минута 23", else a number that starts the line ("23 гол …")
  const MIN_MARK = new RegExp(`(?<![\\d+])(\\d{1,3})(?:\\s*\\+\\s*(\\d{1,2}))?\\s*(?:'|-?\\s*(?:вата|рата|мата|тата|ата|ия|та|ва|ра|ма|ми|ри|ви|ти|а)?\\s*мин(?:ута)?\\.?(?!${LT})|(?:st|nd|rd|th)?\\s*min(?:ute)?s?\\.?(?!${LT}))`, 'i');
  const MIN_WORD = new RegExp(`(?<!${LT})(?:мин(?:ута)?|min(?:ute)?)\\.?\\s*(\\d{1,3})(?:\\s*\\+\\s*(\\d{1,2}))?(?!\\d)`, 'i');
  const MIN_LEAD = /^\s*[(\[]?(\d{1,3})(?:\s*\+\s*(\d{1,2}))?[)\].:]?(?=\s|$)/;
  // words that are not a name, though written with a capital
  const STOP = new Set(('жълт жълти жълта жълтия червен червени червена червения картон картона картони гол гола голът голове дузпа дузпата дузпи ' +
    'автогол смяна смени влиза излиза вар var спор спорна спорен спорно устно предупреждение предупреден минута мин домакин домакини домакините ' +
    'гост гости гостите отбор отборът втори втора второ първи първа първо полувреме отменен отменена отменено отмени след от за на в с и при към ' +
    'съдия съдията реферер нарушение фаул засада игра ръка резултат начало край почивка ' +
    'yellow red card goal penalty own sub substitution on off for home away var dispute warning second minute referee foul offside the ' +
    'през още само така той тя те това тогава малко минути минута секунди секунда футболистите футболистът отборът отбора головете гола арбитърът арбитър ' +
    'главният главния рефер треньорът треньор наставникът стадион стадиона купа купата лига лигата българия капитанът вратарят вратаря защитникът халфът ' +
    'нападателят резервата резервите новото новият бившият крилото юношата играчът играча гостите домакините двубоя двубоят срещата мача мачът ' +
    'полувремето почивката центриране удар удара наказателното поле зашеметяващ красив ефектен ' +
    'във по до преди според заради поради въпреки освен когато където който която които но а или ако защото след като').split(' '));
  const NAME_RE = /[A-ZА-ЯЁ](?:[a-zа-яё]+|[A-ZА-ЯЁ]{2,})(?:-[A-ZА-ЯЁ][a-zа-яё]+)?(?:\s+[A-ZА-ЯЁ](?:[a-zа-яё]+|[A-ZА-ЯЁ]{2,})(?:-[A-ZА-ЯЁ][a-zа-яё]+)?){0,2}/g;
  const norm = s => s.toLowerCase().replace(/ё/g, 'е');
  const reEsc = s => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  function freeLines(pages, sheet, teams){
    const C = lineCtx(sheet, teams);
    const events = [], unread = [], seen = new Set();
    for (const lines of pages) for (const line0 of lines) {
      const line = clean(line0);
      if (!line || !/[a-zа-яё]/i.test(line)) continue;
      let mm = line.match(MIN_MARK) || line.match(MIN_WORD), lead = false;
      if (!mm) { mm = line.match(MIN_LEAD); lead = !!mm; }
      const min = mm ? Number(mm[1]) : null, plus = mm && mm[2] ? Number(mm[2]) : 0;
      if (min == null || min < 0 || min > 130 || plus > 20) { if (unread.length < 40 && line.length >= 3) unread.push(line); continue; }
      const mEnd = mm.index + mm[0].length;
      const text = (line.slice(0, mm.index) + ' ' + line.slice(mEnd)).replace(/\s+/g, ' ').trim();
      const e = { ...lineEvent(text, C), min: plus ? `${min}+${plus}` : String(min) };
      const key = [e.k, e.min, e.p || '', e.why || ''].join('|').toLowerCase();
      if (seen.has(key)) continue;
      seen.add(key); events.push(e);
      if (events.length >= 200) break;
    }
    events.sort((a, b) => order(a) - order(b));
    return { events, unread };
  }
  // who to look for in a text: the match sheet's players, the teams' words, names to leave out (the referees')
  function lineCtx(sheet, teams, skip){
    const pool = [];
    for (const s of ['h', 'a']) for (const p of (sheet && sheet[s]) || []) { const w = words(p.name); if (w.length) pool.push({ ...p, side: s, w }); }
    return { pool, teamW: { h: new Set((teams && teams.h) || []), a: new Set((teams && teams.a) || []) },
      skip: new Set([].concat(skip || []).flatMap(n => words(n).slice(-1))) };   // (the surname is enough: "Кабаков")
  }
  // what one line or sentence (its minute taken out) says: kind, team, player(s), score, description
  function lineEvent(text, C){
    const { pool, teamW, skip } = C, low = norm(text);
    let kind = (KINDS.find(([, re]) => re.test(low)) || ['other'])[0];
    // where the sentence says what happened ("вкара", "картон"): the player named nearest to it is the one
    const kre = (KINDS.find(([k]) => k === kind) || [])[1], kx = kre ? low.search(kre) : -1;
    const dist = c => kx < 0 ? c.at : Math.min(Math.abs(c.at - kx), Math.abs(c.end - kx));
    {
      // the players: the match sheet's (by surname, the first name too if written), else the capitalised words
      let cands = [];
      const skipped = name => skip.has(words(name).slice(-1)[0] || '');
      // (named after a role that isn't the one who scored or was booked: the goalkeeper who saved, the coach, the referee)
      const role = c => /(?:вратар|треньор|наставник|съди|рефер|арбит|президент|собственик|goalkeeper|keeper|coach|manager|referee)\S*\s*$/i.test(text.slice(Math.max(0, c.at - 16), c.at));
      for (const p of pool) {
        const last = p.w[p.w.length - 1];
        if (last.length < 3) continue;
        const re = new RegExp(`(?<!${LT})${reEsc(last)}(?!${LT})`, 'g');
        for (const x of low.matchAll(re)) {
          const first = p.w.length > 1 ? p.w[0] : '', before = low.slice(Math.max(0, x.index - first.length - 2), x.index);
          const withFirst = !!first && new RegExp(`(?<!${LT})${reEsc(first)}\\s*$`).test(before);
          if (!skipped(p.name)) cands.push({ name: p.name, n: p.n || null, side: p.side, at: withFirst ? x.index - before.length + before.lastIndexOf(first) : x.index, end: x.index + last.length, score: withFirst ? 2 : 1 });
        }
      }
      if (cands.length) {   // (one player for each place in the line: the better match, then the line's team's)
        const ls = sideWords(low, teamW);
        cands.sort((a, b) => b.score - a.score || (b.side === ls) - (a.side === ls));
        const kept = [];
        for (const c of cands) if (!kept.some(k => c.at < k.end && k.at < c.end)) kept.push(c);
        cands = kept.sort((a, b) => a.at - b.at);
      } else {
        for (const x of text.matchAll(NAME_RE)) {
          const ws = x[0].split(/\s+/);
          let a = 0, b = ws.length;
          const skip = w => STOP.has(norm(w)) || teamW.h.has(norm(w)) || teamW.a.has(norm(w));
          while (a < b && skip(ws[a])) a++;
          while (b > a && skip(ws[b - 1])) b--;
          const kept = ws.slice(a, b);
          if (!kept.length || kept.join('').length < 3) continue;
          const at = x.index + ws.slice(0, a).join(' ').length + (a ? 1 : 0), name = nameCase(kept.join(' '));
          if (!skipped(name)) cands.push({ name, n: null, side: '', at, end: at + kept.join(' ').length, score: kept.length >= 2 ? 1 : 0, cap: true });
        }
        // a lone capitalised word that starts the line is the sentence's capital, unless it is all there is
        if (cands.length > 1 && cands[0].at === 0 && cands[0].score === 0) cands.shift();
        for (const c of cands) {   // a shirt number written before the name: "7 Иван Петров", "№7 Петров"
          const nb = text.slice(0, c.at).match(/(?:№|#)?\s*(\d{1,2})[.\s]*$/);
          if (nb && !/[-:]\s*\d{1,2}[.\s]*$/.test(text.slice(0, c.at))) c.n = String(Number(nb[1]));
        }
      }
      // two players with "за" / "вместо" / "↔" between them: a substitution ("66' Димов за Ганев")
      if (kind === 'other' && cands.length >= 2 && /^\s*(?:за|вместо|на\s+мястото\s+на|for|[↔⇄→]|->)\s*$/i.test(text.slice(cands[0].end, cands[1].at))) kind = 'sub';
      const e = { k: kind, side: '' };
      let side = sideWords(low, teamW);
      if (kind === 'sub') {
        // in and out: "влиза" / "↑" before a name, "излиза" / "↓"; "A за B", "A вместо B": A comes on; else the first comes on
        const two = cands.slice(0, 2);
        const mark = c => { const pre = norm(text.slice(Math.max(0, c.at - 14), c.at)), post = norm(text.slice(c.end, c.end + 12));
          return /(?:излиза\S*|↓|(?<![a-z])off|(?<![a-z])out)\s*[:\-–]?\s*(?:\d{1,2}\.?\s*)?$/.test(pre) || /^\s*\(?(?:излиза|off|out)/.test(post) ? 'out'
            : /(?:влиза\S*|↑|(?<![a-z])on|(?<![a-z])in)\s*[:\-–]?\s*(?:\d{1,2}\.?\s*)?$/.test(pre) || /^\s*\(?(?:влиза|on|in)(?![a-z])/.test(post) ? 'in' : ''; };
        let inn = two[0], out = two[1];
        if (two.length === 2) {
          const m0 = mark(two[0]), m1 = mark(two[1]);
          if (m0 === 'out' || m1 === 'in') { inn = two[1]; out = two[0]; }
        } else if (two.length === 1 && mark(two[0]) === 'out') { inn = null; out = two[0]; }
        if (inn) { e.p = shortName(inn.name); if (inn.n) e.n = inn.n; }
        if (out) e.p2 = shortName(out.name);
        side = side || (inn && inn.side) || (out && out.side) || '';
      } else if (cands.length && (kind === 'other' || cands.some(c => !role(c)))) {
        // the match sheet's: the surer match, then the nearest; capitalised words: the nearest (a full name first when
        // two are about as near); never one named by a role that isn't the event's (the goalkeeper who saved)
        const c = cands.filter(c => kind === 'other' || !role(c)).sort((a, b) => a.cap && b.cap ? (Math.abs(dist(a) - dist(b)) > 25 ? dist(a) - dist(b) : b.score - a.score || dist(a) - dist(b))
          : b.score - a.score || dist(a) - dist(b))[0];
        e.p = shortName(c.name); if (c.n) e.n = c.n;
        side = c.side || side;
      }
      e.side = kind === 'og' && side ? (side === 'h' ? 'a' : 'h') : side;   // (an own goal counts for the other team)
      // the score after a goal: "1:0", "2-1" (not the minute)
      if (['goal', 'pen', 'og'].includes(kind)) { const sc = text.match(/(?<![\d+'])(\d{1,2})\s*[-:–]\s*(\d{1,2})(?![\d'])/); if (sc) e.s = `${Number(sc[1])}-${Number(sc[2])}`; }
      // the description: what is left of the line once the minute, the names, the team and the kind's words are taken out
      if (!['goal', 'pen', 'og', 'sub'].includes(kind)) {
        let rest = text;
        for (const c of cands.slice().sort((a, b) => b.at - a.at)) rest = rest.slice(0, c.at) + ' ' + rest.slice(c.end);
        // (a team named in brackets is the event's tag; named outright, it is part of what a dispute or a note says)
        const tw = [...teamW.h, ...teamW.a], tags = ['y', 'yr', 'r', 'void', 'var', 'warn', 'miss'].includes(kind);
        const sideRe = `(?:домакин|гост)[а-яё]*|home|away${tw.length ? '|' + tw.map(reEsc).join('|') : ''}`;
        rest = rest.replace(new RegExp(`\\(\\s*(?:${sideRe})\\s*\\)`, 'gi'), ' ').replace(/(?:№|#)\s*\d{1,2}/g, ' ');
        if (tags) rest = rest.replace(new RegExp(`(?<!${LT})(?:${sideRe})(?!${LT})`, 'gi'), ' ');
        // the words the kind already says
        const said = { y: 'жълт[а-яё]*|картон[а-яё]*|yellow|card|booked', yr: 'втор[а-яё]*|два|2|жълт[а-яё]*|картон[а-яё]*|червен[а-яё]*|second|2nd|yellow|card|red',
          r: 'червен[а-яё]*|картон[а-яё]*|изгонен[а-яё]*|отстранен[а-яё]*|red|card|sent\\s+off', void: 'вар|var|отмен[а-яё]*|гол[а-яё]*|дузп[а-яё]*|след|disallowed|ruled\\s+out|overturned|goal|penalty',
          var: 'вар|var', warn: 'устно|предупр[а-яё]*|warning|warned', miss: 'пропус[а-яё]*|изпус[а-яё]*|дузп[а-яё]*|missed|saved|penalty' }[kind];
        if (said) rest = rest.replace(new RegExp(`(?<!${LT})(?:${said})(?!${LT})`, 'gi'), ' ');
        for (let i = 0; i < 3; i++) rest = rest.replace(/\(\s*\)/g, ' ').replace(/\s+([,.;:])/g, '$1').replace(/^[\s\d.,:;–—\-()+]+|[\s,:;–—\-(+]+$/g, '').replace(/\s+/g, ' ').trim()
          .replace(/^(?:за|на|от|с|в|във|след|е|още|при|около|точно|само|in|at|for|by)\s+/i, '').replace(/\s+(?:за|на|от|с|в|във|след|е|още|при|около|in|at|for|by)$/i, '');
        if (/[a-zа-яё]{3}/i.test(rest) && !/^(?:във|още|при|около|след|точно|само|the|and)$/i.test(rest)) e.why = rest.slice(0, 200);
      }
      return e;
    }
  }
  // an article's sentence → its event, minute or none ("В 78-ата минута той вкара…", "Преди почивката Петков получи червен
  // картон…"): opts.skip — names that aren't the event's player (the match's referees)
  const MIN_ALL = [new RegExp(MIN_MARK.source, 'gi'), new RegExp(MIN_WORD.source, 'gi')];
  function readEvent(text, sheet, teams, opts){
    let t = clean(text);
    for (const re of MIN_ALL) t = t.replace(re, ' ');
    t = t.replace(/\s+/g, ' ').trim();
    return t ? lineEvent(t, lineCtx(sheet, teams, opts && opts.skip)) : null;
  }
  // the team a line names: "домакин" / "гост", or a word of one team's name (not of both)
  function sideWords(low, teamW){
    // "във вратата на домакините", "срещу гостите": the other team's
    const vs = low.match(/(?:вратата|мрежата|срещу|защитата|наказателното\s+поле)\s+на\s+(домакин|гост)|срещу\s+(домакин|гост)/);
    if (vs) return (vs[1] || vs[2]).startsWith('домакин') ? 'a' : 'h';
    if (/(?<![а-яё])домакин|(?<![a-z])home(?![a-z])/.test(low)) return 'h';
    if (/(?<![а-яё])гост|(?<![a-z])away(?![a-z])/.test(low)) return 'a';
    const w = words(low), h = w.some(x => teamW.h.has(x)), a = w.some(x => teamW.a.has(x));
    return h && !a ? 'h' : a && !h ? 'a' : '';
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
  // a text file: UTF-8, else UTF-16 (with its mark) or Windows-1251 (Notepad's Bulgarian)
  function decodeText(b){
    if (b[0] === 0xFF && b[1] === 0xFE) return new TextDecoder('utf-16le').decode(b.subarray(2));
    if (b[0] === 0xFE && b[1] === 0xFF) return new TextDecoder('utf-16be').decode(b.subarray(2));
    try { return new TextDecoder('utf-8', { fatal: true }).decode(b); } catch (e) { return new TextDecoder('windows-1251').decode(b); }
  }
  const lines = text => [String(text || '').replace(/\u00a0/g, ' ').split(/\r\n|\r|\n/)];
  async function textLines(file){
    if (file.size > 3e6) throw new Error('Текстовият файл е твърде голям: ' + file.name);
    return lines(decodeText(new Uint8Array(await file.arrayBuffer())));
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
      else if (/\.(txt|text)$/.test(name) || type.startsWith('text/plain')) pages.push(...await textLines(f));
      else if (type.startsWith('image/') || /\.(png|jpe?g|webp|heic|heif|gif|bmp)$/.test(name)) {
        const im = await image(f);
        pages.push(await ocr(sharpen(im, im.naturalWidth, im.naturalHeight), say(i, f)));
      } else throw new Error('Този файл не се чете: ' + f.name + ' (снимка, PDF, Word .docx или текст .txt)');
      say(i, f)(1);
    }
    return pages;
  }

  const api = { parse, read, lines, readEvent, decodeText, pdfRows, clean, num, fullName, shortName, LIBS };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  if (root) root.Protocol = api;
})(typeof window !== 'undefined' ? window : null);
