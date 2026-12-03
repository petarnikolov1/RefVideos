// News search for BG Referee Watch: the searches, feed parsing and the refereeing filter.
// Plain JS so it runs in the Supabase Edge Function and can be tested with Node.
// The international media for the World sections (English only) are in intl.js.
import { analyzeIntl, topOutlet, leagueHint, looksEnglish, bilingual } from './intl.js';

export const SEASON_START = '2026-07-01';               // 2026/27 season
export const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0 Safari/537.36';
// Google shows a cookie-consent page to EU servers unless consent cookies are present
export const GOOGLE_COOKIES = 'CONSENT=YES+cb.20240101-00-p0.bg+FX+000; SOCS=CAESHAgBEhJnd3NfMjAyNDAxMDEtMF9SQzIaAmJnIAEaBgiA_LyuBg';

export const REFEREES = ['Георги Кабаков', 'Волен Чинков', 'Никола Попов', 'Мартин Марков', 'Драгомир Драганов',
  'Радослав Гидженов', 'Ивайло Стоянов', 'Венцислав Митрев', 'Станимир Тренчев'];
const REF_SURNAMES = ['Кабаков', 'Чинков', 'Гидженов', 'Тренчев', 'Митрев'];
const SITES = ['sportal.bg', 'gong.bg', 'blitz.bg', 'topsport.bg', 'dsport.bg', 'bulgarian-football.com',
  'bfunion.bg', 'novsport.com', 'btvnovinite.bg', '24chasa.bg'];

/* ───────────── searches ───────────── */
const OR = a => '(' + a.join(' OR ') + ')';
const REF = OR(['съдия', 'съдии', 'съдията', 'съдийство', 'рефер', 'арбитър', 'ВАР', 'VAR']);
const INC = OR(['съдия', 'съдийство', 'ВАР', 'дузпа', '"червен картон"', 'засада', '"отменен гол"']);
const LG = OR(['"efbet Лига"', '"Първа лига"', '"Втора лига"', '"Трета лига"']);
const BGX = OR(['"efbet Лига"', '"Втора лига"', '"Трета лига"', 'БФС', 'Левски', 'ЦСКА', 'Лудогорец', 'Локомотив',
  'Ботев', '"Черно море"', 'Славия', 'Арда', 'Септември', 'Спартак', 'Дунав']);
const WREF = OR(['съдия', 'съдията', 'рефер', 'арбитър', 'ВАР', 'VAR', 'дузпа', '"червен картон"', 'засада']);
const Q = (q, ctx = 'bg', div = null) => ({ q, ctx, div });

// ctx 'bg' = Bulgarian domestic searches, 'loose' = general searches, 'world' = top-5 leagues, European cups, national teams
export const GOOGLE_QUERIES = [
  Q(`${REF} "efbet Лига"`, 'bg', 'd1'),
  Q(`${REF} "Първа лига" футбол`, 'bg', 'd1'),
  Q(`${REF} "Втора лига"`, 'bg', 'd2'),
  Q(`${REF} ("Трета лига" OR "Трета аматьорска")`, 'bg', 'd3'),
  Q(`${REF} (Югозапад OR Югоизток OR Северозапад OR Североизток) футбол`, 'bg', 'd3'),
  Q(`("Съдийската комисия" OR "Съдийска комисия") (БФС OR футбол)`),
  Q(`("Дисциплинарната комисия" OR "Дисциплинарна комисия") БФС`),
  Q(`(ВАР OR VAR OR "Hawk-Eye") ("efbet Лига" OR БФС OR "Втора лига")`),
  Q(`дузпа ${LG}`),
  Q(`("червен картон" OR "жълт картон" OR изгонен) ${LG}`),
  Q(`(засада OR офсайд) ${LG}`),
  Q(`("отменен гол" OR "отмени гол" OR "отмененият гол" OR "неправилно отменен") ${BGX}`),
  Q(`("съдийски грешки" OR "съдийска грешка" OR "съдийски скандал" OR "съдийски гаф") футбол`, 'loose'),
  Q(`скандал (съдия OR съдийство OR ВАР) ${BGX}`),
  Q(`(сбиване OR меле OR побой OR инциденти) мач ${LG}`),
  Q(`(нападнаха OR нападнат OR пребиха OR заплашиха OR удари) (съдия OR съдията OR рефера) футбол`, 'loose'),
  Q(`("прекратен мач" OR "прекрати мача" OR "прекратена среща" OR "изоставен мач") футбол`, 'loose'),
  Q(`(наказан OR наказаха OR отстранен OR "извън наряд" OR спрян) (съдия OR рефер OR съдията) футбол`, 'loose'),
  Q(`(наряд OR "ще ръководи" OR "ще свири" OR "главен съдия") ${LG}`),
  Q(`(протест OR "отворено писмо" OR "официална позиция") (съдийство OR съдия) ${BGX}`),
  Q(`(ЦСКА OR Левски OR Лудогорец OR "ЦСКА 1948") (съдия OR съдийство OR дузпа OR "червен картон" OR ВАР)`, 'bg', 'd1'),
  Q(`(Локомотив OR Ботев OR "Черно море" OR Славия OR Арда OR Септември OR "Спартак Варна" OR Дунав) (съдия OR дузпа OR "червен картон" OR ВАР)`, 'bg', 'd1'),
  Q(`(Берое OR Добруджа OR Монтана OR Етър OR Хебър OR Фратрия OR Янтра OR Вихрен OR Марица OR Пирин OR Литекс OR Спортист) (съдия OR дузпа OR "червен картон")`, 'bg', 'd2'),
  Q(OR(REFEREES.map(n => `"${n}"`)) + ' футбол'),
  Q(`"Купа на България" (съдия OR дузпа OR "червен картон" OR ВАР)`, 'bg', 'cup'),
  Q(`(фенове OR хулигани OR пиротехника) (глоба OR наказание OR инциденти) ${LG}`),
  Q(`БФС (глоба OR глоби OR наказание OR санкции) (клуб OR футболист OR треньор)`),
  Q(`("служебна загуба" OR "служебно 3:0" OR "без публика") футбол БФС`),
  Q(`("уреден мач" OR "уредени мачове" OR "черно тото" OR манипулиране) футбол България`, 'loose'),
  ...SITES.map(s => Q(`site:${s} ${INC} ${BGX}`)),
  // World: top-5 leagues, the three European cups and national teams
  Q(`${WREF} ("Висшата лига" OR "Премиър лийг" OR "английското първенство")`, 'world'),
  Q(`${WREF} ("Ла Лига" OR "испанското първенство" OR "Реал Мадрид" OR Барселона)`, 'world'),
  Q(`${WREF} ("Серия А" OR "италианското първенство" OR Ювентус OR Интер OR Милан)`, 'world'),
  Q(`${WREF} (Бундеслигата OR Бундеслига OR Байерн OR Дортмунд)`, 'world'),
  Q(`${WREF} ("Лига 1" OR "френското първенство" OR ПСЖ)`, 'world'),
  Q(`${WREF} ("Шампионска лига" OR "Шампионската лига")`, 'world'),
  Q(`(Ливърпул OR "Манчестър Юнайтед" OR "Манчестър Сити" OR Арсенал OR Челси) (съдия OR ВАР OR дузпа OR "червен картон")`, 'world'),
  Q(`("съдийски скандал" OR "скандално съдийство" OR "ВАР скандал" OR "VAR скандал") (Висшата OR "Ла Лига" OR "Серия А" OR Бундеслигата OR "Лига 1" OR "Шампионска лига")`, 'world'),
  Q(`(ВАР OR VAR OR дузпа OR "червен картон" OR съдията) (Тотнъм OR Нюкасъл OR "Астън Вила" OR "Нотингам Форест" OR Евертън OR "Уест Хям" OR Брайтън)`, 'world'),
  Q(`("Майкъл Оливър" OR "Антъни Тейлър" OR "Хауърд Уеб" OR PGMOL OR "Саймън Хупър" OR "Крис Кавана")`, 'world'),
  Q(`(ВАР OR VAR OR дузпа OR "червен картон" OR съдията) ("Реал Мадрид" OR Барселона OR "Атлетико Мадрид")`, 'world'),
  Q(`(Негрейра OR "случая Негрейра" OR "испанските съдии" OR "Техническия комитет на съдиите")`, 'world'),
  Q(`(ВАР OR VAR OR дузпа OR "червен картон" OR съдията) (Ювентус OR Интер OR Милан OR Наполи OR Рома OR Лацио OR Аталанта)`, 'world'),
  Q(`(ВАР OR VAR OR дузпа OR "червен картон" OR съдията) (Байерн OR Дортмунд OR Леверкузен OR Лайпциг OR Щутгарт)`, 'world'),
  Q(`(ВАР OR VAR OR дузпа OR "червен картон" OR съдията) (ПСЖ OR Марсилия OR Монако OR Лион OR Лил)`, 'world'),
  Q(`${WREF} ("Лига Европа" OR "Лигата Европа")`, 'world'),
  Q(`${WREF} ("Лига на конференциите" OR "Лигата на конференциите" OR "Конферентната лига")`, 'world'),
  Q(`${WREF} ("Лига на нациите" OR "Лигата на нациите")`, 'world'),
  Q(`${WREF} ("световно първенство" OR Мондиал OR "световните квалификации" OR "квалификациите за Мондиал")`, 'world'),
  Q(`${WREF} ("европейско първенство" OR "Евро 2028" OR "квалификациите за Евро")`, 'world'),
  Q(`(съдия OR съдията OR ВАР OR дузпа OR "червен картон") ("националния отбор" OR националите OR трикольорите)`, 'world'),
  Q(`${WREF} ("Копа Америка" OR "Купата на африканските нации" OR "Купа на африканските нации")`, 'world'),
];
export const BING_QUERIES = [
  ...['съдия efbet Лига', 'съдийство Левски ЦСКА Лудогорец', 'ВАР efbet Лига', 'дузпа efbet Лига', 'червен картон efbet Лига',
    'съдия Втора лига футбол', 'съдия Трета лига футбол', 'Съдийска комисия БФС', 'Дисциплинарна комисия БФС наказания',
    'скандал съдия мач футбол', 'нападнаха съдия футбол', 'отменен гол засада ВАР'].map(q => Q(q, 'loose')),
  ...['ВАР скандал Висшата лига', 'съдия скандал Шампионска лига', 'ВАР Ла Лига скандал', 'съдия Серия А скандал', 'ВАР Бундеслига',
    'съдия ПСЖ Лига 1', 'съдия Лига Европа', 'съдия Лига на конференциите', 'съдия Лига на нациите', 'съдия националния отбор'].map(q => Q(q, 'world')),
];
const ymd = d => new Date(d).toISOString().slice(0, 10);
export const googleUrl = (q, from, to) => 'https://news.google.com/rss/search?q=' +
  encodeURIComponent(`${q} after:${ymd(from)} before:${ymd(to)}`) + '&hl=bg&gl=BG&ceid=BG:bg';
export const bingUrl = q => 'https://www.bing.com/news/search?q=' + encodeURIComponent(q) +
  '&format=rss&setlang=bg&cc=BG&qft=' + encodeURIComponent('sortbydate="1"');

/* ───────────── feeds ───────────── */
const ENT = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', laquo: '«', raquo: '»', bdquo: '„', ldquo: '“', rdquo: '”', ndash: '–', mdash: '—', hellip: '…' };
export const decode = s => String(s || '').replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (m, e) =>
  e[0] === '#' ? String.fromCodePoint(e[1] === 'x' || e[1] === 'X' ? parseInt(e.slice(2), 16) : Number(e.slice(1))) : (ENT[e.toLowerCase()] ?? m));
const cdata = s => String(s || '').replace(/^\s*<!\[CDATA\[([\s\S]*?)\]\]>\s*$/, '$1');
export const htmlToText = html => decode(String(html || '').replace(/<[^>]*>/g, ' ')).replace(/\s+/g, ' ').trim();
export function parseRss(xml) {
  if (!/<(rss|channel|feed)[\s>]/i.test(xml)) throw new Error('response is not a feed');
  const out = [];
  for (const m of String(xml).matchAll(/<item\b[^>]*>([\s\S]*?)<\/item>/gi)) {
    const it = m[1];
    const get = tag => { const r = it.match(new RegExp(`<${tag}\\b[^>]*>([\\s\\S]*?)<\\/${tag}>`, 'i')); return r ? cdata(r[1]).trim() : ''; };
    const su = it.match(/<source\b[^>]*\burl="([^"]*)"/i);
    out.push({ title: htmlToText(get('title')), link: decode(get('link')), date: new Date(get('pubDate')),
      desc: htmlToText(decode(get('description'))), source: htmlToText(get('source') || get('News:Source')), srcUrl: su ? decode(su[1]) : '' });
  }
  return out;
}
const unBing = link => { try { return new URL(link).searchParams.get('url') || link; } catch { return link; } };
export const norm = s => (s || '').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();

/* ───────────── refereeing filter ───────────── */
const B = '(?<![\\p{L}\\p{N}])', E = '(?![\\p{L}\\p{N}])', W = '\\p{L}*';
const rx = s => new RegExp(B + '(?:' + s + ')', 'iu');
const CS = list => new RegExp('(?<![\\p{L}\\p{N}])(?:' + list.join('|') + ')(?![\\p{L}])', 'u');   // case-sensitive names
export const RX = {
  referee:   rx(`съди(?:я|ята|и|ите|йск${W}|йств${W})${E}|съдийск${W}|съдийств${W}|рефер${W}|арбит${W}|отсъ(?:ди|жда|дено|дена)${W}|страничн${W} съди${W}|четвърт${W} съди${W}`),
  var:       rx(`(?:вар|var)(?:-?(?:а|ът|ове))?${E}|hawk-?eye|хоук-?ай|видеоарбит${W}|видеоповтор${W}|видеосъди${W}`),
  red:       rx(`червен${W} картон${W}|жълт${W} картон${W}|картон${W} (?:за|на) |изгон${W}|втори жълт${W}|с човек по-малко|с играч по-малко|в десет души|остана${W} с десет|наказан${W} (?:за|с) \\d+ мач${W}`),
  penalty:   rx(`дузп${W}|наказател${W} удар${W}|11-метров${W}|единадесетметров${W}|бял(?:а|ата) точка`),
  offside:   rx(`засад${W}|офсайд${W}|отмен${W} (?:гол${W}|попадени${W})|гол${W} (?:беше |бе |е )?отмен${W}|неправилно отменен${W}|признат${W} гол${W}|непризнат${W}`),
  foul:      rx(`фаул${W}|фал${E}|фалове${W}|груб${W} нарушени${W}|нарушени${W} (?:срещу|над)|симулаци${W}|симулира${W}|игра с ръка|ръка в наказателното|влизане отзад`),
  committee: rx(`съдийск${W} комиси${W}|наряд${W}|делегира${W}|ще ръководи|ще свири|главен съдия на|назнач${W} (?:за )?(?:главен )?съди${W}|съдийск${W} назначени${W}|чуждестран${W} съди${W}|чужд${W} съди${W}|съдийск${W} анализ${W}|анализ${W} на съдийств${W}|наблюдател${W}|свир${W} (?:на|дербито|мача|вечното)|избра${W} (?:рефер${W}|съди${W})`),
  discipline:rx(`дисциплинарн${W} комиси${W}|дк${E}|наказан${W}|наказаха${E}|наказани${W}|глоб${W}|санкци${W}|без публика|при закрити врати|служебн${W} загуб${W}|служебно 3:0|отнет${W} точк${W}|изтегля${W} точк${W}|дисквалифи${W}`),
  fights:    rx(`сбиван${W}|сбиха|сбил${W}|меле${E}|мелето|побо${W}|пребит${W}|пребиха|нападна${W}|нападнат${W}|бой (?:на|между|в|във)${E}|удари${W} (?:съди${W}|рефер${W})|ритна${W} (?:съди${W}|рефер${W})|инцидент${W}|хулиган${W}|пиротехник${W}|бомбичк${W}|факл${W}|нахлу${W}|жандармер${W}|арест${W}|юмру${W}|шамар${W}`),
  // disputes that are about refereeing on their own: match fixing, abandoned matches, "robbed"
  dispRef:   rx(`ограб${W}|ощет${W}|слугинаж${W}|призна${W} (?:\\d+ |две |три |една |сериозн${W} |груб${W} )?(?:съдийск${W} )?грешк${W}|черно тото|уреден${W} мач${W}|уговорен${W}|манипул${W}|корупц${W}|прекрат${W} (?:мач${W}|среща${W}|двубо${W})|прекратен${W} мач${W}|мач${W} (?:беше |бе |е )?прекратен${W}|изоставен${W} мач|напусна${W} терена|отказа${W} да (?:излез|продълж)${W}|повтор${W} (?:на )?(?:дузп${W}|изпълнени${W})|дузп${W} (?:беше |бе |е )?повтор${W}|две изпълнения`),
  // disputes that count only together with a referee/VAR word
  dispStrong:rx(`скандал${W}|протест${W}|открадн${W}|открадна${W}|кражб${W}|обир${W}|грабеж${W}|отворено писмо|бойкот${W}|официална позиция`),
  dispWeak:  rx(`грешк${W}|сгреш${W}|спорн${W}|възмут${W}|гняв${W}|ярост${W}|недовол${W}|обвин${W}|жалб${W}|абсурд${W}|позор${W}|безобраз${W}|освирк${W}|подсвирк${W}|натиск${W}|бесен${W}|бесни${W}|критик${W}|критикува${W}|гаф${W}|оплак${W}|изригна${W}|избухна${W}`),
  // player / manager / club stories: kept only with a direct refereeing word
  // a penalty taken, scored, saved or missed is a player's action, not a refereeing decision
  penExec:   rx(`спаси${W}|спасен${W}|изпусна${W}|изпуснат${W}|пропусна${W}|пропуснат${W}|вкара${W}|реализира${W}|превърна${W}|бележи${W}|удови${W}|от бялата точка|(?:от|с) дузпа` +
    // who takes the penalties, a penalty "taken", and penalty shootouts
    `|изпълнява${W} (?:\\p{L}+ )?дузп${W}|изпълнен${W} дузп${W}|(?:след|при|на|чрез|с) (?:изпълнени${W} на )?дузпи(?:те)?${E}|сери${W} (?:от )?дузпи|драма с дузпи`),
  live:      rx(`на живо|live${E}|минута по минута|текстово предаване`),
  personal:  rx(`смен${W} (?:на )?треньор${W}|треньор${W} (?:е |беше )?сменен${W}|трансфер${W}|договор${W}|подписа${W}|привлече${W}|привлича${W}|напуска${W}|напусна${E}|раздел${W} се|освобод${W}|нов${W} треньор${W}|треньорск${W} пост${W}|наставник${W} на|назначен${W} за треньор${W}|уволн${W}|оставк${W}|контузи${W}|травм${W}|операци${W}|възстановява${W}|лекар${W}|интервю${W}|рожден${W} ден|сватб${W}|семейств${W}|съпруг${W}|бебе${E}|заплат${W}|собственик${W}|акционер${W}|бюджет${W}|спонсор${W}|лиценз${W}|стадион${W} (?:ще|се строи|ремонт)|национал${W}|повикан${W}|лагер${W}|подготовк${W}|контрол${W}|приятелск${W}|юноша${E}|юноши${E}|академия${W}|отдаде почит|почина|скърб${W}|наследник${W}|капитан${W} на`),
  foot:      rx(`футбол${W}|мач${W}|efbet|ефбет|лига${W}|гол${E}|гола${E}|голът|голове${W}|голов${W}|отбор${W}|кръг${W}|стадион${W}|треньор${W}|наставник${W}|футболист${W}|играч${W}|пфк|фк${E}|бфс|първенств${W}|шампионат${W}|полувреме${W}|двубо${W}|дерби${W}|терен${W}`),
  league1:   rx(`efbet\\s*(?:лига|league|liga)|ефбет\\s*лига|първа(?:та)? (?:професионална )?(?:футболна )?лига|първ${W} ниво|елита${E}|а група|а-група`),
  league2:   rx(`втора(?:та)? (?:професионална )?(?:футболна )?лига|втор${W} ешелон|втор${W} дивизи${W}|mrbit|мр\\.?\\s?бит|б група|б-група`),
  league3:   rx(`трета(?:та)? (?:аматьорска )?(?:футболна )?лига|трет${W} ешелон|трет${W} дивизи${W}|аматьорск${W} (?:футболн${W} )?лига|(?:група |зона )?[„"«]?(?:югозапад|югоизток|северозапад|североизток)${W}`),
  cup:       rx(`купа(?:та)? на българия|суперкупа(?:та)?(?: на българия)?`),
  bgOrg:     rx(`бфс${E}|български(?:я)? футболен съюз|бпфл${E}|професионалн${W} футболн${W} лига`),
  euro:      rx(`квалификаци${W}`),   // qualifiers of an unknown competition
  // Russian football: "ЦСКА" next to Краснодар or Зенит is CSKA Moscow, not the Bulgarian club
  ruFoot:    new RegExp('(?<![\\p{L}])(?:(?:ЦСКА|Спартак|Локомотив|Динамо|Торпедо)\\s*[(,]?\\s*(?:Москва|М)(?![\\p{L}])|Зенит|Краснодар|Ростов|Ахмат|Оренбург|Химки|' +
    'Крил(?:ия|я) Советов|РПЛ|руск(?:ата|ия|ото)? (?:висша лига|премиер лига|премиър лига|първенство|шампионат|футбол))(?![\\p{L}])', 'u'),
  foreign:   rx(`англи${W}|англичан${W}|испан${W}|итали${W}|герман${W}|франц${W}|френск${W}|португал${W}|холанд${W}|нидерланд${W}|турск${W}|турци${W}|гърц${W}|гръцк${W}|румън${W}|сръбск${W}|сърби${W}|хърват${W}|руск${W}|русия|украин${W}|украйн${W}|шотланд${W}|белги${W}|саудит${W}|млс${E}|mls${E}|бразил${W}|аржентин${W}|мексик${W}|фифа${E}|fifa${E}|уефа${E}|uefa${E}|москва|истанбул|атина|солун|букурещ|белград|загреб|маями|кипър${W}|кипърск${W}|израел${W}|полск${W}|полша|чехи${W}|чешк${W}|австри${W}|швейцар${W}|унгар${W}|европейск${W}`),
  otherSport:rx(`баскетбол${W}|волейбол${W}|хандбал${W}|футзал${W}|плаж${W} футбол${W}|мини-?футбол${W}|хокей${W}|тенис${W}|бокс${W}|mma${E}|формула 1|ръгби|водна топка|` +
    `карате|джудо|таекуондо|кикбокс${W}|шахмат${W}|гимнасти${W}|плуван${W}|колоезд${W}|биатлон${W}|бадминтон|сумо${E}|вдигане на тежести|кану-каяк|гребан${W}|фехтов${W}|лека атлетика`),
  // the other countries, their people and their football (the big ones are in "foreign"): a headline about Denmark, Japan or
  // Wales is not Bulgarian football, whichever Bulgarian site wrote it
  foreignMore: rx(`дания${E}|датск${W}|датчан${W}|норвеги${W}|норвежк${W}|норвежец${W}|норвежц${W}|швеци${W}|шведск${W}|финланди${W}|финландск${W}|финландец${W}|финландц${W}|` +
    `исланди${W}|исландск${W}|исландец${W}|исландц${W}|ирланди${W}|ирландск${W}|ирландец${W}|ирландц${W}|уелс${W}|албани${W}|албанск${W}|албанец${W}|албанц${W}|сан марино|` +
    `андор${W}|малта${E}|малтийск${W}|люксембург${W}|лихтенщайн${W}|гибралтар${W}|фарьорск${W}|естони${W}|естонск${W}|латви${W}|латвийск${W}|литва${E}|литовск${W}|` +
    `беларус${W}|молдов${W}|грузия${E}|грузинск${W}|армени${W}|арменск${W}|азербайджан${W}|казахстан${W}|словаки${W}|словашк${W}|словени${W}|словенск${W}|босн${W}|` +
    `херцеговин${W}|черна гора|черногор${W}|северна македония|косов${W}|япони${W}|японск${W}|японец${W}|японц${W}|корея${E}|корейск${W}|китай${W}|инди(?:я|йск)${W}|` +
    `иран${E}|иранск${W}|ирак${E}|иракск${W}|катар${W}|оае${E}|емирств${W}|сащ${E}|американ${W}|америка${E}|канад${W}|австрали${W}|нова зеландия|ямайк${W}|` +
    `мароко|марокан${W}|египет${W}|египетск${W}|нигери${W}|сенегал${W}|алжир${W}|тунис${W}|камерун${W}|кот д.ивоар|бряг на слоновата кост|уругва${W}|колумби${W}|` +
    `еквадор${W}|парагва${W}|венецуел${W}|боливи${W}|копа либертадорес|либертадорес`),
  // Bulgaria itself: the national team, "българин", "трикольор" — a foreign country next to it is Bulgaria's match
  bgNat:     rx(`българ${W}|трикольор${W}`),
  // not football at all, whatever town or club name it has ("кражба на златни накити в Кюстендил")
  crime:     rx(`накити|наркоти${W}|дрога${E}|убийств${W}|убит${W}|изнасил${W}|катастроф${W}|кражб${W} на (?!точк|гол|победа|мач)`),
  court:     rx(`прокурат${W}|съд${E}|съда${E}|съдът|подсъдим${W}|обвиняем${W}|присъд${W}|осъд${W}|дело${E}|делото|адвокат${W}|районн${W} съд|градск${W} съд|апелатив${W}|мярка за неотклонение`),
  video:     rx(`видео${W}|video${E}|клип${W}|кадри${E}|вижте${E}|гледайте`),
  // a Bulgarian referee without a name: "български съдия", "наш рефер", "съдия №1 у нас", "варненски съдия", "българинът"
  bgRef:     rx(`(?:българск|наш|варненск|пловдивск|софийск|бургаск|русенск|старозагорск|търновск|великотърновск)${W} (?:съди|рефер|арбит)${W}|` +
    `(?:съди|рефер)${W} (?:№ ?|номер )(?:1|едно) (?:у нас|на българия|в българия)|българин(?:ът)?${E}|великотърновец${E}`),
};

// A club's name also names other clubs of other towns ("Пирин" (Рз) is Пирин Разлог, "Септември (Симитли)", "Левски Лом"):
// a club's name followed by another town, in brackets or not, is not that club. OWN_TOWN: each club's own town and its short forms
export const OWN_TOWN = { cska2: 'София|Сф', ludo2: 'Разград|Рз', botev2: 'Пловдив|Пд', levski: 'София|Сф', cska: 'София|Сф', cska48: 'София|Сф', ludo: 'Разград|Рз', chm: 'Варна|Вн', lokpd: 'Пловдив|Пд', loksf: 'София|Сф',
  botpd: 'Пловдив|Пд', botvr: 'Враца|Вр', slavia: 'София|Сф', arda: 'Кърджали|Кж', septemvri: 'София|Сф', spartakvn: 'Варна|Вн', dunav: 'Русе|Рс',
  beroe: 'Стара Загора|Ст\\. Загора|СЗ', dobrudzha: 'Добрич|Дб', montana: 'Монтана|Мн', fratria: 'Бенковски|Варна|Вн', yantra: 'Габрово|Гб', vihren: 'Сандански',
  etar: 'Велико Търново|В\\. Търново|ВТ', hebar: 'Пазарджик|Пз', maritsa: 'Пловдив|Пд', pirin: 'Благоевград|Бл', litex: 'Ловеч|Лч', sportist: 'Своге',
  chernomorets: 'Бургас|Бс', rilski: 'Самоков', nesebar: 'Несебър', neftochimic: 'Бургас|Бс', belasitsa: 'Петрич', minyor: 'Перник|Пк', sevlievo: 'Севлиево',
  marek: 'Дупница', strumska: 'Радомир', vitosha: 'Бистрица', slivnishki: 'Сливница', spartakpl: 'Плевен', lokgo: 'Горна Оряховица|Г\\. Оряховица|ГО',
  pirinrz: 'Разлог|Рз', piringd: 'Гоце Делчев|Г\\. Делчев|ГД', septsim: 'Симитли', botih: 'Ихтиман', balkan: 'Ботевград', bansko: 'Банско',
  etropole: 'Етрополе', kyustendil: 'Кюстендил', kostinbrod: 'Костинброд', oborishte: 'Панагюрище' };
const TOWNS = '(?:Стара|Нова|Горна|Долна|Велико|Генерал|Полски|Бобов|Елин|Червен|Сапарева|Нови|Гоце)\\s+\\p{L}+|София|Пловдив|Варна|Бургас|Русе|Плевен|Сливен|' +
  'Добрич|Шумен|Перник|Хасково|Ямбол|Пазарджик|Благоевград|Враца|Габрово|Асеновград|Видин|Казанлък|Кюстендил|Кърджали|Монтана|Димитровград|Търговище|Ловеч|' +
  'Силистра|Разград|Дупница|Смолян|Петрич|Самоков|Сандански|Лом|Карлово|Севлиево|Велинград|Айтос|Троян|Свищов|Ботевград|Харманли|Карнобат|Свиленград|' +
  'Панагюрище|Чирпан|Попово|Раднево|Козлодуй|Поморие|Несебър|Балчик|Разлог|Банско|Симитли|Тервел|Мездра|Ихтиман|Костинброд|Етрополе|Своге|Радомир|Бяла|' +
  'Павликени|Луковит|Кнежа|Оряхово|Каварна|Девня|Провадия|Созопол|Царево|Средец|Елхово|Първомай|Раковски|Пещера|Чепеларе|Рудозем|Мадан|Девин|Златоград|' +
  'Момчилград|Крумовград|Сливница|Божурище|Брезник|Кочериново|Якоруда|Сопот|Белово|Берковица|Белоградчик|Бистрица|Милево|Главиница|Дулово|Исперих|Кубрат|' +
  'Сф|Пд|Вн|Вр|Рз|Бл|ГД|ГО|ВТ|Бс|Рс|Кж|СЗ|Ям|Хс|Сл|Шм|Пз|Пк|Дб|Лч|Мн|Вд|Гб';
const TOWN_NOT = k => { const own = OWN_TOWN[k] ? `(?:${OWN_TOWN[k]})` : '(?!)';
  return `(?!["“”»']?\\s*\\(\\s*(?!${own}\\s*\\))(?!\\p{Lu}{3,}\\s*\\))(?![Вв]идео|[Сс]нимки|[Гг]алерия|[Оо]бновена|[Дд]опълнена)\\p{Lu}[^()]{0,23}\\))` +
    `(?!["“”»']?\\s+(?!${own}(?![\\p{L}]))(?:${TOWNS})(?![\\p{L}]))`; };
// Bulgarian clubs (for grouping articles about the same match): [key, division, display name, pattern]
// (a club named with its town may have the closing quotes between: „Локомотив“ (Пловдив))
const Q_ = '["“”»\']?\\s*';
export const CLUBS = [
  ['levski','d1','Левски','(?<!Васил\\s)(?<!В\\.\\s?)Левски'], ['cska','d1','ЦСКА София','ЦСКА(?!\\s*[-–—]?\\s*1948|\\s*(?:II|2(?!\\d|\\s*[:–—-]\\s*\\d|[\\s.,]\\d)|Москва))'], ['cska48','d1','ЦСКА 1948','ЦСКА\\s*[-–—]?\\s*1948'],
  ['ludo','d1','Лудогорец','Лудогорец(?!\\s*(?:II|III|2(?!\\d|\\s*[:–—-]\\s*\\d|[\\s.,]\\d)|3(?!\\d|\\s*[:–—-]\\s*\\d|[\\s.,]\\d)))'], ['chm','d1','Черно море','Черно море(?!\\s*(?:II|2(?!\\d|\\s*[:–—-]\\s*\\d|[\\s.,]\\d)))'],
  ['lokpd','d1','Локомотив Пловдив',`Локо(?:мотив)?${Q_}\\(?(?:Пловдив|Пд)\\)?`],
  ['loksf','d1','Локомотив София',`Локо(?:мотив)?${Q_}\\(?(?:София|Сф)\\)?`],
  ['botpd','d1','Ботев Пловдив',`Ботев${Q_}\\(?(?:Пловдив|Пд)\\)?(?!\\s*(?:II|2(?!\\d|\\s*[:–—-]\\s*\\d|[\\s.,]\\d)))`], ['botvr','d1','Ботев Враца',`Ботев${Q_}\\(?(?:Враца|Вр)\\)?`],
  ['slavia','d1','Славия','Славия(?!\\s*Прага)'], ['arda','d1','Арда','Арда(?!\\s+(?:Туран|Гюлер))'], ['septemvri','d1','Септември'],
  ['spartakvn','d1','Спартак Варна',`Спартак${Q_}\\(?(?:Варна|Вн)\\)?`], ['dunav','d1','Дунав'],
  ['beroe','d2','Берое'], ['dobrudzha','d2','Добруджа'], ['montana','d2','Монтана'], ['fratria','d2','Фратрия'],
  ['yantra','d2','Янтра'], ['vihren','d2','Вихрен'], ['etar','d2','Етър'], ['hebar','d2','Хебър'],
  ['pirin','d2','Пирин','Пирин(?!\\s*1941)(?:\\s*\\(?(?:Благоевград|Бл)\\)?)?'], ['sportist','d2','Спортист',`(?<!Рилски\\s)Спортист(?:${Q_}\\(?Своге\\)?)?`], ['chernomorets','d2','Черноморец','Черноморец(?:\\s*1919)?'],
  ['rilski','d2','Рилски спортист','Рилски\\s+[Сс]портист'], ['nesebar','d2','Несебър'], ['marek','d2','Марек'],
  ['spartakpl','d2','Спартак Плевен',`Спартак${Q_}\\(?Плевен\\)?`],
  ['lokgo','d2','Локомотив ГО',`Локомотив${Q_}\\(?(?:Горна Оряховица|ГО|Г\\. Оряховица)\\)?`],
  ['cska2','d2','ЦСКА II','ЦСКА\\s*(?:II|2(?!\\d|\\s*[:–—-]\\s*\\d|[\\s.,]\\d))'], ['ludo2','d2','Лудогорец II','Лудогорец\\s*(?:II|2(?!\\d|\\s*[:–—-]\\s*\\d|[\\s.,]\\d))'],
  ['botev2','d2','Ботев II','Ботев\\s*\\(?(?:Пловдив|Пд)?\\)?\\s*(?:II|2(?!\\d|\\s*[:–—-]\\s*\\d|[\\s.,]\\d))'],
  // the Third League (South-West and the others)
  ['belasitsa','d3','Беласица'], ['minyor','d3','Миньор'], ['strumska','d3','Струмска слава'], ['vitosha','d3','Витоша'], ['slivnishki','d3','Сливнишки герой'],
  ['litex','d3','Литекс'], ['sevlievo','d3','Севлиево'], ['neftochimic','d3','Нефтохимик'], ['maritsa','d3','Марица'],
  ['pirinrz','d3','Пирин Разлог',`Пирин(?:\\s*1941)?${Q_}\\(?(?:Разлог|Рз)\\)?|Пирин\\s*1941`], ['piringd','d3','Пирин Гоце Делчев',`Пирин${Q_}\\(?(?:Гоце Делчев|Г\\.\\s?Делчев|ГД)\\)?`],
  ['septsim','d3','Септември Симитли',`Септември${Q_}\\(?Симитли\\)?`], ['botih','d3','Ботев Ихтиман',`Ботев(?:\\s*1937)?${Q_}\\(?Ихтиман\\)?|Ботев\\s*1937`],
  ['balkan','d3','Балкан Ботевград','Балкан(?:\\s*1929)?'], ['bansko','d3','Банско','Банско(?:\\s+тийм)?'], ['etropole','d3','Етрополе'], ['kyustendil','d3','Кюстендил'],
  ['kostinbrod','d3','Костинброд','(?:ОФК\\s+)?Костинброд(?:\\s*2012)?'], ['oborishte','d3','Оборище'],
].map(([k, div, label, pat]) => ({ k, div, label, re: new RegExp(CS([pat || label]).source + TOWN_NOT(k), 'u') }));

// A club's name in a headline that is not about the club, blanked out before any club is looked for (teamText):
//  · a referee's town: "Съдии от Монтана и Враца ще ръководят мача на „Бдин“ с „Етър II“", "Иван Иванов (Монтана)" in a
//    referee story — not "рефера от Лудогорец – ЦСКА" (a match)
//  · a club someone used to play for or came from: "бивш нападател на Лудогорец", "Кадър на Лудогорец и Пирин е главен арбитър"
//  · and a club's reserve team written as "дубъла на Левски" becomes "Левски II"
const NAMEW = '["„“«]?\\p{Lu}[\\p{L}\\-]*(?:\\s+\\p{Lu}[\\p{L}\\-]*)?["“”»]?';
const NAMES = NAMEW + '(?:\\s*(?:,|и)\\s*' + NAMEW + ')*';
const REFW = '(?:[Сс]ъди(?:я|ята|и|ите|йка|йки|йката|йките)|[Рр]ефер(?:и|а|ът|ите)?|[Аа]рбит(?:ър|ъра|ърът|ри|рите)|[Бб]ригад(?:а|ата|и)|[Лл]айнсмен\\p{L}*|[Аа]систент\\p{L}*|[Нн]аблюдател\\p{L}*|[Дд]елегат\\p{L}*|ВАР|VAR)(?![\\p{L}])';
const RX_REF_FROM = new RegExp(`(${REFW}(?:\\s+\\p{Ll}+){0,2}\\s+от\\s+)(${NAMES})(?![\\p{L}\\-])(?!\\s*[-–—]\\s*["„“«]?\\p{Lu})`, 'gu');
const RX_EX_CLUB = new RegExp(`((?:[Бб]ивш\\p{L}*|[Ее]кс-?\\p{L}*|[Кк]адър|[Кк]адри|[Вв]ъзпитани\\p{L}*|[Пп]родукт\\p{L}*)(?:\\s+\\p{Ll}+){0,2}\\s+(?:на|от)\\s+)(${NAMES})(?![\\p{L}\\-])`, 'gu');
// the site's name some outlets add to the headline: " - TribunaPlovdiv.bg: Спортни новини, Локомотив Пловдив, Ботев Пловдив", "ᐉ Новини от Fakti.bg"
const RX_SITE_TAIL = /\s+(?:[-–|]\s+(?:[\p{L}\d-]+\.)+(?:bg|com|net|eu|info|org)(?![\p{L}])|ᐉ\s)[\s\S]*$/u;
const RX_REFWORD = new RegExp(REFW, 'u');
const RX_NAME_TOWN = /(\p{Lu}\p{Ll}+\s+\p{Lu}\p{Ll}+\s*\()(Монтана|Севлиево|Несебър|Етрополе|Кюстендил|Костинброд|Банско|Добрич)(\))/gu;
const RX_DUBAL = /((?:[Дд]убъл(?:а|ът)?|[Вв]тори(?:я|ят)?\s+отбор)\s+на\s+)(["„“«]?)(\p{Lu}\p{L}*(?:\s+\p{Lu}\p{L}*)?(?:\s*[-–]?\s*\d{4})?)(["“”»]?)/gu;
const CLUB_FIRST = new Set(CLUBS.map(c => c.label.split(' ')[0]));        // "дубъла на Ботев": the first word of a club's name is enough
const blank = x => ' '.repeat(x.length);
const TEAM_TEXT = new Map();
export function teamText(t){
  t = String(t || '');
  let s = TEAM_TEXT.get(t);
  if (s !== undefined) return s;
  s = t.replace(RX_SITE_TAIL, '').replace(RX_DUBAL, (m, a, q1, n, q2) => CLUBS.some(c => c.re.test(n)) || CLUB_FIRST.has(n.split(/\s/)[0]) ? `${a}${q1}${n} II${q2}` : m)
    .replace(RX_REF_FROM, (m, a, b) => a + blank(b)).replace(RX_EX_CLUB, (m, a, b) => a + blank(b));
  if (RX_REFWORD.test(s)) s = s.replace(RX_NAME_TOWN, (m, a, b, c) => a + blank(b) + c);
  if (TEAM_TEXT.size > 20000) TEAM_TEXT.clear();
  TEAM_TEXT.set(t, s);
  return s;
}
// a reserve team ("Левски II", and "дубъла на Левски", which teamText writes so) is not the club: ЦСКА II, Лудогорец II and
// Ботев II have keys of their own; the others are left out
const RX_RESERVE_AFTER = /^\s*\(?(?:III|II|2|3)\)?(?![\p{L}\p{N}:\-–])(?!\s*[-–:]\s*\d)(?![.,]?\s?\d)/u;
const reserveOnly = (c, t) => { let any = false;
  for (const m of t.matchAll(new RegExp(c.re.source, 'gu'))) { if (!RX_RESERVE_AFTER.test(t.slice(m.index + m[0].length))) return false; any = true; }
  return any; };
// the only club named is a former one ("бивш нападател на Лудогорец"; a reserve team, "дубъла на Левски", is not this)
const exClubOnly = t => { RX_EX_CLUB.lastIndex = 0; return RX_EX_CLUB.test(t) && !CLUBS.some(c => c.re.test(teamText(t))); };
export const clubsIn = t => { t = teamText(t); return CLUBS.filter(c => c.re.test(t) && !reserveOnly(c, t)).map(c => c.k); };
// "Съдия" is also a judge: a headline about a court, the judiciary or an investigation, with nothing about football in it, is
// not about referees ("екипажът на „Челси 3“ е разпитан пред съдия", "Висшия съдебен съвет от квотата на съдиите в Монтана")
export const COURT = new RegExp(B + `(?:пред съди${W}|разпит${W}|съда|съдът|съдилищ${W}|съдебн${W}|прокур${W}|делото|присъд${W}|осъд${W}|обвиняем${W}|` +
  `подсъдим${W}|адвокат${W}|магистрат${W}|всс|вкс|вас|еспч|конституционн${W} съд${W}|арбитражн${W} съд${W}|спортни${W} арбитраж|квотата на съдиите|` +
  `избирателна активност|екипаж${W}|кораб${W})${E}`, 'iu');
export const FOOTBALL = new RegExp(B + `(?:мач${W}|футбол${W}|гол(?:а|ът|ове|овете)?${E}|дузп${W}|картон${W}|вар${E}|var${E}|засад${W}|лига(?:та)?${E}|бфс${E}|уефа${E}|фифа${E}|` +
  `рефер${W}|арбитър${W}|арбитри${W}|свир${W}|наряд${W}|стадион${W}|треньор${W}|футболист${W}|играч${W}|фенове${W}|агитк${W}|дерби${W})`, 'iu');
// a surname alone is the referee, but not after another first name in mid-sentence ("Десетки изпратиха Константин Тренчев":
// a politician, not the referee Станимир Тренчев; "Съдията Тренчев" at the start of the headline is the referee)
const reEsc = n => n.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const REFNAMES = CS(REFEREES.map(reEsc).concat(REF_SURNAMES.map(n => '(?<!(?<![.!?:"„“«(]\\s|^)\\p{Lu}\\p{Ll}+\\s)' + reEsc(n))));

// World section: the five big leagues, the three European cups and national teams
// (league names are case-insensitive, club names case-sensitive)
export const WORLD = [
  { k: 'eng', lg: rx(`висш${W} лига${W}|премиър лийг${W}|английск${W} (?:първенство|елит|висша)${W}|премиършип|pgmol|олд трафорд|анфийлд|етихад|стамфорд бридж`),
    cl: CS(['Ливърпул', 'Манчестър(?: Юнайтед| Сити)?', 'Арсенал', 'Челси', 'Тотнъм', 'Нюкасъл', 'Астън Вила', 'Уест Хям', 'Евертън', 'Брайтън',
      'Нотингам(?: Форест)?', 'Кристъл Палас', 'Фулъм', 'Брентфорд', 'Борнемут', 'Борнмът', 'Лийдс', 'Съндърланд', 'Ковънтри', 'Хъл Сити', 'Ипсуич',
      'Майкъл Оливър', 'Антъни Тейлър', 'Хауърд Уеб']) },
  { k: 'esp', lg: rx(`ла лига${W}|примера дивисион|испанск${W} първенство${W}|испанск${W} съди${W}|негрейра|бернабеу|камп ноу|метрополитано`),
    cl: CS(['Реал Мадрид', 'Реал', 'Барселона', 'Барса', 'Атлетико(?: Мадрид)?', 'Севиля', 'Виляреал', 'Бетис', 'Валенсия', 'Атлетик Билбао',
      'Реал Сосиедад', 'Осасуна', 'Хетафе', 'Селта', 'Еспаньол', 'Райо Валекано', 'Жирона']) },
  { k: 'ita', lg: rx(`серия а${E}|серие а${E}|калчо|италианск${W} първенство${W}|сан сиро`),
    cl: CS(['Ювентус', 'Милан', 'Интер(?! Маями)', 'Наполи', 'Рома', 'Лацио', 'Аталанта', 'Фиорентина', 'Болоня', 'Торино', 'Дженоа', 'Удинезе']) },
  { k: 'ger', lg: rx(`бундеслига${W}|германск${W} първенство${W}|алианц арена|сигнал идуна`),
    cl: CS(['Байерн(?: Мюнхен)?', 'Борусия(?: Дортмунд| Мьонхенгладбах)?', 'Дортмунд', 'Лайпциг', 'Байер Леверкузен', 'Леверкузен', 'Айнтрахт', 'Щутгарт',
      'Волфсбург', 'Фрайбург', 'Хофенхайм', 'Вердер(?: Бремен)?', 'Унион Берлин', 'Шалке', 'Хамбургер']) },
  { k: 'fra', lg: rx(`лига 1${E}|френск${W} първенство${W}|лига едно`), cl: CS(['ПСЖ', 'Пари Сен Жермен', 'Марсилия', 'Лион', 'Монако', 'Лил', 'Ланс', 'Ница']) },
  { k: 'ucl', lg: rx(`шампионска${W} лига${W}|лига${W} на шампионите|champions league`), cl: null },
  { k: 'uel', lg: rx(`лига(?:та)? европа|europa league`), cl: null },
  { k: 'uecl', lg: rx(`лига(?:та)? на конференциите|конферентна${W} лига|conference league`), cl: null },
  { k: 'nat', lg: rx(`национал${W} отбор${W}|национали(?:те)?${E}|националн${W} (?:тим|селекци)${W}|трикольор${W}|световн${W} първенств${W}|(?:сп|еп) 20\\d\\d|мондиал${W}|` +
      `евро 20\\d\\d|европейск${W} първенств${W}|лига(?:та)? на нациите|световн${W} квалификаци${W}|квалификаци${W} за (?:световно|мондиал|евро|европейско)${W}|` +
      `копа америка|купа(?:та)? на африканските нации`), cl: null },
];
const TOP5 = ['eng', 'esp', 'ita', 'ger', 'fra'];
// Czech and Slovak football, by the town written with a capital ("Славия Прага"; "на прага на" is Bulgarian for "on the verge of")
const FOREIGN_CS = CS(['Прага', 'Пилзен', 'Острава', 'Братислава']);
// foreign football by its names (written with a capital): clubs outside the five big leagues, and players, coaches and
// referees that only foreign football has ("Ямал", "Анчелоти": Bulgarian sites write about them every day)
const FOREIGN_NAMES = CS(['Порто', 'Бенфика', 'Брага', 'Спортинг \\(?Лисабон\\)?', 'Аякс', 'ПСВ', 'Фейенорд', 'Селтик', 'Рейнджърс', 'Галатасарай', 'Фенербахче',
  'Бешикташ', 'Трабзонспор', 'Олимпиакос', 'Панатинайкос', 'ПАОК', 'АЕК', 'Хайдук', 'Динамо Загреб', 'Цървена звезда', 'ФКСБ', 'Стяуа', 'ЧФР Клуж', 'Шахтьор',
  'Динамо Киев', 'Ред Бул', 'Залцбург', 'Брюж', 'Андерлехт', 'Генк', 'Копенхаген', 'Малмьо', 'Молде', 'Буде[ /-]Глимт', 'Легия', 'Лех Познан', 'Ракув',
  'Ференцварош', 'Маккаби', 'Апоел', 'Омония', 'Ягелония', 'Пафос', 'Шериф', 'Карабах', 'Тенерифе', 'Реал Сарагоса', 'Реал Хаен', 'Ал[ -]Насър', 'Ал[ -]Хилал',
  'Ал[ -]Ахли', 'Ал[ -]Итихад', 'Интер Маями',
  'Ямал', 'Анчелоти', 'Рафиня', 'Мбапе', 'Меси', 'Роналдо', 'Холанд', 'Винисиус', 'Белингам', 'Левандовски', 'Гуардиола', 'Моуриньо', 'Клоп', 'Артета',
  'Симеоне', 'Неймар', 'Салах', 'Кейн', 'Модрич', 'Педри', 'Гави', 'Араухо', 'Кубарси', 'Лукаку', 'Лаутаро', 'Дибала', 'Де Брюйне', 'Палмър', 'Мареска',
  'Луис Енрике', 'Конте', 'Алегри', 'Индзаги', 'Тухел', 'Постекоглу', 'Тен Хаг', 'Аморим', 'Амурим', 'Дембеле', 'Кварацхелия', 'Осимен', 'Ван Дайк', 'Куртоа',
  'Вирц', 'Мусиала', 'Гьокереш', '[ШЧ]аби Алонсо', 'Флик', 'Слот', 'Марчиняк', 'Орсато', 'Турпен', 'Летексие', 'Пике', 'де Мигел', 'Ромарио',
  'Зидан', 'Де ла Фуенте', 'Садио Мане', 'Хойберг', 'Еспозито', 'Кристиано'].map(n => n + '\\p{L}{0,3}'));
// a foreign league's tiers are not Bulgaria's ("в испанската трета дивизия" is not Трета лига)
const FOREIGN_TIER = new RegExp(B + '(?:испан|италиан|англ|герман|франц|португал|холанд|турск|гръцк|румън|сръбск|руск|хърват|кипърск|полск|чешк)\\p{L}* ' +
  '(?:(?:трет|втор|първ)\\p{L}* (?:дивизи|лига|ниво)|(?:шест|пет|четвърт)\\p{L}* (?:дивизи|ниво))\\p{L}*', 'giu');
const isForeign = s => RX.foreign.test(s) || RX.foreignMore.test(s) || FOREIGN_CS.test(s) || FOREIGN_NAMES.test(s);
// "Обявиха съдията за мача с Исландия": in a Bulgarian paper, "the match with <country>" is Bulgaria's own match (World,
// national teams), as long as nothing else in the headline is foreign ("Ирландия загуби срещу Исландия" is not)
const VS_COUNTRY = new RegExp(B + '(?:мач|двубо|срещ|контрол|гостуван|реванш|дуел|сблъсък)\\p{L}* (?:с|със|срещу|против) (?:' +
  RX.foreign.source + '|' + RX.foreignMore.source + ')', 'giu');
// the referee's nationality is not whose match it is ("Испанец ще свири мача с Исландия", "Съдията на мача срещу Испания е италианец")
const CTRY = '(?:' + RX.foreign.source + '|' + RX.foreignMore.source + ')';
const REF_NAT = new RegExp(CTRY + '(?: \\p{L}+)? (?:ще )?(?:съди|рефер|арбит|бригад|свир|ръковод)\\p{L}*|' +
  B + '(?:съди|рефер|арбит|бригад)\\p{L}*(?: \\p{L}+){0,5} (?:е|са|ще бъде|ще са) ' + CTRY, 'giu');
const vsBulgaria = title => { VS_COUNTRY.lastIndex = 0; if (!VS_COUNTRY.test(title)) return false;
  const rest = title.replace(VS_COUNTRY, ' ').replace(/\s+/g, ' ').replace(REF_NAT, ' '); return !isForeign(rest) && !RX.ruFoot.test(rest); };
const WGT = { red: 3, penalty: 3, offside: 2, var: 3, foul: 2, committee: 2, discipline: 2, fights: 3, dispute: 3 };
const DIRECT = ['red', 'penalty', 'offside', 'var', 'foul'];       // decisions a referee makes on the pitch

// "фаул" is also a free kick: a goal from a free kick is not a refereeing story
const FREE_KICK = new RegExp(B + '(?:(?:директно |пряко )?(?:от|с|чрез) фаул' + W + '|пряк' + W + ' фаул' + W + '|изпълн' + W + ' (?:на )?фаул' + W +
  '|(?:страхотн|красив|майсторск|перфектн|фантастичн|невероятн|чудесн|брилянтн|прекрасн)' + W + ' фаул' + W + '|вкара' + W + ' (?:\\p{L}+ )?фаул' + W + ')', 'giu');

// Is this headline (and description) about refereeing? Returns the classification, or null to leave it out.
// a headline about an earlier season: it names a season (2023/2024, 2024/25, 2024-2025) that ended before this one
export function pastSeason(title){
  const now = new Date(), cur = now.getUTCMonth() >= 6 ? now.getUTCFullYear() : now.getUTCFullYear() - 1;   // (a season starts in July)
  for (const m of String(title).matchAll(/(?<!\d)(20\d\d)\s*[\/–-]\s*(?:20)?(\d\d)(?!\d)/g)) {
    const a = +m[1], b = 2000 + +m[2];
    if (b === a + 1 && a < cur) return true;
  }
  return false;
}
export function analyze(title, desc, q) {
  title = String(title).replace(FREE_KICK, ' '); desc = String(desc || '').replace(FREE_KICK, ' ');
  const t = title + ' \n ' + (desc || ''), tl = t.replace(FOREIGN_TIER, ' ');
  const L1 = RX.league1.test(tl), L2 = RX.league2.test(tl), L3 = RX.league3.test(tl), CUP = RX.cup.test(tl);
  const anyLeague = L1 || L2 || L3 || CUP;
  if (pastSeason(title)) return null;                                          // „…ranking for the Serie A 2023/2024“: an old season's story
  if (RX.otherSport.test(t) && !anyLeague) return null;                       // basketball, volleyball…
  const ru = RX.ruFoot.test(t);
  // the clubs the article is about (not a referee's town, a former club, a reserve team: see teamText), and any club name
  // at all, which still says it is Bulgarian football ("Бивш нападател на ЦСКА вече е съдия")
  const clubs = clubsIn(t).filter(k => !(ru && k === 'cska')), refName = REFNAMES.test(t);
  const named = clubs.length > 0 || CLUBS.some(c => c.re.test(t) && !(ru && c.k === 'cska'));
  const bgSignal = anyLeague || named || refName || RX.bgOrg.test(t);
  const comps = WORLD.filter(w => w.lg.test(t) || (w.cl && w.cl.test(t))).map(w => w.k);

  // the headline decides whose football it is: one about a foreign country, club or player with nothing Bulgarian in it
  // (a Bulgarian club, referee, league, the BFS, Bulgaria) is not Bulgarian news, whatever its description names
  const titleL = title.replace(FOREIGN_TIER, ' ');
  const bgTitle = RX.league1.test(titleL) || RX.league2.test(titleL) || RX.league3.test(titleL) || RX.cup.test(titleL) || clubsIn(title).length > 0 ||
    CLUBS.some(c => c.re.test(title) && !(ru && c.k === 'cska')) || REFNAMES.test(title) || RX.bgOrg.test(title) || RX.bgRef.test(title) || RX.bgNat.test(title);
  const foreignTitle = isForeign(title) || RX.ruFoot.test(title);
  if (foreignTitle && !bgTitle && vsBulgaria(title) && !comps.includes('nat')) comps.push('nat');   // Bulgaria's own match

  let scope;
  if (anyLeague && !(foreignTitle && !bgTitle)) scope = 'bg';
  // a Bulgarian club named next to a big league is a Bulgarian story; the European cups and national teams are World
  else if (comps.length) scope = (clubs.length > 0 && bgTitle && comps.every(c => TOP5.includes(c))) ? 'bg' : 'world';
  else if (foreignTitle && !bgTitle && !RX.bgNat.test(desc)) return null;    // foreign football, in a Bulgarian paper
  else if (RX.euro.test(t) && !bgTitle) return null;                         // qualifiers of some other competition
  else if ((isForeign(t) || ru) && !named && !refName && !RX.bgNat.test(t)) return null;      // other foreign football
  // "Сериозно наказание за бивш нападател на Лудогорец": a former club is the only Bulgarian thing, and the headline is about the
  // player, not a referee — he plays abroad now ("Бивш нападател на ЦСКА вече е съдия" stays)
  else if (exClubOnly(t) && !anyLeague && !refName && !RX.bgOrg.test(t) && !RX.bgNat.test(t) && !RX.referee.test(title)) return null;
  else if (bgSignal || (q && q.ctx === 'bg')) scope = 'bg';
  else return null;

  // what kind of refereeing it is about
  const cats = [];
  for (const k of ['red', 'penalty', 'offside', 'var', 'foul', 'committee', 'discipline', 'fights']) if (RX[k].test(t)) cats.push(k);
  const refHit = RX.referee.test(t) || refName;
  if (RX.dispRef.test(t) || ((RX.dispStrong.test(t) || RX.dispWeak.test(t)) && (refHit || cats.includes('var')))) cats.push('dispute');

  // 1. it must be about refereeing: a referee, a decision, a card, a sanction, an incident
  if (!refHit && !cats.length) return null;
  // 2. it must be football: "съдия" is also a court judge
  const foot = anyLeague || named || refName || RX.bgOrg.test(t) || RX.foot.test(t) || comps.length > 0 || cats.some(c => ['penalty', 'var', 'red'].includes(c));
  if (!foot) return null;
  if (RX.court.test(t) && !(refName || comps.length || cats.some(c => DIRECT.includes(c)) || RX.foot.test(title))) return null;
  if (COURT.test(title) && !FOOTBALL.test(title)) return null;
  if (RX.crime.test(title) && !RX.foot.test(title) && !RX.referee.test(title)) return null;
  // 3. player / manager / club stories (transfers, injuries, contracts, coaching changes, interviews…)
  //    only stay when the headline itself is about a referee or a decision on the pitch
  if (RX.personal.test(title) && !(RX.referee.test(title) || REFNAMES.test(title) || DIRECT.some(c => RX[c].test(title)) || RX.dispRef.test(title))) return null;
  // 4. the headline itself must be about refereeing (the description only adds detail)
  const refInTitle = RX.referee.test(title) || REFNAMES.test(title);
  const titleSignal = refInTitle || ['red', 'penalty', 'offside', 'var', 'foul', 'committee', 'discipline', 'fights', 'dispRef'].some(k => RX[k].test(title));
  if (!titleSignal) return null;
  // 5. a penalty that was only taken / saved / missed, and live match blogs, are not refereeing stories
  const disputed = refInTitle || RX.var.test(title) || RX.dispRef.test(title) || RX.dispStrong.test(title) || RX.dispWeak.test(title);
  const onlyPenalty = cats.every(c => c === 'penalty' || c === 'dispute') && RX.penalty.test(title);
  if (onlyPenalty && RX.penExec.test(title) && !disputed) return null;
  if (RX.live.test(title) && !refInTitle) return null;
  // (a Bulgarian referee's appointment abroad counts: "Българинът … ще ръководи мача в испанската трета дивизия")
  if (scope === 'world' && !(refHit || cats.some(c => DIRECT.includes(c)) || RX.bgRef.test(title))) return null;

  const divs = [];
  let hinted = false;
  // a World story about a Bulgarian club (Левски in the Europa League) or a Bulgarian referee (Гидженов in the Nations
  // League) is shown in the Bulgaria tab too: division "eur"
  if (scope === 'world' && (clubsIn(title).length || REFNAMES.test(title) || RX.bgRef.test(title))) divs.push('eur');
  if (scope === 'bg') {
    if (L1) divs.push('d1'); if (L2) divs.push('d2'); if (L3) divs.push('d3'); if (CUP) divs.push('cup');
    if (!divs.length) for (const d of new Set(clubs.map(k => CLUBS.find(c => c.k === k).div))) divs.push(d);
    if (!divs.length && q && q.div && q.ctx === 'bg') { divs.push(q.div); hinted = true; }
    if (!divs.length) divs.push('unk');
  }
  let score = 1;
  for (const c of cats) score += WGT[c] * ((c === 'dispute' ? (RX.dispRef.test(title) || RX.dispStrong.test(title)) : RX[c].test(title)) ? 2 : 1);
  if (RX.referee.test(title) || REFNAMES.test(title)) score += 2;
  if (!cats.length) cats.push('other');
  return { scope, divs, comps, cats, score, hinted, clubs, vh: RX.video.test(title) };
}

// Russian, Ukrainian, Serbian or Macedonian (Google News also gives those for Bulgarian searches): letters Bulgarian
// doesn't have, Russian words Bulgarian doesn't have ("которая", "матч", "судья"…), or a site from those countries
const NOT_BG_LETTERS = /[ыэёіїєґѓќѕџљњјђћ]/iu;
const RU_WORDS = new RegExp('(?<![\\p{L}])(?:котор(?:ый|ая|ое|ые|ого|ой|ому|ым|ых|ую)|матч(?:а|е|у|ем|и|ей|ах)?|суд(?:ья|ьи|ье|ью|ьей|ей)|арбитров|' +
  'игрок(?:а|и|ов|у)?|сборн(?:ая|ой|ую)|также|только|будет|будут|было|были|стала|чтобы|что|сегодня|очень|тренер(?:а|ы|у|ом)?|' +
  'чемпионат(?:а|е|у)?|обслуж(?:ит|ат|ивать)|из-за|его|нет|год|году)(?![\\p{L}])', 'iu');
export const notBulgarian = (title, src, link) => NOT_BG_LETTERS.test(String(title)) || RU_WORDS.test(String(title)) ||
  /\.(?:ru|ua|by|kz|rs|mk|me|ba)$/i.test(String(src || '').trim()) || /^https?:\/\/[^/]*\.(?:ru|ua|by|kz|rs|mk|me|ba)(?:[/:?#]|$)/i.test(String(link || ''));

// one feed item → an article row (or null when it isn't about refereeing / is before the season)
// q.ctx 'intl': an international outlet's article in English for the World sections (q.lang en)
export function toArticle(raw, kind, q, now = Date.now()) {
  if (q && q.ctx === 'intl') return toIntlArticle(raw, q, now);
  let title = String(raw.title || '').replace(/\s+/g, ' ').trim();
  if (!title) return null;
  let src = String(raw.source || '').trim(), link = raw.link || '';
  if (kind === 'google') {
    const i = title.lastIndexOf(' - ');
    if (i > 15) { if (!src) src = title.slice(i + 3).trim(); title = title.slice(0, i).trim(); }
  } else link = unBing(link);
  if (!src) { try { src = new URL(link).hostname.replace(/^www\./, ''); } catch { /* keep empty */ } }
  let desc = String(raw.desc || '').trim();
  // Google's description only repeats the headline and the outlet's name
  const bare = src && desc.endsWith(src) ? desc.slice(0, -src.length).trim() : desc;
  if (desc && (norm(bare).startsWith(norm(title).slice(0, 40)) || norm(title).startsWith(norm(bare)))) desc = '';
  if (desc.length > 300) desc = desc.slice(0, 297) + '…';
  if (notBulgarian(title, src, link)) return null;
  const a = analyze(title, desc, q);
  if (!a) return null;
  let d = raw.date instanceof Date ? raw.date.getTime() : NaN;
  if (!isFinite(d) || d > now + 864e5) d = now;
  if (d < Date.parse(SEASON_START + 'T00:00:00Z')) return null;
  const base = norm(title).slice(0, 90);
  if (base.length < 8) return null;
  return { aid: base + '|' + norm(src || 'unknown').slice(0, 30), title, link, descr: desc, src, published_at: new Date(d).toISOString(),
    scope: a.scope, divs: a.divs, comps: a.comps, cats: a.cats, score: a.score, hinted: a.hinted, clubs: a.clubs, vh: a.vh, lang: 'bg' };
}

function toIntlArticle(raw, q, now) {
  let title = String(raw.title || '').replace(/\s+/g, ' ').trim(), src = String(raw.source || '').trim();
  const i = title.lastIndexOf(' - ');
  if (i > 15) { if (!src) src = title.slice(i + 3).trim(); title = title.slice(0, i).trim(); }
  if (!title || !topOutlet(q.lang, raw.srcUrl, src)) return null;            // the big outlets only
  if (/[Ѐ-ӿ]/.test(title)) return null;                            // not in the edition's language
  if (!looksEnglish(title, bilingual(raw.srcUrl))) return null;              // English only (marca.com, sport.es… also write Spanish)
  let desc = String(raw.desc || '').trim();
  const bare = src && desc.endsWith(src) ? desc.slice(0, -src.length).trim() : desc;
  if (desc && (norm(bare).startsWith(norm(title).slice(0, 40)) || norm(title).startsWith(norm(bare)))) desc = '';
  if (desc.length > 300) desc = desc.slice(0, 297) + '…';
  const hint = leagueHint(raw.srcUrl);                                        // premierleague.com → "Premier League"
  const a = analyzeIntl(title, [desc, hint].filter(Boolean).join(' · '), q.lang);
  if (!a) return null;
  let d = raw.date instanceof Date ? raw.date.getTime() : NaN;
  if (!isFinite(d) || d > now + 864e5) d = now;
  if (d < Date.parse(SEASON_START + 'T00:00:00Z')) return null;
  const base = norm(title).slice(0, 90);
  if (base.length < 8) return null;
  return { aid: base + '|' + norm(src || 'unknown').slice(0, 30), title, link: raw.link || '', descr: desc, src, published_at: new Date(d).toISOString(),
    scope: a.scope, divs: a.divs, comps: a.comps, cats: a.cats, score: a.score, hinted: false, clubs: a.clubs, vh: a.vh, lang: q.lang };
}
export { analyzeIntl };

// 2-week search windows from the season start up to now, newest first
export function windows(now = Date.now(), days = 14) {
  const out = [], step = days * 864e5, from = Date.parse(SEASON_START + 'T00:00:00Z');
  for (let s = from; s <= now; s += step) out.push([s - 864e5, Math.min(s + step, now) + 2 * 864e5]);
  return out.reverse();
}
