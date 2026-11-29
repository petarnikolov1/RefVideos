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
console.log(fails ? `${fails} FAILED` : 'all passed');
process.exit(fails ? 1 : 0);
