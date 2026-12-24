// node tests/matchfile.test.mjs — reading a referee's own Excel list of matches (public/matchfile.js) from its sheets' rows.
// The matches and the names are made up.
import '../public/matchfile.js';
const M = globalThis.MatchFile;
let fails = 0;
const ok = (c, m) => { if (!c) fails++; console.log((c ? 'PASS ' : 'FAIL ') + m); };
const rows = [
  ['№', 'Дата', 'Ден', 'Час', 'Среща', 'Резултат', 'Съдия', '4ти съдия'],
  [1, '05.05.2018', 'събота', '17:00', 'Пример (Град) - Образец (Село)', '2:1', 'Иван Иванов', 'Петър Петров'],
  [2, '', '', '', 'Образец (Село) - Пример (Град)', '0:0', 'Иван Иванов', ''],
  [3, '12.05.2018', 'неделя', '17:00', 'Пример (Град) - Трети (Град)', 'отложен', 'Иван Иванов', ''],
];
const l = M.read([{ name: '"А" ПФГ', rows }], { name: 'Петър Петров' });
ok(l.length === 3, 'three matches');
ok(l[0].day === '2018-05-05' && l[0].time === '17:00' && l[0].score === '2-1', 'date, time and score');
ok(/^Пример/.test(l[0].home) && /^Образец/.test(l[0].away), 'the two teams');
ok(l[0].role === 'Четвърти съдия', "the member's role from their own name");
ok(l[0].crew.some(c => c.r === 'Главен съдия' && c.n === 'Иван Иванов'), 'the others of the team');
ok(l[1].day === '' && l[1].warn === 'nodate', 'no date: kept without one');
ok(l[2].score === '' && l[2].warn === 'off', 'postponed: marked');
ok(M.read([{ name: 'x', rows: [['а', 'б'], [1, 2]] }], {}).length === 0, 'a file without matches');
process.exit(fails ? 1 : 0);
