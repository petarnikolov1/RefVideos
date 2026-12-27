// The member's own photo and name on ebfu.net's start page for referees. node tests/ebfu-photo.test.mjs
import { ebfuPhotoSrc, ebfuName } from '../public/_worker.js';
let fails = 0;
const ok = (c, m) => { if (!c) fails++; console.log((c ? 'PASS ' : 'FAIL ') + m); };
const U = 'https://ebfu.net/refereeImages/image-1.jpg';
const page = (top, rest = '') => `<html><body><img src="../images/bfuLogo.png"><div class="header">Иван Иванов ${top}</div><div>Предстоящи събития</div>${rest}</body></html>`;
ok(ebfuPhotoSrc(page('<img src="../refereeImages/image-1.jpg">')) === U, 'the photo at the top');
ok(ebfuPhotoSrc(page("<img class='p' src='../refereeImages/image-1.jpg'>")) === U, 'single quotes');
ok(ebfuPhotoSrc(page('<div style="background-image: url(\'../refereeImages/image-1.jpg\')"></div>')) === U, 'a CSS background');
ok(ebfuPhotoSrc(page('<img src="../images/icon.svg">')) === '', 'only icons: no photo');
const crew = (...p) => `<div>НАРЯД</div><div>Главен съдия</div>СЪДИЙСКА БРИГАДА` + p.map(([n, i]) => `<img src="../refereeImages/image-${i}.jpg"><div>Главен съдия</div><div>${n} - гр.София</div>`).join('');
ok([U, ''].includes(ebfuPhotoSrc(page('', crew(['Петър Петров Петров', 7], ['Иван Георгиев Иванов', 1])))), 'the crew: never a colleague\'s');
ok(ebfuPhotoSrc(page('', crew(['Петър Петров Петров', 7]))) === '', 'a crew without the member: no photo');
ok(ebfuName('<div>Главен Съдия</div><a>Видео Архив</a><span class="x"> Иван Иванов </span><div>Предстоящи събития</div>') === 'Иван Иванов', 'the name, not a role or a menu word');
ok(ebfuName('<b>Мария Петрова-Иванова</b>') === 'Мария Петрова-Иванова', 'a double family name');
ok(ebfuName('<div>Главен Съдия</div><div>Предстоящи събития</div><b>Петър Петров</b>') === '', 'never a name from the matches below');
ok(ebfuName('<b>Първан Мачев</b>') === 'Първан Мачев', 'a name that begins like a menu word');
process.exit(fails ? 1 : 0);
