// Новини or Свят: Новини is only what is certainly Bulgarian football; the rest is Свят. Runs the page's own code on
// headlines that were saved.  node tests/side.test.mjs
import { readFileSync } from 'node:fs';
const html = readFileSync(new URL('../public/index.html', import.meta.url), 'utf8');
const cut = (a, b) => { const i = html.indexOf(a), j = html.indexOf(b, i); if (i < 0 || j < 0) throw new Error('not found: ' + a); return html.slice(i, j); };
const P = await import('data:text/javascript,' + encodeURIComponent(cut('const CS = list', '// A club\'s youth teams') + cut('const RX_RESERVE_AFTER', 'const clubLabel') +
  cut('const WORLD_TEAMS = {', 'const latinOf') + cut('let SIDE_RX = null;', 'function filteredStories') + '\nexport { artFeed, storySide };'));
let fails = 0;
const ok = (c, m) => { if (!c) fails++; console.log((c ? 'PASS ' : 'FAIL ') + m); };
const side = (title, o = {}) => P.artFeed({ title, scope: 'bg', comps: [], src: 'Sportal.bg', link: '', ...o });

const ABROAD = [
  ['CODM Meknes vs Maghreb Fès (0-0): Нулево равенство и червен картон за Oussama Noureddine', { src: '懂球帝' }],
  ['Keith Hackett: решението да не се даде дузпа на Tottenham срещу Bournemouth е правилно', { src: '懂球帝' }],
  ['Статистика на съдията Cui Yong: картони на мач, дузпи и мачове | All Football', { src: '懂球帝' }],
  ['Келтик иска обяснения за VAR след отменения гол на Yang Hyun-jun срещу Мъдъруел'],
  ['ВАР отмени три гола на Спортинг, но „лъвовете“ обърнаха Ещорил с 3:1'], ['Киву избухна и рискува да бъде изгонен дори при 1:5'],
  ['Гасперини прие наказанието си, но отново възропта срещу съдийството в дербито'],
  ['Червен картон за футболист, уринирал край тъчлинията', { link: 'https://gong.bg/football-sviat/ispania/cherven-karton' }],
  ['Съдия опита да намушка футболист с химикалка след напрегнат мач'], ['Съдии в Първа лига на Словакия – Жълти на мач'],
  // a Bulgarian abroad
  ['Лошата серия на Мардин продължи и след раздялата с Петев, Здравко Димитров с жълт картон'], ['Пропусната дузпа провали Мардин, Димитров с жълт картон'],
  ['Турицов и Динамо Батуми са на крачка от титлата след дерби с четири червени картона'], ['Българин ще свири дерби в елита на Австрия'],
];
const HERE = [
  ['Рефер от Първа лига е изваден от списъка с международни съдии'], ['Почина Станьо Тодоров – дългогодишен футболен съдия и делегат', { src: 'Кворум Силистра' }],
  ['Тунчев: Лесно допуснахме головете, отмененият гол е разочароващ'], ['Ясни са реферите за мачовете на Локо и Ботев'], ['Драгомир Драганов ще свири дербито на Варна'],
  ['СЪДИЙСКИ НАЗНАЧЕНИЯ EFBET ЛИГА - XVI КРЪГ', { src: 'Български Футболен Съюз' }], ['30-годишен съдия с 11 мача в елита ще свири вечното дерби в сряда'],
  ['Бивш нападател на ЦСКА стана съдия'], ['Меле в Пазарджик след червен картон на Симеон Шишков (ВИДЕО)'], ['Два мача наказание за Сон след плюнката по стюард, един за Куртулуш'],
  // our clubs in Europe and the national team
  ['Тежки наказания за Марсилия и Левски'], ['Сърбин свири първия мач на ЦСКА с ОФИ, словак - реванша'], ['Германски съдия получи наряд за България - Исландия в Лигата на нациите', { scope: 'world', comps: ['nat'] }],
  ['България "оцеля" срещу Естония! Гредата, ВАР и Димитров спасиха "лъвовете" от нова издънка в Лигата на нациите', { scope: 'world', comps: ['nat'] }],
];
for (const [t, o] of ABROAD) ok(side(t, o) === 'world', 'Свят: ' + t.slice(0, 90));
for (const [t, o] of HERE) ok(side(t, o) === 'bg', 'Новини: ' + t.slice(0, 90));

console.log(fails ? `${fails} FAILED` : 'all passed');
process.exit(fails ? 1 : 0);
