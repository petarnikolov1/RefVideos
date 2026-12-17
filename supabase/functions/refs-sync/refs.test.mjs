// node refs.test.mjs — the parsers on the real posts and pages (copied from bfunion.bg, bfu-tournaments.com, bulgarian-football.com)
import * as R from './refs.js';
let fails = 0; const ok = (c, m) => { if (!c) fails++; console.log((c ? 'PASS ' : 'FAIL ') + m); };

// an appointments post laid out like bfunion.bg's (one table per match)
const post = (head, list, roles) => `<article><p>СЪДИЙСКИ НАЗНАЧЕНИЯ</p><p>${head}</p>` + list.map(([d, f, ...crew]) =>
  `<table><tbody><tr><td colspan="6"><p>${d}</p></td></tr><tr><td colspan="6"><p>${f}</p></td></tr><tr><td colspan="6">&nbsp;</td></tr><tr>` +
  crew.map((n, i) => `<td style="height:12px"><p>${roles[i]}:</p></td><td><p>${n}</p></td>`).join('') + `</tr></tbody></table>`).join('') +
  '<p>СК при БФС си запазва правото на ПРОМЕНИ в назначенията.</p></article>';
const R1 = ['ГС', 'АС1', 'АС2', '4-ТИ', 'ВАР', 'АВАР', 'СН'];
const efbet13 = post('Срещи от 13 кръг на efbet Лига, сезон 2026-2027', [
  ['6 ноември 2026 г., петък, 17:00 ч.', 'ПФК Септември Сф - ФУТБОЛЕН КЛУБ ЛОКОМОТИВ СОФИЯ 1929 ЕАД', 'Георги Николов Кабаков', 'Мартин Веселинов Маргаритов', 'Светослав Колев Енчев', 'Християна Красимирова Гутева', 'Георги Петров Стоянов', 'Георги Георгиев Новачев', 'Иван Захариев Вълчев'],
  ['6 ноември 2026 г., петък, 19:15 ч.', 'ПФК Ботев АД - ФК Дунав Русе', 'Васил Петров Минев', 'Петър Велизаров Митрев', 'Красимир Владимиров Миланов', 'Георги Георгиев Спасов', 'Мартин Иванов Марков', 'Петър Милков Николов', 'Николай Йорданов Колев'],
  ['7 ноември 2026 г., събота, 13:30 ч.', 'ПФК Ботев Враца - ПФК ЛОКОМОТИВ ПЛОВДИВ 1926 АД', 'Геро Георгиев Писков', 'Костадин Димитров Тановчев', 'Николай Георгиев Попниколов', 'Кристина Георгиева Георгиева', 'Волен Валентинов Чинков', 'Любомир Николаев Вушовски', 'Ангел Любенов Ангелов'],
  ['7 ноември 2026 г., събота, 16:00 ч.', 'ПФК Славия 1913 - ПФК ЧЕРНО МОРЕ АД', 'Георги Димитров Давидов', 'Георги Йорданов Дойнов', 'Александър Христов Апостолов', 'Ивайло Красимиров Ненков', 'Кристиян Николов Колев', 'Михаел Петков Павлов', 'Антон Симеонов Генов'],
  ['7 ноември 2026 г., събота, 18:30 ч.', 'ПФК Лудогорец 1945 - ФК Централен Спортен Клуб на Армията 1948', 'Мартин Живков Великов', 'Христо Пламенов Хаджийски', 'Димо Дамянов Вълчев', 'Кристиaн Младенов Тодоров', 'Денислав Йорданов Сталев', 'Георги Иванов Иванов', 'Мартин Живков Богдев'],
  ['8 ноември 2026 г., неделя, 14:00 ч.', 'ФУТБОЛЕН КЛУБ СПАРТАК 1918 - ПФК Арда Кърджали 1924', 'Радослав Петров Гидженов', 'Иван Стоянов Копчев', 'Васил Стоянов Шавов', 'Владимир Николаев Кирилов', 'Любослав Бисеров Любомиров', 'Ивайло Красимиров Ненков', 'Камен Михайлов Алексиев'],
  ['8 ноември 2026 г., неделя, 17:00 ч.', 'ПФК Левски - ПРОФЕСИОНАЛЕН ФУТБОЛЕН КЛУБ ЦСКА ЕАД', 'Никола Антонов Попов', 'Мартин Емилов Венев', 'Тодор Василев Вуков', 'Любомир Николаев Вушовски', 'Димитър Димитров Димитров', 'Петър Милков Николов', 'Никола Петров Джугански'],
], R1);
const E13 = [['efbet:fb-m-534559', '2026-11-06T15:00:00Z', 'Септември София', 'ПФК Локомотив София 1929'], ['efbet:fb-m-534554', '2026-11-06T17:15:00Z', 'Ботев Пловдив', 'Дунав Русе'],
  ['efbet:fb-m-534548', '2026-11-07T11:30:00Z', 'Ботев Враца', 'Локомотив Пловдив'], ['efbet:fb-m-534560', '2026-11-07T14:00:00Z', 'Славия София', 'Черно море Варна'],
  ['efbet:fb-m-534542', '2026-11-07T16:30:00Z', 'Лудогорец', 'ЦСКА 1948'], ['efbet:fb-m-534532', '2026-11-08T12:00:00Z', 'Спартак Варна', 'Арда Кърджали'],
  ['efbet:fb-m-534543', '2026-11-08T15:00:00Z', 'Левски София', 'ЦСКА София'],
  // other rounds, to be ignored
  ['efbet:fb-m-534545', '2026-10-31T17:30:00Z', 'ЦСКА София', 'Славия София', 14], ['efbet:fb-m-534534', '2026-10-31T14:30:00Z', 'Дунав Русе', 'Левски София', 14],
].map(([id, kickoff, home_name, away_name, round = 13]) => ({ id, kickoff, home_name, away_name, round }));
const a13 = R.parseAppointments(efbet13);
ok(a13.round === 13 && a13.items.length === 7, 'efbet 13: round and 7 matches read: ' + a13.items.length);
ok(a13.items[6].crew.length === 7 && a13.items[6].crew[0].r === 'ГС' && a13.items[6].crew[0].n === 'Никола Антонов Попов' && a13.items[6].crew[6].r === 'СН', 'crew: ГС … СН in order');
ok(a13.items[0].date.iso === '2026-11-06T15:00:00.000Z', 'Sofia 17:00 in November is 15:00 UTC');
const s13 = R.assign(a13.items, E13, 13);
const got13 = Object.fromEntries(s13.assigned.map(x => [x.match.id, x.item.crew[0].n]));
ok(s13.assigned.length === 7 && !s13.unmatched.length, 'all 7 appointments matched to fixtures: ' + s13.unmatched.join(' / '));
ok(got13['efbet:fb-m-534543'] === 'Никола Антонов Попов' && got13['efbet:fb-m-534542'] === 'Мартин Живков Великов' && got13['efbet:fb-m-534554'] === 'Васил Петров Минев'
  && got13['efbet:fb-m-534532'] === 'Радослав Петров Гидженов' && got13['efbet:fb-m-534559'] === 'Георги Николов Кабаков', 'the right referee on the right match (Левски–ЦСКА: Попов, Лудогорец–ЦСКА 1948: Великов, Ботев Пд–Дунав: Минев)');

const R2 = ['ГС', 'АС1', 'АС2', '4-ТИ', 'СН'];
const mrbit15 = post('Срещи от 15 кръг на Mr Bit Втора Лига, сезон 2026-2027', [
  ['8 ноември 2026 г., неделя, 14:30 ч.', 'ОФК Вихрен - Сандански - ОФК Локомотив Горна Оряховица', 'Иво Петров Иванов', 'Асен Крумов Крумов', 'Михаил Димчов Гигов', 'Петър Георгиев Димитров', 'Драган Кирилов Стойков'],
  ['8 ноември 2026 г., неделя, 16:30 ч.', 'ПФК Берое - Стара Загора - ПФК Пирин 22 АД', 'Кристина Георгиева Георгиева', 'Павлета Веселинова Рашкова', 'Християн Антонов Терзиев', 'Николай Диянов Запрянов', 'Стоян Христов Денев'],
  ['8 ноември 2026 г., неделя, 16:30 ч.', 'ПФК Хебър 1918 АД - ФК МАРЕК 1915', 'Кристиaн Младенов Тодоров', 'Димитър Атанасов Димитров', 'Владимир Йорданов Йорданов', 'Николай Стоянов Иванов', 'Атанас Петров Бозев'],
  ['8 ноември 2026 г., неделя, 16:30 ч.', 'ОФК Спартак Пл - ФУТБОЛЕН КЛУБ ДОБРУДЖА 1919', 'Християна Красимирова Гутева', 'Венелин Павлов Иванов', 'Веселин Ангелов Шопов', 'Христо Митков Минчев', 'Николай Тодоров Петров'],
  ['8 ноември 2026 г., неделя, 16:30 ч.', 'ПФК Лудогорец 1945 II - СДРУЖЕНИЕ ОБЩИНСКИ ФУТБОЛЕН КЛУБ НЕСЕБЪР', 'Георги Петров Стоянов', 'Йордан Петров Петров', 'Георги Василев Димчев', 'Борис Борисов Попов', 'Красимир Иванов Василев'],
  ['9 ноември 2026 г., понеделник, 14:30 ч.', 'ПФК ЦСКА II ЕАД - Футболен клуб Рилски спортист-2011', 'Ивайло Красимиров Ненков', 'Дарин Василев Иванов', 'Марио Георгиев Данаилов', 'Божидар Тихомиров Тодоров', 'Димитър Божидаров Стоилов'],
  ['9 ноември 2026 г., понеделник, 14:30 ч.', 'ФУТБОЛЕН КЛУБ ЧЕРНОМОРЕЦ 1919 БУРГАС - ОФК Янтра 2019', 'Михаел Петков Павлов', 'Васил Тодоров Качамаков', 'Павлин Петков Петков', 'Иван Руменов Христов', 'Диян Христов Вълков'],
  ['9 ноември 2026 г., понеделник, 17:30 ч.', 'ФК Етър ВТ - ПФК Монтана 1921', 'Георги Георгиев Спасов', 'Станислав Лазаров Станев', 'Георги Димчев Великов', 'Любомир Николаев Вушовски', 'Иво Величков Боев'],
  ['9 ноември 2026 г., понеделник, 17:30 ч.', 'Професионален футболен клуб Фратрия АД - Спортист 2009', 'Камен Ташев Терзиев', 'Станимир Емилов Трифонов', 'Димо Неделчев Стоянов', 'Дженк Мустафа Ташдемир', 'Александър Ангелов Атанасов'],
], R2);
const M15 = [['v', '2026-11-08T12:30:00Z', 'Вихрен', 'Локомотив Г. Оряховица'], ['b', '2026-11-08T14:30:00Z', 'Берое', 'Пирин Благоевград'], ['h', '2026-11-08T14:30:00Z', 'Хебър 1918', 'Марек'],
  ['s', '2026-11-08T14:30:00Z', 'Спартак Плевен', 'Добруджа'], ['l', '2026-11-08T14:30:00Z', 'Лудогорец II', 'Несебър'], ['c', '2026-11-09T12:30:00Z', 'ЦСКА София II', 'Рилски Спортист'],
  ['ch', '2026-11-09T12:30:00Z', 'Черноморец 1919 Бургас', 'Янтра 2019'], ['e', '2026-11-09T15:30:00Z', 'Етър Велико Търново', 'Монтана'], ['f', '2026-11-09T15:30:00Z', 'Фратрия', 'Спортист Своге']]
  .map(([id, kickoff, home_name, away_name]) => ({ id, kickoff, home_name, away_name, round: 15 }));
const a15 = R.parseAppointments(mrbit15), s15 = R.assign(a15.items, M15, 15);
const got15 = Object.fromEntries(s15.assigned.map(x => [x.match.id, x.item.crew[0].n]));
ok(a15.items.length === 9 && a15.items[0].crew.length === 5, '2nd League 15: 9 matches, 5 officials each (no VAR)');
ok(s15.assigned.length === 9, 'all 9 matched: ' + s15.unmatched.join(' / '));
ok(got15.v === 'Иво Петров Иванов' && got15.b === 'Кристина Георгиева Георгиева' && got15.l === 'Георги Петров Стоянов' && got15.s === 'Християна Красимирова Гутева' && got15.f === 'Камен Ташев Терзиев',
  'names with " - " inside ("ОФК Вихрен - Сандански") and four games at the same time are told apart');

// the Third League: appointments on bfu-tournaments.com (the role and name sometimes share a cell, "*" after a name)
const R3 = ['ГС', 'АС1', 'АС2', '4-ТИ', 'ДН'];
const sw16 = post('Срещи от 16 кръг на ЮгоЗападна IMPERIABET Трета Лига, сезон 2026-2027', [
  ['7 ноември 2026 г., събота, 14:00 ч.', 'ОФК Беласица - ФК Национал (София)', 'Теослав Димитров Димитров', 'Кристиан Цветалинов Пенков', 'Христен Росенов Чиликов', 'Иван Симеонов Кьосев*', 'Иван Ангелов Бабанов'],
  ['7 ноември 2026 г., събота, 14:00 ч.', 'ФК Пирин Разлог 1941 - ПРОФЕСИОНАЛЕН ФУТБОЛЕН КЛУБ ЕТРОПОЛЕ', 'Петър Николаев Николов', 'Мартин Емилов Тодоров', 'Антон Данаилов Мъндев', 'Борислав Емилов Цветков', 'Йордан Георгиев Воденичаров'],
  ['7 ноември 2026 г., събота, 14:00 ч.', 'Футболен клуб Миньор - Перник - ПФК ЦСКА III', 'Мартин Димитров Стефанов', 'Божидар Никифоров Никифоров', 'Пепи Руменов Никифоров', 'Виктор Християнов Войнов', 'Асен Георгиев Георгиев'],
  ['7 ноември 2026 г., събота, 14:00 ч.', 'ФК Банско Тиим Сдружение - ФК Балкан 1929', 'Стоян Панталеев Арсов', 'Велин Диманов Димитров', 'Любомир Руменов Русев', 'Константин Бойков Бонев', 'Георги Крумов Стоянов'],
  ['7 ноември 2026 г., събота, 14:00 ч.', 'ФК Оборище-Панагюрище - Сдружение ОФК Костинброд - 2012', 'Петър Георгиев Димитров', 'Виктор Ясенов Додов', 'Борислав Александров Понорски', 'Емин Ал-Джунейд', 'Валери Цветанов Петровски'],
  ['7 ноември 2026 г., събота, 14:00 ч.', 'ФК Струмска слава 1927 - ФК Сливнишки герой', 'Иво Валентинов Ценов', 'Юлиан Тошков Тодоров', 'Владимир Христов Вълов', 'Константин Петров Николов', 'Владимир Иванов Неделчев'],
  ['7 ноември 2026 г., събота, 14:00 ч.', 'Септември См - ПФК Септември Сф II', 'Живко Митков Желев', 'Мартин Викторов Михайлов', 'Мартин Викторов Мирчев', 'Стефан Кирилов Коемджиев', 'Калоян Емилов Кацаров.'],
  ['7 ноември 2026 г., събота, 14:00 ч.', 'ФК Кюстендил - Kюстендил - ПФK Левски II', 'Найден Иванов Гатев', 'Ангел Бориславов Станчев', 'Йордан Стефанов Гошев', 'Благой Кирилов Манов', 'Николай Георгиев Георгиев'],
  ['8 ноември 2026 г., неделя, 14:00 ч.', 'ОФК Ботев 1937 - ПФК Славия ||', 'Божидар Тихомиров Тодоров', 'Йордан Мирчев Ангов', 'Адел Красимирова Ангелова', 'Любима Петрова Банова', 'Ясен Сашков Деянов'],
], R3);

// the Third League page: the table and the rounds, as bulgarian-football.com writes them
const SLUG = { 'Миньор (Перник)': 'Minyor(Pernik)', 'Пирин 1941 (Разлог)': 'Pirin1941(Razlog)', 'Левски II (София)': 'Levski(Sofia)' };
const A = n => `<a class="bgclubs" href="https://bgclubs.eu/teams/${SLUG[n] || 'x'}?season=227#1-111" target="_blank">${n}</a>`;
const TEAMS = ['Миньор (Перник)', 'Оборище (Панагюрище)', 'Банско тийм (Банско)', 'Струмска слава 1927 (Радомир)', 'Балкан 1929 (Ботевград)', 'ОФК Костинброд 2012 (Костинброд)',
  'Сливнишки герой (Сливница)', 'Славия 1913 II (София)', 'Беласица (Петрич)', 'Септември II (София)', 'Септември (Симитли)', 'Пирин 1941 (Разлог)', 'Етрополе (Етрополе)',
  'Национал (София)', 'ЦСКА III (София)', 'Кюстендил (Кюстендил)', 'Левски II (София)', 'Ботев 1937 (Ихтиман)'];
const sw3html = `<strong>Класиране:</strong> <select id="227-3400000-100" class="standings-filter"><option value="full">Общо</option></select> М П Р З ГР Т <div class="standings-227-3400000-100"> ` +
  TEAMS.map((t, i) => `${i + 1}. ${A(t)} 16 ${12 - Math.floor(i / 2)} 3 1 ${35 - i}:${7 + i} ${39 - i * 2} ${i === 0 ? '[-] -----' : ''}`).join(' ') + ` </div> ... ` +
  `<a id="k8r1"></a><strong>I кръг</strong> <u>1 август 2026 г., събота, 18:00 ч:</u> <strong>${A('Пирин 1941 (Разлог)')} - ${A('Беласица (Петрич)')} 1:3 (0:3) </strong> <a href="https://bulgarian-football.com/archive/2026-2027/stats/yzv-1.html#1">stats</a> [0:3 Антон Карачанаков 21'-д,23',37'; 1:3 Лазар Еринин 53'] ` +
  `<strong>${A('Миньор (Перник)')} - ${A('Национал (София)')} 1:0 (1:0) </strong> ` +
  `<a id="k8r12"></a><strong>XII кръг</strong> <u>17 октомври 2026 г., събота, 16:00 ч:</u> <strong>${A('Беласица (Петрич)')} - ${A('ЦСКА III (София)')} 0:2 (0:0) </strong> /пряко по sportbg/ ` +
  `<strong>${A('Банско тийм (Банско)')} - ${A('Левски II (София)')} отложен </strong> <strong>${A('Струмска слава 1927 (Радомир)')} - ${A('Ботев 1937 (Ихтиман)')} отложен </strong> ` +
  `<u>11 ноември 2026 г., сряда, 14:00 ч:</u> <strong>${A('Банско тийм (Банско)')} - ${A('Левски II (София)')} - </strong> ` +
  `<a id="k8r16"></a><strong>XVI кръг</strong> <u>7 ноември 2026 г., събота, 14:00 ч:</u> <strong>${A('Беласица (Петрич)')} - ${A('Национал (София)')} 2:1 (2:0) </strong> ` +
  `<strong>${A('Пирин 1941 (Разлог)')} - ${A('Етрополе (Етрополе)')} 1:0 (0:0) </strong> <strong>${A('Миньор (Перник)')} - ${A('ЦСКА III (София)')} 1:0 (1:0) </strong> ` +
  `<strong>${A('Банско тийм (Банско)')} - ${A('Балкан 1929 (Ботевград)')} 1:1 (1:1) </strong><a href="#" target="popup" onclick="window.open('x')"><img src="/files/video.png"></a> ` +
  `<strong>${A('Оборище (Панагюрище)')} - ${A('ОФК Костинброд 2012 (Костинброд)')} 3:0 (2:0) </strong> <strong>${A('Струмска слава 1927 (Рад)')} - ${A('Сливнишки герой (Сливница)')} 0:2 (0:0) </strong> ` +
  `<em>в Крупник:</em> <strong>${A('Септември (Симитли)')} - ${A('Септември II (София)')} 2:0 (1:0) </strong> <strong>${A('Кюстендил (Кюстендил)')} - ${A('Левски II (София)')} 2:2 (1:1) </strong> ` +
  `<u>8 ноември 2026 г., неделя, 14:00 ч:</u> <strong>${A('Ботев 1937 (Ихтиман)')} - ${A('Славия 1913 II (София)')} 0:0 </strong> ` +
  `<strong>XII кръг - отложен мач</strong> <u>11 ноември 2026 г., сряда, 14:00 ч:</u> <strong>${A('Банско тийм (Банско)')} - ${A('Левски II (София)')} - </strong> ` +
  `<a id="k8r17"></a><strong>XVII кръг</strong> <u>14 ноември 2026 г., събота, 14:00 ч:</u> <strong>${A('Славия 1913 II (София)')} - ${A('Беласица (Петрич)')} - </strong> ` +
  `<strong>${A('ОФК Костинброд 2012 (Кб)')} - ${A('Струмска слава 1927 (Рад)')} - </strong> ` +
  `<a id="k8r34"></a><strong>XXXIV кръг</strong> <strong>${A('Беласица (Петрич)')} - ${A('Славия 1913 II (София)')} - </strong> <h5><a id="grid-v"></a>Таблица с резултати</h5> 1. Миньор (Перник) XXX`;
const sw = R.parseSw3(sw3html);
ok(sw.table[0].logo === 'https://media.bgclubs.eu/images/logos/10121.png' && sw.matches.find(m => m.home_name === 'Пирин 1941 (Разлог)')?.home_logo === 'https://media.bgclubs.eu/images/logos/10253.png'
  && sw.matches.find(m => m.away_name === 'Левски II (София)')?.away_logo === 'https://media.bgclubs.eu/images/logos/10103.png', 'Third League crests on the table and the matches (Левски II: the club\'s crest)');
ok(sw.table.length === 18 && sw.table[0].team_name === 'Миньор (Перник)' && sw.table[0].points === 39 && sw.table[0].goals_for === 35 && sw.table[0].goals_against === 7, 'table: 18 teams, Миньор 39 pts 35:7');
const byP = Object.fromEntries(sw.matches.map(m => [m.home_name + ' - ' + m.away_name, m]));
ok(byP['Пирин 1941 (Разлог) - Беласица (Петрич)'].home_score === 1 && byP['Пирин 1941 (Разлог) - Беласица (Петрич)'].ht_away === 3 && byP['Пирин 1941 (Разлог) - Беласица (Петрич)'].round === 1
  && byP['Пирин 1941 (Разлог) - Беласица (Петрич)'].kickoff === '2026-08-01T15:00:00.000Z', 'round 1 result, half time, summer time (18:00 → 15:00 UTC)');
const bl = byP['Банско тийм (Банско) - Левски II (София)'];
ok(bl && bl.round === 12 && bl.status === 'scheduled' && bl.kickoff === '2026-11-11T12:00:00.000Z', 'a postponed match keeps its round (12) and gets its new date');
const sb = byP['Струмска слава 1927 (Радомир) - Ботев 1937 (Ихтиман)'];
ok(sb && sb.status === 'postponed' && sb.round === 12, 'postponed with no new date: "postponed"');
ok(byP['Струмска слава 1927 (Радомир) - Сливнишки герой (Сливница)'] && byP['ОФК Костинброд 2012 (Костинброд) - Струмска слава 1927 (Радомир)'], 'short town names ("(Рад)", "(Кб)") become the table\'s names');
ok(byP['Септември (Симитли) - Септември II (София)'].note === 'в Крупник' && byP['Беласица (Петрич) - Славия 1913 II (София)'].kickoff === null && byP['Беласица (Петрич) - Славия 1913 II (София)'].round === 34, 'venue note; a round with no date yet');
ok(new Set(sw.matches.map(m => m.id)).size === sw.matches.length && /^sw3:2026-27:[a-z0-9-]+:[a-z0-9-]+$/.test(sw.matches[0].id), 'ids unique and plain: ' + sw.matches[0].id);
const r16 = sw.matches.filter(m => m.round === 16);
const a16 = R.parseAppointments(sw16), s16 = R.assign(a16.items, r16, 16);
const got16 = Object.fromEntries(s16.assigned.map(x => [x.match.home_name + ' - ' + x.match.away_name, x.item.crew[0].n]));
ok(a16.items.length === 9 && a16.items[0].crew[3].n === 'Иван Симеонов Кьосев' && a16.items[6].crew[4].n === 'Калоян Емилов Кацаров', 'Third League 16: 9 matches; "*" and "." trimmed');
ok(s16.assigned.length === 9, 'all 9 matched: ' + s16.unmatched.join(' / '));
ok(got16['Септември (Симитли) - Септември II (София)'] === 'Живко Митков Желев' && got16['Кюстендил (Кюстендил) - Левски II (София)'] === 'Найден Иванов Гатев'
  && got16['Ботев 1937 (Ихтиман) - Славия 1913 II (София)'] === 'Божидар Тихомиров Тодоров' && got16['Миньор (Перник) - ЦСКА III (София)'] === 'Мартин Димитров Стефанов',
  'reserve teams and look-alike letters ("ПФK", "Kюстендил", "Славия ||") are matched');

// bfu-tournaments.com's real markup: lines with " | " between cells, "||" for II
const bfutPost = `<p>Срещи от 16 кръг на ЮгоЗападна IMPERIABET Трета Лига, сезон 2026-2027<br>&nbsp;<br>7 ноември 2026 г., събота, 14:00 ч.<br>ФК Кюстендил - Kюстендил - ПФK Левски II<br><br>ГС: | Найден Иванов Гатев | АС1: | Ангел Бориславов Станчев | АС2: | Йордан Стефанов Гошев<br>4-ТИ: | Благой Кирилов Манов |&nbsp; |&nbsp; |&nbsp; |&nbsp;<br><br>ДН: | Николай Георгиев Георгиев | &nbsp;<br>&nbsp;<br>8 ноември 2026 г., неделя, 14:00 ч.<br>ОФК Ботев 1937 - ПФК Славия ||<br><br>ГС: | Божидар Тихомиров Тодоров | АС1: | Йордан Мирчев Ангов | АС2: | Адел Красимирова Ангелова<br>4-ТИ: | Любима Петрова Банова |&nbsp; |&nbsp; |&nbsp; |&nbsp;<br><br>ДН: | Ясен Сашков Деянов | &nbsp;<br>&nbsp;<br>СК при БФС си запазва правото на ПРОМЕНИ в назначенията.</p>`;
const bp = R.parseAppointments(bfutPost);
ok(bp.round === 16 && bp.items.length === 2 && bp.items[0].crew.map(c => c.r + '=' + c.n).join(', ') === 'ГС=Найден Иванов Гатев, АС1=Ангел Бориславов Станчев, АС2=Йордан Стефанов Гошев, 4-ТИ=Благой Кирилов Манов, ДН=Николай Георгиев Георгиев',
  'bfu-tournaments.com layout: one official per role: ' + bp.items[0].crew.map(c => c.r + '=' + c.n).join(', '));
ok(bp.items[1].fixture === 'ОФК Ботев 1937 - ПФК Славия II' && R.assign(bp.items, r16, 16).assigned.find(x => x.match.away_name === 'Славия 1913 II (София)')?.score >= 3, '"Славия ||" is Славия II');
// "||" at the home side, before " - " (round 15: "ПФК Славия || - ФК Кюстендил - Kюстендил")
const home2 = R.parseAppointments(`<p>Срещи от 15 кръг на ЮгоЗападна IMPERIABET Трета Лига<br>31 октомври 2026 г., събота, 15:00 ч.<br>ПФК Славия || - ФК Кюстендил - Kюстендил<br><br>ГС: | Александър Емилов Вангелов | АС1: | Боян Динков Боянов | АС2: | Радостин Стефанов Илиев<br>4-ТИ: | Венцислав Венциславов Гаврилов |&nbsp; |&nbsp;<br><br>ДН: | Димитрина Милчева Милкова | &nbsp;<br>СК при БФС си запазва правото на ПРОМЕНИ в назначенията.</p>`);
ok(home2.items.length === 1 && home2.items[0].fixture === 'ПФК Славия II - ФК Кюстендил - Kюстендил' && home2.items[0].crew.length === 5
  && R.fitFixture('Славия 1913 II (София)', 'Кюстендил (Кюстендил)', home2.items[0].fixture) > 1.5, '"Славия || - …" at home is Славия II too: ' + (home2.items[0] && home2.items[0].fixture));
ok(R.cells('ГС: || Иван Иванов')[1] === 'Иван Иванов' && R.cells('Пирин 1941 || - Етрополе')[0] === 'Пирин 1941 II - Етрополе', 'empty cells stay cells; "1941 ||" is II');

// bfunion.bg's other layout (efbet Лига 2, 11, 12, 14, Втора лига 1, 11–14): paragraphs with several roles to a line
const N = '&nbsp;&nbsp;&nbsp;&nbsp;';
const efbet14 = `<p>Срещи от 14 кръг на efbet Лига, сезон 2026-2027</p> <p>&nbsp;</p> <p>30 октомври 2026 г., петък, 17:00 ч.</p> <p>ФК Централен Спортен Клуб на Армията 1948 - ФУТБОЛЕН КЛУБ СПАРТАК 1918</p>` +
  ` <p>ГС:${N}${N} Мартин Иванов Марков${N}${N} АС1:${N} Мартин Емилов Венев${N}${N}${N} АС2:${N} Радостин Николов Бодуров</p>` +
  ` <p>4-ТИ:&nbsp;&nbsp; Георги Георгиев Спасов${N} ВАР:${N} Димитър Димитров Димитров${N} АВАР:&nbsp; Георги Георгиев Новачев</p> <p>СН:${N} Валентин Желев Добрев${N}</p> <p>&nbsp;</p>` +
  ` <p>30 октомври 2026 г., петък, 19:30 ч.</p> <p>ФУТБОЛЕН КЛУБ ЛОКОМОТИВ СОФИЯ 1929 ЕАД - ПФК Ботев АД</p> <p>ГС:${N} Волен Валентинов Чинков АС1:${N} Дениз Пиринов Соколов${N} АС2:${N} Иво Николаев Колев</p>` +
  ` <p>4-ТИ:&nbsp;&nbsp; Станимир Лозанов Тренчев${N} ВАР:${N} Никола Антонов Попов${N} АВАР:&nbsp; Владимир Николаев Кирилов</p> <p>СН:${N} Йордан Костадинов Иванов${N}</p>` +
  ` <p>&nbsp;</p><p>СК при БФС си запазва правото на ПРОМЕНИ в назначенията.</p>`;
const a14 = R.parseAppointments(efbet14);
const crew14 = a14.items[0] && a14.items[0].crew.map(c => c.r + '=' + c.n).join(', ');
ok(a14.round === 14 && a14.items.length === 2 && crew14 === 'ГС=Мартин Иванов Марков, АС1=Мартин Емилов Венев, АС2=Радостин Николов Бодуров, 4-ТИ=Георги Георгиев Спасов, ВАР=Димитър Димитров Димитров, АВАР=Георги Георгиев Новачев, СН=Валентин Желев Добрев',
  'paragraph layout: every role gets its own official: ' + crew14);
ok(a14.items[1].crew.length === 7 && a14.items[1].crew[4].r === 'ВАР' && a14.items[1].crew[4].n === 'Никола Антонов Попов' && a14.items[1].crew[5].r === 'АВАР' && a14.items[1].crew[5].n === 'Владимир Николаев Кирилов',
  'ВАР and АВАР are different people');
const mrbit14 = `<p>Срещи от 14 кръг на Mr Bit Втора Лига, сезон 2026-2027</p> <p>29 октомври 2026 г., четвъртък, 18:00 ч.</p> <p>ОФК Янтра 2019 - ПФК Хебър 1918 АД</p>` +
  ` <p>ГС:${N} Димо Стоянов Димов${N} АС1:${N} Георги Василев Димчев${N} АС2:${N} Стоян Игнатов Петров</p> <p>4-ТИ:&nbsp;&nbsp; Владимир Николаев Кирилов${N}${N}${N}${N}</p> <p>СН:${N} Тихомир Георгиев Боболов${N}</p>` +
  ` <p>СК при БФС си запазва правото на ПРОМЕНИ в назначенията.</p>`;
ok(R.parseAppointments(mrbit14).items[0].crew.map(c => c.r).join(' ') === 'ГС АС1 АС2 4-ТИ СН', 'Втора лига paragraphs: five officials');
ok(R.splitRoles('Снежана Иванова Петрова').length === 1 && R.parseAppointments(post('Срещи от 1 кръг', [['1 август 2026 г., събота, 18:00 ч.', 'А - Б', 'Снежана Иванова Петрова', 'Варвара Колева Иванова']], ['ГС', 'АС1'])).items[0].crew.map(c => c.r + '=' + c.n).join(', ') === 'ГС=Снежана Иванова Петрова, АС1=Варвара Колева Иванова',
  'names that start like a role ("Снежана", "Варвара") are names');

// BFU's own lists of referees (bfu-tournaments.com/leagues/…/refrees) and observers (…/refcom), as the site writes them
const row = (alt, role, city) => `<tr> <td>1</td> <td> <div class="flex gap-4 items-center"> <img src="https://bfu-tournaments.com/build/assets/user-DW3yNoDJ.svg" alt="${alt}"\n                                        class="w-10"> ${alt} ` +
  (role ? `<!--[if BLOCK]><![endif]--> <div class="flex flex-col ml-auto text-right"> <span class="px-4 font-normal">${role}</span> </div> ` : '') + `</div> </td> <td class="text-nowrap hidden md:table-cell">${city || ''}</td> </tr>`;
const refs1 = '<table class="names-list"><tbody>' + [['Мартин Марков', 'Ръководещ'], ['Радослав Гидженов FIFA', 'Ръководещ'], ['Иво Колев – до 12.2026', 'Асистент'], ['Християна Гутева W FIFA', 'Ръководещ']].map(r => row(...r)).join('') + '</tbody></table>';
const refs2 = '<table><tbody>' + [['Георги Спасов *', 'Ръководещ'], ['Кристиян Тодоров *', 'Ръководещ'], ['Петър Николов', 'Ръководещ'], ['Петър Николаев НОВ', 'Ръководещ'], ['Мартин Иванов', 'Асистент'],
  ['Мурад Адем- подготвителна група от Ментори и Таланти', 'Ръководещ']].map(r => row(...r)).join('') + '</tbody></table>';
const refs3 = '<table><tbody>' + ['Георги Спасов (Асистент)', 'Емин Ал-Джунейд (Ръководещ)', 'илип Шекерджиев (Ръководещ)', 'Мария-Йоанна Василева (Асистент)'].map(a => row(a)).join('') + '</tbody></table>';
const obs = '<table><tbody>' + ['Георги Йорданов (СН на УЕФА) ', 'Станислав Тодоров СН УЕФА ', 'Ичко Лозев до края на 2026 ', 'Крум Стоилов '].map(a => row(a)).join('') + '</tbody></table>';
const l1 = R.parseOfficials(refs1, 'ref'), l3 = R.parseOfficials(refs3, 'ref'), lo = R.parseOfficials(obs, 'obs');
ok(l1.map(o => o.name).join('|') === 'Мартин Марков|Радослав Гидженов|Иво Колев|Християна Гутева' && l1[1].fifa && l1[2].role === 'Асистент', 'referee list: names without FIFA / notes, role, FIFA');
ok(l3.map(o => o.name + '/' + o.role).join('|') === 'Георги Спасов/Асистент|Емин Ал-Джунейд/Ръководещ|Мария-Йоанна Василева/Асистент', 'Third League list: role in brackets; a misspelt row is left out');
ok(lo.map(o => o.name).join('|') === 'Георги Йорданов|Станислав Тодоров|Ичко Лозев|Крум Стоилов', 'observers: notes after the name dropped');
const dir = R.officialsDir([...l1, ...R.parseOfficials(refs2, 'ref'), ...l3, ...lo]);
// everyone on the appointments is placed at once (as the function does with the whole season's crews)
const seen = [['Мартин Иванов Марков', 'ВАР'], ['Мартин Иванов Марков', 'АВАР'], ['Мартин Мартинов Иванов', 'АС2'], ['Петър Николаев Николов', 'ГС'], ['Петър Милков Николов', 'АВАР'],
  ['Георги Георгиев Спасов', '4-ТИ'], ['Кристиaн Младенов Тодоров', 'ГС'], ['Кристиян Младенов Тодоров', '4-ТИ'], ['Крум Добринов Стоилов', 'СН'], ['Иван Петров Неизвестен', 'ГС'], ['Найден Иванов Гатев', 'ДН']]
  .map(([n, r]) => ({ n, r }));
const names = R.officialNames(seen, dir), ON = (n, r) => R.officialName(n, r, names);
ok(ON('Мартин Иванов Марков', 'ВАР') === 'Мартин Марков' && ON('Мартин Иванов Марков', 'АВАР') === 'Мартин Марков' && ON('Мартин Мартинов Иванов', 'АС2') === 'Мартин Иванов',
  'Мартин Иванов Марков is Мартин Марков, in any role: Мартин Иванов is Мартин Мартинов Иванов');
ok(ON('Петър Николаев Николов', 'ГС') === 'Петър Николаев' && ON('Петър Милков Николов', 'АВАР') === 'Петър Николов', 'BFU writes the father\'s name where two would read the same: Петър Николаев');
ok(ON('Георги Георгиев Спасов', '4-ТИ') === 'Георги Спасов' && ON('Кристиaн Младенов Тодоров', 'ГС') === 'Кристиян Тодоров' && ON('Кристиян Младенов Тодоров', 'ГС') === 'Кристиян Тодоров',
  'the referee Георги Спасов; "Кристиaн" with a Latin a is the same Кристиян Тодоров');
ok(ON('Крум Добринов Стоилов', 'СН') === 'Крум Стоилов' && ON('Крум Добринов Стоилов', 'ГС') === null, 'observers are looked up among observers only');
ok(ON('Иван Петров Неизвестен', 'ГС') === null && ON('Найден Иванов Гатев', 'ДН') === null && R.officialName('Мартин Иванов Марков', 'ГС', null) === null, 'not on the lists, a delegate, or no lists: no name from the lists');
{
  // the real cases from the season: two people whose names cross
  const d = R.officialsDir([['Георги Димчев', 'Асистент'], ['Георги Великов', 'Асистент'], ['Мартин Мачев', 'Асистент'], ['Мартин Тодоров', 'Асистент'], ['Димитър Димитров', 'Ръководещ'],
    ['Димитър Атанасов', 'Асистент'], ['Иван Иванов', 'Ръководещ'], ['Иван Радославов', 'Асистент'], ['Иван Руменов', 'Ръководещ'], ['Петър Балтаджиев', 'Асистент'], ['Стилиян Колев', 'Ръководещ'],
    ['Кристиян Колев', 'Ръководещ'], ['Марио Донев', 'Асистент']].map(([name, role]) => ({ name, role, kind: 'ref' }))
    .concat(['Стефан Иванов', 'Стефан Йорданов', 'Пламен Божидаров', 'Веселин Мишев'].map(name => ({ name, role: '', kind: 'obs' }))));
  const c = [['Георги Димчев Великов', 'АС1'], ['Георги Василев Димчев', 'АС2'], ['Мартин Тодоров Мачев', 'АС2'], ['Мартин Емилов Тодоров', 'АС1'], ['Димитър Атанасов Димитров', 'АС1'],
    ['Димитър Димитров Димитров', 'ВАР'], ['Иван Радославов Иванов', 'АС1'], ['Иван Стефанов Иванов', 'ГС'], ['Иван Руменов Христов', '4-ТИ'], ['Петр Тодоров Балтаджиев', 'АС2'],
    ['Стилян Стоянов Колев', 'ГС'], ['Мартин Павлов Донев', 'АС1'], ['Стефан Иванов Йорданов', 'СН'], ['Стефан Спасов Иванов', 'СН'], ['Пламен Божидаров Мехлемов', 'СН']].map(([n, r]) => ({ n, r }));
  const m = R.officialNames(c, d), got = c.map(x => R.officialName(x.n, x.r, m)).join(', ');
  ok(got === 'Георги Великов, Георги Димчев, Мартин Мачев, Мартин Тодоров, Димитър Атанасов, Димитър Димитров, Иван Радославов, Иван Иванов, Иван Руменов, Петър Балтаджиев, Стилиян Колев, , Стефан Йорданов, Стефан Иванов, Пламен Божидаров',
    'crossing names, the father\'s name alone, a first name one letter off; not a different first name (Мартин / Марио): ' + got);
}

ok(R.bgclubsLogo(' class="bgclubs" href="https://levskisofia.info" target="_blank"', 'Левски II (София)') === 'https://media.bgclubs.eu/images/logos/10103.png'
  && R.bgclubsLogo(' href="https://example.com"', 'Непознат (Град)') === null, 'a reserve team linking to its own site takes its club\'s crest by name');
// the Third League table's crests: the bgclubs.eu page each team links to
ok(R.bgclubsLogo(' class="bgclubs" href="https://bgclubs.eu/teams/Minyor(Pernik)?season=227#1-111" target="_blank"') === 'https://media.bgclubs.eu/images/logos/10121.png'
  && R.bgclubsLogo(' href="https://bgclubs.eu/teams/Unknown(Town)?season=227"') === null, 'crest from the bgclubs.eu link');

// listings
const bfuList = `<div class="infoItem__content"><h6><a href="https://bfunion.bg/news/52231/9"> СЪДИЙСКИ НАЗНАЧЕНИЯ MR BIT ВТОРА ЛИГА - XV КРЪГ СЕЗОН 2026/27 </a></h6> <div class="infoItem__content-bottom"> <p class="sm">04 Ноември 2026 18:29</p></div></div>
<div class="infoItem__content"><h6><a href="https://bfunion.bg/news/52219/9"> СТАНОВИЩЕ НА СЪДИЙСКАТА КОМИСИЯ ПРИ БФС </a></h6> <div class="infoItem__content-bottom"> <p class="sm">02 Ноември 2026 17:01</p></div></div>`;
const bl2 = R.parseBfuList(bfuList);
ok(bl2.length === 2 && bl2[0].url === 'https://bfunion.bg/news/52231/9' && bl2[0].posted === '2026-11-04T16:29:00.000Z', 'bfunion.bg listing: links, titles, dates');
ok(JSON.stringify(R.appointmentPost(bl2[0].title)) === '{"league":"mrbit","round":15}' && !R.appointmentPost(bl2[1].title)
  && R.appointmentPost('СЪДИЙСКИ НАЗНАЧЕНИЯ EFBET ЛИГА - XII КРЪГ СЕЗОН 2026/27 (ВСИЧКИ МАЧОВЕ)').round === 12
  && R.appointmentPost('СЪДИЙСКИ НАЗНАЧЕНИЯ MR BIT ВТОРА ЛИГА - ЕДИНАДЕСЕТИ КРЪГ СЕЗОН 2026/27').league === 'mrbit'
  && JSON.stringify(R.appointmentPost('Съдийски назначения Sesame Купа на България - II кръг')) === '{"league":"cup","round":3}'
  && R.appointmentPost('Съдийски назначения Sesame Купа на България - 1/4-финал').round === 4 && R.appointmentPost('Съдийски назначения Купа на България - предварителен кръг').round === 1
  && R.appointmentPost('Съдийски назначения Купа на България - финал').round === 6 && !R.appointmentPost('Съдийски назначения Купа на АФЛ - II кръг') && !R.appointmentPost('Съдийски назначения Суперкупа на България') && !R.appointmentPost('СЪДИЙСКИ НАЗНАЧЕНИЯ EFBET ЛИГА - XII КРЪГ СЕЗОН 2025/26')
  && R.appointmentPost('Съдийски назначения -16 кръг на ЮгоЗападна IMPERIABET Трета Лига,').league === 'sw3'
  && R.appointmentPost('Съдийски нанзачения 7 кръг на ЮгоЗападна IMPERIABET Трета Лига').round === 7 && !R.appointmentPost('Съдийска комисия към ЗС на БФС - София - промени'), 'which posts are appointments, of which league and round (also misspelt)');
const bfut = `<a wire:navigate href="https://bfu-tournaments.com/news/nakazaniia-treta-liga-iuzg-15-krieg" class="border"> <div><img src="/x.png"></div> <div class="flex"> <h5 class="text-base"> Наказания Трета лига ЮЗГ - 15 кръг</h5> <!--[if BLOCK]><![endif]--><!--[if ENDBLOCK]><![endif]--> <div class="mt-auto"> <time class="text-xs"> <!--[if BLOCK]><![endif]--> 2 ноември 2026 0:00 <!--[if ENDBLOCK]><![endif]--></time></div></div></a>`;
const tl = R.parseBfutList(bfut);
ok(tl.length === 1 && tl[0].title === 'Наказания Трета лига ЮЗГ - 15 кръг' && tl[0].posted && tl[0].posted.startsWith('2026-11-02'), 'bfu-tournaments.com listing');
ok(JSON.stringify(R.punishmentPost(tl[0].title)) === '{"round":15,"postponed":false}' && R.punishmentPost('Наказания Трета лига ЮЗГ - 11 кръг - отложени срещи').postponed, 'punishment posts and their round');

// the punishments PDF (lines in reading order, as the function rebuilds them)
const pdf14 = `726: ЗС на БФС - СОФИЯ
711: ДИСЦИПЛИНАРНА КОМИСИЯ
676: НАКАЗАНИЯ ТРЕТА ЛИГА ЮЗГ - 14 КРЪГ
639: ЗА ПОЛУЧЕН ЖЪЛТ КАРТОН:
625: ИМЕ | ПФК/ФК | Пореден Ж.К. | ССП
610: АЛЕКСАНДЪР КАЛЧЕВ | ЛЕВСКИ II СФ. | 5 | 1 среща
588: - ДК наказва Радослав Джугданов - ст. треньор на Миньор /Пк./ с предупреждение и глоба в
573: размер на 52.50 € на основание чл. 34 (1), т. 2, 4-3 от Дисциплинарния правилник на БФС.
405: ЗА ПОЛУЧЕН ЧЕРВЕН КАРТОН:
391: ИМЕ | ПФК/ФК | ПО ЧЛЕН | ССП
376: ТОНИ БРАТАНОВ | ЕТРОПОЛЕ ЕТР. | 22(2), в) | 1 среща
347: ПО ДОКЛАД:
325: - ДК наказва ФК Миньор /Пк./ с глоба в размер на 130 € на основание чл. 37 (1), т. 22.2, б) от
310: Дисциплинарния правилник на БФС.
--- end of page 1`.split('\n');
const p14 = R.parsePunishments(pdf14, TEAMS);
ok(p14.players.length === 2 && p14.players[0].name === 'Александър Калчев' && p14.players[0].team === 'Левски II (София)' && p14.players[0].reason === 'yellow' && p14.players[0].detail === '5' && p14.players[0].ban === '1 среща',
  'yellow-card suspension: name, club → Левски II (София), 5th yellow, 1 match');
ok(p14.players[1].reason === 'red' && p14.players[1].team === 'Етрополе (Етрополе)' && p14.players[1].detail === '22(2), в)', 'red card: Етрополе, article 22(2) в)');
ok(p14.decisions.length === 2 && /^ДК наказва Радослав Джугданов - ст\. треньор на Миньор .* правилник на БФС\.$/.test(p14.decisions[0].text) && p14.decisions[1].section === 'report',
  'fines and staff bans as whole sentences, with their section');
const pdf15 = ['610: ЛАЗАР ЕРИНИН | ПИРИН 1941 РЗ. | 5 | 1 среща', '595: МАРТИН ТОШЕВ | СЛИВНИШКИ ГЕРОЙ СЛИВН. | 5 | 1 среща', '581: СТЕФАН МЕТОДИЕВ | КОСТИНБРОД 2012 КОСТ. | 5 | 1 среща',
  '566: ТОДОР ПАСКОВ | БАНСКО ТИИМ БАН. | 5 | 1 среща', '552: ИВАЙЛО ТОМЧЕВ | НАЦИОНАЛ СФ. | 5 | 1 среща', '479: МАРТИН КОСТАДИНОВ | БОТЕВ 1937 ИХТ. | 22(2), б) | 1 среща',
  '595: МАРИО ЕВТИМОВ | КЮСТЕНДИЛ КН. | 5 | 1 среща', '581: ДЕНИСЛАВ МИЦАКОВ | СТРУМСКА СЛАВА РАД. | 5 | 1 среща', '610: МАРТИН САНДОВ | ОБОРИЩЕ ПАН. | 5 | 1 среща'];
const p15 = R.parsePunishments(['639: ЗА ПОЛУЧЕН ЖЪЛТ КАРТОН:', ...pdf15], TEAMS);
ok(p15.players.map(p => p.team).join('|') === 'Пирин 1941 (Разлог)|Сливнишки герой (Сливница)|ОФК Костинброд 2012 (Костинброд)|Банско тийм (Банско)|Национал (София)|Ботев 1937 (Ихтиман)|Кюстендил (Кюстендил)|Струмска слава 1927 (Радомир)|Оборище (Панагюрище)',
  'every club abbreviation found in the table: ' + p15.players.map(p => p.team).join('|'));
ok(R.docLink('<a href="/news_docs/yBsPoqeuQJe2hjdhxSDvwHlXNuHf2bW6KcMtN7F2.pdf" class="rounded">') === 'https://bfu-tournaments.com/news_docs/yBsPoqeuQJe2hjdhxSDvwHlXNuHf2bW6KcMtN7F2.pdf', 'the attached PDF');
ok(R.sofiaUtc(2026, 2, 29, 12).toISOString() === '2026-03-29T09:00:00.000Z' && R.sofiaUtc(2026, 2, 28, 12).toISOString() === '2026-03-28T10:00:00.000Z' && R.sofiaUtc(2026, 9, 25, 12).toISOString() === '2026-10-25T10:00:00.000Z', 'summer time changes on the right days');
// the other leagues on bulgarian-football.com: their own round anchors (k13…), plain lines (no bold), several matches under
// one time, a video link between two matches, a name written shorter than in the table, a team taken out of the league
{
  const T = ['Славия 1913 (София)', 'Национал (София)', 'Локомотив София 1929 (София)', 'Локомотив (Горна Оряховица)', 'Миньор (Перник)', 'Берое (Стара Загора)', 'Янтра 2019 (Габрово)', 'Арда 1924 (Кърджали)'];
  const L = n => `<a class="bgclubs" href="https://bgclubs.eu/teams/X${T.indexOf(n)}(Y)?season=227#1015${T.indexOf(n)}-371" target="_blank">${n}</a>`;
  const vid = `<a href="#" target="popup" onclick="window.open('https://www.youtube.com/watch?v=x','popup');return false;"><img src="v.png" alt="Video"></a>`;
  const html = `<div class="standings-227-7000052-100"> ` + T.map((t, i) => `${i + 1}. ${L(t)} 3 1 1 1 4:4 4`).join(' ') + ` </div> ` +
    `<a id="k13r1"></a><strong>I кръг</strong> <u>15 август 2026 г., събота, 09:30 ч:</u> ${L(T[0])} - ${L(T[1])} 2:1 ${L(T[4])} - ${L(T[5])} 1:0 (0:0) ${vid} ${L(T[2])} - ${L(T[3])} 3:2 ` +
    `<u>16 август 2026 г., неделя, 11:00 ч:</u> <em>в Черноочене:</em> ${L(T[7])} - ${L(T[6])} отложен ` +
    `<a id="k13r2"></a><strong>II кръг</strong> ${L(T[1])} - Локомотив Сф 1929 (София) - ${L(T[3])} - ${L(T[0])} - Ювентус 95 (Малчика) - ${L(T[5])} 0:3 <div id="grid-df"></div>`;
  const r = R.parseBfc(html, 'u18', 'https://bulgarian-football.com/elitna-grupa-u18.html');
  const m = id => r.matches.find(x => x.id === id);
  ok(r.table.length === 8 && r.matches.length === 6, 'every plain line read, the removed team left out: ' + r.matches.map(x => x.id).join(' '));
  ok(m('u18:2026-27:slaviya-1913:natsional')?.home_score === 2 && m('u18:2026-27:minyor:beroe')?.ht_home === 0 && m('u18:2026-27:lokomotiv-sofiya-1929:lokomotiv')?.away_score === 2,
    'several matches under one time, and after a video link');
  ok(m('u18:2026-27:arda-1924:yantra-2019')?.note === 'в Черноочене' && m('u18:2026-27:natsional:lokomotiv-sofiya-1929')?.round === 2 && m('u18:2026-27:natsional:lokomotiv-sofiya-1929')?.status === 'scheduled',
    'the venue, and a name written shorter matched to the table');
  ok(r.table[0].logo === 'https://media.bgclubs.eu/images/logos/10150.png', 'any club\'s crest from its link: ' + r.table[0].logo);
  ok(R.BFC_PAGES.map(([k]) => k).join(' ') === 'sw3 nw3 ne3 se3 u18 u17 u16 u15', 'the four Third League groups and the four youth groups');
}
console.log(fails ? `${fails} FAILED` : 'all passed');
