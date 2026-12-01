// node tests/protocol.test.mjs — reading a match report (public/protocol.js) from the text of its pages, as OCR reads
// screenshots of ebfu.net's report: table rules as |, minutes' ' as ", a misread number, names in capitals, "ОРБОР" for
// "ОТБОР", a page that starts inside the home team's part, a second page without its heading. The names are made up.
import { createRequire } from 'module';
const require = createRequire(import.meta.url);
const P = require('../public/protocol.js');
let fails = 0;
const ok = (c, m) => { if (!c) fails++; console.log((c ? 'PASS ' : 'FAIL ') + m); };

const page1 = `13:30 «а 56 Е
Време продължено от съдията Първо полувреме 2 Второ полувреме 5
1. Предупреждения
Мо: | Име Отбор Мин. Причина
17 | Стоян Петров Явев Домакин 27" а/ опасно атакуване в игрова обстановка
4 Лазар Иванов Белев Домакин 45+1" д/ симулация в игрова обстановка
14 | Нико Раков | Гост 53" 6/ задържане с ръка в игрова обстановка
2. Отстранени от игра
Мо: | Име Отбор Мин. Причина
27 | Борис Иванов Вълков | Гост 88" Втори жълт картон
5 | Огнян Ганев Пеев | Гост 90+3 Удар с ръка извън игрова обстановка
Подадена жалба
Отбор домакин НЕ Отбор гост НЕ
3. Отбелязани голове
Мо. Име Отбор Резултат Мин. Вид
4 Влад Медов Гост 0-1 78" Стандартен
8 | Мартин Стоянов Бачков Домакин 1-1 85 Дузпа
22 | Иво Колев Кънчев Гост 2-1 90 Автогол
4. Забележки на съдията
Организация
Добра
ОРБОР ДОМАКИН: ПФК Примерен 1920 АД - гр.Примерово
Стартов състав
мо: | Име, презиме, фамилия год. на раждане оценка
8 1! Мартин Стоянов Бачков 2004 10
"| Стоян Петров Явев (капитан) 1992 10`.split('\n');
// the home team's substitutions at the top of a screenshot, before "ОРБОР ГОСТ"
const page2 = `Смени
Излиза Влиза Минута
3. Деян Кирилов Илиев 15. Антон Антонов Бачков 63
17. Стоян Петров Явев 6. МАНОЛ ИВАНОВ ДЕНЕВ 90"
Петър Примеров 2026-11-29 13:30:32
ОРБОР ГОСТ: ФУТБОЛЕН КЛУБ ОБРАЗЕЦ 1919 - гр.Образцово
Стартов състав
1 | Димо Недков Илиев (вратар) 1993 10
14 | Нико Раков 2003 5
27 | Борис Иванов Вълков 1999 0
22 | Иво Колев Кънчев 2001 10
Резерви
з1 | Андриан Димов Димов 1999 10
4 Влад Медов 1999 10`.split('\n');
// the same team's part again, cut above its heading: its substitutions and a cautions row seen twice
const page3 = `| Цвят на екипа Фланелки ЖЪЛТИ
Стартов състав
14 | Нико Раков 2003 5
27 | Борис Иванов Вълков 1999 0
Резерви
з1 | Андриан Димов Димов 1999 10
Смени
Излиза Влиза Минута
14. Нико Раков 31. Андриан Димов Димов 46
1. Предупреждения
14 | Нико Раков | Гост 53" 6/ задържане с ръка в игрова обстановка`.split('\n');
// the match sheet (ebfu.net): typed numbers, here Медов's 44 that OCR read as 4
const sheet = { h: [{ n: '8', name: 'Мартин Стоянов Бачков' }, { n: '17', name: 'Стоян Петров Явев' }, { n: '15', name: 'Антон Антонов Бачков' }, { n: '3', name: 'Деян Кирилов Илиев' }],
  a: [{ n: '44', name: 'Влад Медов' }, { n: '14', name: 'Нико Раков' }] };

const r = P.parse([page1, page2, page3], sheet);
const find = (k, min) => r.events.find(e => e.k === k && e.min === min);
const show = e => e ? JSON.stringify(e) : 'missing';
ok(r.events.length === 11, `11 events (no duplicate from the overlapping screenshots): ${r.events.map(e => e.min + e.k).join(' ')}`);
let e = find('y', '27'); ok(e && e.side === 'h' && e.n === '17' && e.p === 'Стоян Явев' && e.why === 'опасно атакуване в игрова обстановка', 'a caution: home, number, first and last name, the reason without "а/": ' + show(e));
e = find('y', '45+1'); ok(e && e.p === 'Лазар Белев' && e.why === 'симулация в игрова обстановка', 'added time "45+1": ' + show(e));
e = find('y', '53'); ok(e && e.side === 'a' && e.n === '14' && e.p === 'Нико Раков' && e.why === 'задържане с ръка в игрова обстановка', 'two names stay two; "6/" (б/ misread) goes: ' + show(e));
e = find('yr', '88'); ok(e && e.side === 'a' && e.p === 'Борис Вълков', 'sent off for a second yellow card: a second yellow: ' + show(e));
e = find('r', '90+3'); ok(e && e.side === 'a' && e.why === 'Удар с ръка извън игрова обстановка', 'a straight red, in added time: ' + show(e));
e = find('goal', '78'); ok(e && e.side === 'a' && e.n === '44' && e.p === 'Влад Медов' && e.s === '0-1', 'a goal: the score after it; the number from the match sheet (44, read as 4): ' + show(e));
e = find('pen', '85'); ok(e && e.side === 'h' && e.s === '1-1', 'a penalty: ' + show(e));
e = find('og', '90'); ok(e && e.side === 'h' && e.p === 'Иво Кънчев' && e.s === '2-1', 'an own goal by an away player counts for the home team: ' + show(e));
e = r.events.find(e => e.k === 'sub' && e.min === '63'); ok(e && e.side === 'h' && e.n === '15' && e.p === 'Антон Бачков' && e.p2 === 'Деян Илиев', 'a substitution before "ОРБОР ГОСТ" on its page: the home team\'s, in and out: ' + show(e));
e = find('sub', '90'); ok(e && e.side === 'h' && e.p === 'Манол Денев' && e.p2 === 'Стоян Явев' && e.n === '6', 'capitals in the usual case: ' + show(e));
e = find('sub', '46'); ok(e && e.side === 'a' && e.n === '31' && e.p === 'Андриан Димов' && e.p2 === 'Нико Раков', 'a page without its heading: the team from its players ("з1" read as 31): ' + show(e));
ok(r.clubs.h === 'ПФК Примерен 1920 АД' && r.clubs.a === 'ФУТБОЛЕН КЛУБ ОБРАЗЕЦ 1919', 'the clubs\' names, without the town (and not the complaint\'s "Отбор домакин НЕ"): ' + JSON.stringify(r.clubs));
ok(r.stop && r.stop[0] === 2 && r.stop[1] === 5, 'the added time: ' + JSON.stringify(r.stop));
ok(r.events.every((x, i, a) => !i || parseInt(a[i - 1].min) <= parseInt(x.min)), 'in the order of the minutes');
ok(r.unread.length === 0, 'every row of the tables read: ' + JSON.stringify(r.unread));
// a row OCR mangled is said, not guessed
const r2 = P.parse([['3. Отбелязани голове', '8 | Мартин Стоянов Бачков ЕСИ АН КН Стандартен']], null);
ok(r2.events.length === 0 && r2.unread.length === 1, 'a mangled row: not an event, listed as unread');
// the text of a Word file or a PDF: the same rows, cells joined with spaces
const r3 = P.parse([['1. Предупреждения', 'No.: Име Отбор Мин. Причина', "17 Стоян Петров Явев Домакин 27' а/ опасно атакуване в игрова обстановка", 'ОТБОР ДОМАКИН: ПФК Примерен 1920 АД - гр.Примерово', 'Смени', "3. Деян Кирилов Илиев 15. Антон Антонов Бачков 63'"]], null);
ok(r3.events.length === 2 && r3.events[1].side === 'h' && r3.events[1].p === 'Антон Бачков', 'a Word or PDF text: ' + r3.events.map(show).join(' '));
// what the phone's OCR made of a goal row: the score "1-1" as "11", the number as "а -"
const r4 = P.parse([['3. Отбелязани голове', 'а - Мартин Стоянов Бачков Домакин 11 90 Стандартен']], sheet);
e = r4.events[0]; ok(r4.events.length === 1 && e.min === '90' && e.s === '1-1' && e.n === '8' && e.p === 'Мартин Бачков' && e.side === 'h', 'a score read as one number, a dash before the name: ' + show(e));
// a PDF's pieces: cells too narrow wrap onto lines below; the heading's ":" drawn over the club's name
const T = (x, y, w, str) => ({ str, transform: [1, 0, 0, 1, x, y], width: w, height: 11 });
const lines = P.pdfRows([
  T(90, 700, 8, '1.'), T(101, 700, 102, 'Предупреждения'),
  T(90, 675, 6, '5'), T(176, 675, 74, 'Иван Петров'), T(176, 660, 35, 'Колев'), T(263, 675, 52, 'Домакин'), T(349, 675, 15, "22'"),
  T(442.3, 675, 5, '/'), T(435.7, 675, 6.6, 'а'), T(450, 675, 41, 'опасно'), T(436, 660, 68, 'атакуване в'), T(436, 645, 40, 'игрова'),
  T(90, 620, 6, '7'), T(176, 620, 70, 'Петко Славов'), T(263, 620, 52, 'Домакин'), T(349, 620, 15, "40'"), T(436, 620, 60, 'в/ спорене'),
  T(198, 590, 3, ':'), T(90, 590, 187, 'ОТБОР ДОМАКИН ФК Оборище'), T(280, 590, 4, '-'), T(286, 590, 80, 'гр Примерово'), T(299, 590, 2, '.'),
]);
ok(lines[1] === "5 Иван Петров Колев Домакин 22' а/ опасно атакуване в игрова" && lines[2].startsWith('7 Петко Славов Домакин'), 'a PDF: the wrapped cells back in their row: ' + JSON.stringify(lines.slice(1, 3)));
const r5 = P.parse([lines], null);
ok(r5.events.length === 2 && r5.events[0].p === 'Иван Колев' && r5.clubs.h === 'ФК Оборище', 'a PDF: its events and the club, the colon out of place: ' + r5.events.map(show).join(' ') + ' ' + JSON.stringify(r5.clubs));
// the complaint line is no team heading, with or without a colon
const r6 = P.parse([['Подадена жалба: Отбор домакин НЕ Отбор гост НЕ', 'Отбор домакин: ДА']], null);
ok(!r6.clubs.h && !r6.clubs.a, 'the complaint line names no club: ' + JSON.stringify(r6.clubs));

// ── a .txt or pasted text that isn't the report: line by line (the names are made up)
const T2 = { h: ['оборище'], a: ['примерово'] };
const notes = P.parse(P.lines(`Бележки от мача Оборище – Примерово\r
23' жълт картон Иван Колев (Оборище) – безразсъдно нарушение\r
34 мин. Гол на Георги Минчев за Примерово 0:1\r
45+2' Втори жълт картон за Стоян Белев (гост)\r
52-ра минута спорна дузпа за домакините, съдията не я даде\r
61' смяна: излиза 7 Петър Ганев, влиза 9 Мартин Димов (Оборище)\r
70 Гол от дузпа Иван Колев 1:1\r
78' ВАР отмени гол на Минчев заради засада\r
85' автогол на Белев (Примерово) 2:1\r
88' Червен картон – Тодор Ангелов, удар с лакът\r
90' хубава атака, удар в гредата\r
Край на мача`), null, T2);
const ev = k => notes.events.find(e => e.min === k) || {};
ok(notes.free && notes.events.length === 10, 'notes: read line by line, one event a line with a minute: ' + notes.events.length);
ok(ev('23').k === 'y' && ev('23').p === 'Иван Колев' && ev('23').side === 'h' && ev('23').why === 'безразсъдно нарушение', 'a caution, its player, its team (named in brackets) and reason: ' + JSON.stringify(ev('23')));
ok(ev('34').k === 'goal' && ev('34').side === 'a' && ev('34').s === '0-1' && ev('34').p === 'Георги Минчев', 'a goal, "34 мин.", the team named, the score: ' + JSON.stringify(ev('34')));
ok(ev('45+2').k === 'yr' && ev('45+2').side === 'a', 'a second yellow in added time, "(гост)": ' + JSON.stringify(ev('45+2')));
ok(ev('52').k === 'dispute' && ev('52').side === 'h' && /домакините, съдията не я даде/.test(ev('52').why), '"52-ра минута", a dispute, what was said kept: ' + JSON.stringify(ev('52')));
ok(ev('61').k === 'sub' && ev('61').p === 'Мартин Димов' && ev('61').n === '9' && ev('61').p2 === 'Петър Ганев', 'a substitution: who comes on ("влиза"), who goes off: ' + JSON.stringify(ev('61')));
ok(ev('70').k === 'pen' && ev('70').s === '1-1', 'a goal from the penalty spot, the minute at the start of the line: ' + JSON.stringify(ev('70')));
ok(ev('78').k === 'void' && ev('78').why === 'заради засада', 'a goal ruled out by VAR, the reason: ' + JSON.stringify(ev('78')));
ok(ev('85').k === 'og' && ev('85').side === 'h', 'an own goal counts for the other team: ' + JSON.stringify(ev('85')));
ok(ev('88').k === 'r' && ev('88').p === 'Тодор Ангелов' && ev('88').why === 'удар с лакът', 'a red card: ' + JSON.stringify(ev('88')));
ok(ev('90').k === 'other' && ev('90').why === 'хубава атака, удар в гредата' && !ev('90').p, 'a line of no known kind: a note, the line its description: ' + JSON.stringify(ev('90')));
ok(notes.unread.join('|') === 'Бележки от мача Оборище – Примерово|Край на мача', 'the lines without a minute are listed as not read: ' + JSON.stringify(notes.unread));
// with the match sheet: the players by surname, their numbers and teams; "Димов за Ганев" is a substitution
const sheet2 = { h: [{ n: '9', name: 'Мартин Илиев Димов' }, { n: '11', name: 'Петър Ганев' }], a: [{ n: '10', name: 'Георги Минчев' }] };
const withSheet = P.parse(P.lines("40' Минчев вкара 0:1\n66 Димов за Ганев"), sheet2, T2);
ok(withSheet.events[0].p === 'Георги Минчев' && withSheet.events[0].n === '10' && withSheet.events[0].side === 'a', 'the match sheet\'s player, number and team: ' + JSON.stringify(withSheet.events[0]));
ok(withSheet.events[1].k === 'sub' && withSheet.events[1].p === 'Мартин Илиев Димов'.split(' ').filter((w, i, a) => i === 0 || i === a.length - 1).join(' ') && withSheet.events[1].p2 === 'Петър Ганев' && withSheet.events[1].side === 'h',
  '"Димов за Ганев": Димов comes on, for Ганев: ' + JSON.stringify(withSheet.events[1]));
// the report's own text (copied from ebfu.net, or a .txt of it) is still read as the report
const asText = P.parse(P.lines(page1.join('\n')), null, T2);
ok(!asText.free && asText.events.some(e => e.k === 'yr'), 'the report as text: read as the report, not line by line');
// a text file: UTF-8 (with or without its mark), UTF-16, or Windows-1251 as Notepad saves Bulgarian
const cp1251 = new Uint8Array([0xC6, 0xFA, 0xEB, 0xF2, 0x20, 0xEA, 0xE0, 0xF0, 0xF2, 0xEE, 0xED]);
const u16 = new Uint8Array([0xFF, 0xFE, ...[...'Жълт картон'].flatMap(c => [c.charCodeAt(0) & 255, c.charCodeAt(0) >> 8])]);
ok(P.decodeText(cp1251) === 'Жълт картон' && P.decodeText(new TextEncoder().encode('\ufeffЖълт картон')) === 'Жълт картон' && P.decodeText(u16) === 'Жълт картон',
  'a text file in Windows-1251, UTF-8 with its mark, UTF-16: ' + [P.decodeText(cp1251), P.decodeText(u16)].join(' / '));

// ── an article's sentence → its event (readEvent): the kind, the player named nearest to what happened, never a referee
const RE = (t, o) => P.readEvent(t, null, { h: ['левски'], a: ['локомотив'] }, o);
const ae1 = RE('Треньорът Хулио Веласкес остана доволен, а Лео Пимента вкара в 47-ата минута за 3:1');
ok(ae1.k === 'goal' && ae1.p === 'Лео Пимента' && ae1.s === '3-1', 'the name nearest to "вкара", not the coach\'s: ' + JSON.stringify(ae1));
const ae2 = RE('Главният съдия Георги Кабаков показа жълт картон на Иван Колев в 23-тата минута', { skip: ['Георги Кабаков'] });
ok(ae2.k === 'y' && ae2.p === 'Иван Колев', 'the referee left out: ' + JSON.stringify(ae2));
const ae3 = RE('Преди почивката Марин Петков получи червен картон за удар с лакът');
ok(ae3.k === 'r' && ae3.p === 'Марин Петков', 'no minute: still the event: ' + JSON.stringify(ae3));
const ae4 = RE('Във 90+3-ата мин. ВАР отмени гол на Локомотив заради засада');
ok(ae4.k === 'void' && !ae4.p && ae4.side === 'a', '"Във" is not a name; the team named: ' + JSON.stringify(ae4));
const ae5 = RE('Переа реализира от бялата точка');
ok(ae5.k === 'pen' && ae5.p === 'Переа', '"от бялата точка": a penalty goal: ' + JSON.stringify(ae5));

console.log(fails ? `${fails} FAILED` : 'all passed');
process.exit(fails ? 1 : 0);
