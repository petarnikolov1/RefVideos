// node tests/shows.test.mjs — Gong.bg's Premier League / Bundesliga shows: the search page, the episode page, the titles
import * as S from '../supabase/functions/shows-sync/shows.js';
let fails = 0; const ok = (c, m) => { if (!c) fails++; console.log((c ? 'PASS ' : 'FAIL ') + m); };
const show = k => S.SHOWS.find(s => s.key === k);
const now = Date.UTC(2026, 11, 21, 18);
// a card as gong.bg's search page has it (December 2026)
const card = (url, title, len) => `<div class="card
	    	    	 v-gong">
				<a class="thumb-cont" href="${url}" title="${title}" data-pos="1" onClick="_gaq.push([]);">
					<picture><img width="300" loading="lazy" src="https://m3.netinfo.bg/x.jpg" alt="${title}" /></picture>
					${len ? `<div class="duration-label"><svg class="icon"><use xlink:href="#icon-play_simp"></use></svg><span>${len}</span></div><!-- VIDEO only  -->` : ''}
				</a>
				<div class="info-cont"><h3 class="title"><a href="${url}" title="${title}">${title}</a></h3><span>9:40</span></div></div>`;
const html = '<h1>x</h1>' + [
  card('https://gong.bg/football-sviat/anglia/premiyr-lijg-tokshou-15.12.2026-916934', 'Премиър лийг токшоу (15.12.2026)', '50:47'),
  card('https://gong.bg/football-sviat/anglia/premiyr-lijg-tokshou-01.12.2026-915339', 'Премиър Лийг Токшоу (01.12.2026)', '54:36'),
  card('https://gong.bg/motorni/formula-1/formula-1-tokshou-25.11.2026-914595', 'Формула 1 Токшоу (25.11.2026)', '51:41'),
  card('https://gong.bg/football-sviat/anglia/obzor-na-kryga-vyv-visshata-liga-14-kryg-7.12.2026-916035', 'Обзор на кръга във Висшата лига ( 14 кръг, 7.12.2026)', '51:49'),
  card('https://gong.bg/football-sviat/anglia/nedelen-obzor-na-visshata-liga-27-i-kryg-23.02.2026-881473', 'Неделен обзор на Висшата Лига (27-и кръг, 23.02.2026)', '49:07'),
  card('https://gong.bg/football-sviat/germania/sedmichno-v-bundesligata-18.12.2026-917124', 'Седмично в Бундеслигата (18.12.2026)', '25:55'),
  card('https://gong.bg/football-sviat/anglia/hendrik-tokshou-gol-917000', 'Премиър лийг токшоу: голът на седмицата (16.12.2026)', '1:20'),
].join('\n');
const items = S.parseSearch(html);
ok(items.length === 7 && items[0].id === '916934' && items[0].length === '50:47' && items[0].title === 'Премиър лийг токшоу (15.12.2026)', 'the search page: id, title, length');
let e = S.pickEpisodes(show('eng-talk'), items, now);
ok(e.length === 2 && e[0].video_id === 'gong:916934' && e[0].aired === '2026-12-15' && e[1].aired === '2026-12-01', 'the talk show, either spelling; not Formula 1, not a short clip');
e = S.pickEpisodes(show('eng-review'), items, now);
ok(e.length === 1 && e[0].round === 14 && e[0].aired === '2026-12-07', 'the round review, with its round');
ok(S.pickEpisodes(show('eng-sunday'), items, now).length === 0, 'last season\'s Sunday review is skipped');
e = S.pickEpisodes(show('ger-weekly'), items, now);
ok(e.length === 1 && e[0].round === null && e[0].league === 'ger.1', 'Седмично в Бундеслигата');
ok(S.pickEpisodes(show('ger-talk'), items, now).length === 0, 'an English show is not the Bundesliga one');
const ep = S.parseEpisode(`<script>"embedUrl": "https://www.vbox7.com/emb/external.php?vid=",</script>
<meta property="og:description"
	      content="„Премиър лийг токшоу“ прави обзор на изиграния 15-и кръг във Висшата лига, като фокусира вниманието"/>
<iframe title="x" src="https://www.vbox7.com/emb/external.php?vid=a06cde68c6&start=1&autoplay=1" frameborder="0">`);
ok(ep.vbox === 'a06cde68c6', 'the episode\'s vbox7 player, not the empty one in its JSON');
ok(S.roundIn(ep.descr) === 15, 'the round from the description ("изиграния 15-и кръг")');
ok(S.roundIn('Неделен обзор (27-и кръг, 23.02.2026)') === 27 && S.roundIn('Седмично в Бундеслигата (18.12.2026)') === null, 'round in a title');
ok(S.titleDate('Шоу (31.11.2026)') === null, 'an impossible date is no date');
process.exit(fails ? 1 : 0);
