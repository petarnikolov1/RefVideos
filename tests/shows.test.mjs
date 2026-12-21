// node tests/shows.test.mjs — which YouTube titles are Gong's Premier League / Bundesliga shows
import * as S from '../supabase/functions/shows-sync/shows.js';
let fails = 0; const ok = (c, m) => { if (!c) fails++; console.log((c ? 'PASS ' : 'FAIL ') + m); };
const show = k => S.SHOWS.find(s => s.key === k);
const now = Date.UTC(2026, 11, 21, 18);
const v = (title, extra = {}) => ({ id: 'x' + title.length, title, channel: 'Gong.bg', length: '52:17', seconds: 3137, published: 'преди 2 седмици', ...extra });

let e = S.pickEpisodes(show('eng-talk'), [v('Премиър лийг токшоу (9.12.2026)'), v('Премиър лий токшоу (3.11.2026)'), v('Premier League Токшоу (27.10.2026)')], now);
ok(e.length === 3 && e[0].aired === '2026-12-09' && e[0].dated, 'the talk show, spelt three ways, with the date in the title');
ok(S.pickEpisodes(show('eng-talk'), [v('Премиър лийг токшоу (9.12.2026)', { channel: 'Някой фен' })], now).length === 0, 'only Gong / Diema uploads');
ok(S.pickEpisodes(show('eng-talk'), [v('Премиър лийг токшоу (9.12.2026)', { seconds: 120, length: '2:00' })], now).length === 0, 'a two-minute clip is not the show');
ok(S.pickEpisodes(show('eng-talk'), [v('Премиър лийг токшоу (9.05.2026)')], now).length === 0, 'last season is skipped');
e = S.pickEpisodes(show('eng-review'), [v('Обзор на кръга във Висшата лига (16 кръг, 15.12.2026)'), v('Неделен обзор на Висшата лига (14.12.2026)')], now);
ok(e.length === 1 && e[0].aired === '2026-12-15', 'the round review, not the Sunday one');
e = S.pickEpisodes(show('eng-sunday'), [v('Неделен обзор на Висшата лига (14.12.2026)')], now);
ok(e.length === 1, 'the Sunday review');
e = S.pickEpisodes(show('ger-weekly'), [v('Седмично в Бундеслигата', { published: 'преди 3 дни' })], now);
ok(e.length === 1 && e[0].aired === '2026-12-18' && !e[0].dated, 'no date in the title: the day YouTube posted it');
ok(S.pickEpisodes(show('ger-talk'), [v('Бундеслига токшоу (16.12.2026)'), v('Голът на Кейн в Бундеслига токшоу (16.12.2026)')], now).length === 1, 'single goals are skipped');
ok(S.titleDate('Шоу (31.11.2026)') === null, 'an impossible date is no date');
process.exit(fails ? 1 : 0);
