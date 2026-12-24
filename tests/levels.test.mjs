// Tests for the competitions' names in Профил's statistics (public/index.html: histLevel). Run: node tests/levels.test.mjs
import { readFileSync } from 'node:fs';
const html = readFileSync(new URL('../public/index.html', import.meta.url), 'utf8');
const i = html.indexOf('const ABROAD = '), histLevel = new Function(html.slice(i, html.indexOf('\n}\n', i) + 2) + 'return histLevel;')();
let fails = 0;
for (const [want, names] of Object.entries({
  'Първа лига': ['efbet Лига', 'Efbet Лига - Плейоф', 'ефбет лига', 'Първа Лига', 'Първа професионална лига', 'Първа професионална футболна лига', 'А група', '"А" група', '„А“ ПФГ', 'А ПФГ', 'А футболна група', 'A Група', 'ППФЛ', 'ТБИ А група'],
  'Втора лига': ['Mr Bit Втора Лига', 'Mr Bit Лига', 'MrBit Лига', 'Mr. Bit лига', 'Мистър Бит Лига', 'SESAME Лига', 'Втора лига', 'Втора професионална лига', 'Б група', '„Б“ група', 'Б ПФГ', '"Б" Професионална футболна група', 'ВПФЛ'],
  'Трета лига': ['ЮгоЗападна IMPERIABET Трета Лига', 'Трета Лига - Югозапад', 'Югозападна В група', 'В АФГ', 'Трета аматьорска лига', 'IMPERIABET Лига', 'Империабет', 'Imperia Bet Лига', 'Елит', 'Елитбет Лига', 'ELITBET Трета лига', 'Елит Югозапад'],
  'Областна група': ['А ОФГ София', 'А Областна група', 'Б Областна група', 'А РФГ'],
  'Жени': ['Първа лига жени', 'Държавно първенство - жени'],
  'Юноши до 17': ['Елитна юношеска група до 17 години', 'А група юноши до 17 години'],
  'Юноши до 16': ['Елитна юношеска група до 16 години'],
  'Юноши': ['Елитна юношеска група', 'Елит юноши'],
  'Купа на България': ['Купа на България', 'Sesame Купа на България'],
  'Суперкупа': ['Суперкупа на България'],
  'Купа на АФЛ': ['Купа на АФЛ'],
  'Контролна среща': ['Контролна среща'],
  'Шампионска лига': ['UEFA Champions League First Qualifying Round', 'UCHL', 'Шампионска лига'],
  'Лига Европа': ['UEFA Europa League Play-offs First Leg', 'UEL Playoff'],
  'Лига на конференциите': ['UEFA Conference League Round of 16'],
  'Младежка лига на УЕФА': ['UEFA Youth League (Group Stage)'],
  'Национални отбори': ['2018 FIFA World Cup Russia - Qualifying round Group H', 'UEFA Under 21 Qualifying, Group 8', 'FIFA Friendly Match', 'WQ', 'Nations League'],
  'Юношески национални отбори': ['European Under-19 Championship 2014 Qualifying Round', 'U17 Friendly', 'U15 National Friendly'],
  'Купа на регионите': ["UEFA Region's Cup Dublin (Final Stage)"],
  'Чужди първенства': ['Swiss Liga Classic Group 3', 'Roshn Saudi Pro League', 'UAE League Dubai'],
})) for (const n of names) { const g = histLevel(n), ok = g === want; if (!ok) fails++; console.log(`${ok ? 'PASS' : 'FAIL'} ${n} → ${g}`); }
process.exit(fails ? 1 : 0);
