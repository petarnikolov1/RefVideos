// sheets-sync: the match sheets (the teams' starting elevens, substitutes and coaches, and the refereeing team) of
// efbet Лига, Втора лига, the Third League's four groups and the elite youth groups U18–U15, from ebfu.net
// (БФС Електронно първенство) into public.match_sheets, one row per match of public.football_matches.
//
// Called by pg_cron every 10 minutes (sheets-setup.sql), with the key stored in the vault as football_sync_key.
// Each run:
//   * the matches from 6 hours before to 6 hours after kick-off: the clubs fill the teams in about an hour or two
//     before; until a sheet has both elevens it is read every run, then every 20 minutes (the committee can still change
//     a referee), once more at kick-off (the last check) and once after it (the final sheet); then it is left alone;
//   * the next four days' matches, for the referees (the committees name them a few days before): every 3 hours until
//     the sheet has them, then every 6 hours (an appointment can change);
//   * a match not on its day's list is looked for on the days around it (moved), and takes ebfu's date and time
//     (except efbet Лига and Втора лига, whose times come from their own sync);
//   * with what is left of the run (max sheets, about 110 seconds), this season's earlier matches without a sheet, newest first;
//   * the Third League's and the youth groups' past matches without a result: looked for on ebfu.net on their day, the days
//     around it and the five weeks after (postponed matches), each at most every 6 hours (catchUp below).
// Body also: stale: false (skip that), raw: N with labels (the day's list page itself, N characters, to see what a row holds).
// One request lists a day's matches; two read a match's sheet (choosing the match, then the sheet). Our matches are
// paired with ebfu's by league, day, time and the words of the teams' names and towns (ebfu.js, sheets.test.mjs).
// Body (JSON, all optional): { max: 32 (sheets read in a run), backfill: true, ids: ["efbet:…"] (read these only),
//   dry: false (read and show, don't save), labels: ["YYYY-MM-DD", …] (only list those days' competitions, as ebfu labels them) }.
import * as E from './ebfu.js';

const SB_URL = Deno.env.get('SUPABASE_URL') ?? '';
const SECRET = (() => { try { return JSON.parse(Deno.env.get('SUPABASE_SECRET_KEYS') ?? '{}').default; } catch { return undefined; } })();
const SB_KEY = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') || SECRET || '';
const AUTH: Record<string, string> = SB_KEY.startsWith('sb_secret_') ? { apikey: SB_KEY } : { apikey: SB_KEY, Authorization: `Bearer ${SB_KEY}` };
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36';
const MIN = 60e3, HOUR = 60 * MIN, BUDGET = 110e3;
const OURS = [...new Set(Object.values(E.LEAGUES) as string[])];

async function rest(path: string, init: RequestInit = {}) {
  const r = await fetch(`${SB_URL}/rest/v1/${path}`, { ...init, headers: { ...AUTH, 'Content-Type': 'application/json', ...(init.headers ?? {}) } });
  const text = await r.text();
  if (!r.ok) throw new Error(`${path.split('?')[0]} → ${r.status} ${text.slice(0, 200)}`);
  return text ? JSON.parse(text) : null;
}
const rpc = (fn: string, args: unknown) => rest(`rpc/${fn}`, { method: 'POST', body: JSON.stringify(args) });
const inList = (ids: string[]) => `in.(${ids.map(id => `"${String(id).replace(/"/g, '')}"`).join(',')})`;
const sleep = (ms: number) => new Promise(r => setTimeout(r, ms));
const sofiaTime = (iso: string) => new Date(iso).toLocaleTimeString('en-GB', { timeZone: 'Europe/Sofia', hour: '2-digit', minute: '2-digit', hour12: false });
const sofiaDay = (iso: string) => new Date(iso).toLocaleDateString('en-CA', { timeZone: 'Europe/Sofia' });   // YYYY-MM-DD

/* ───────────── ebfu.net ───────────── */
const form = (data: Record<string, string>) => ({ method: 'POST', redirect: 'manual' as RequestRedirect,
  headers: { 'User-Agent': UA, 'Accept-Language': 'bg-BG,bg;q=0.9', 'Content-Type': 'application/x-www-form-urlencoded' },
  body: new URLSearchParams(data), signal: AbortSignal.timeout(20000) });
async function ebfuList(day: string) {
  const r = await fetch(E.BASE, form({ curDate: day, selectDateBtn: '1' }));
  if (!r.ok) throw new Error(`ebfu.net list ${day} → HTTP ${r.status}`);
  return E.parseList(await r.text());
}
// choosing the match puts it in the PHP session; the sheet page then shows it
async function ebfuSheet(day: string, code: string) {
  const r0 = await fetch(E.BASE, form({ curDate: day, showMatchBtn: code }));
  await r0.text();
  const cookie = (r0.headers.getSetCookie?.() ?? [r0.headers.get('set-cookie') ?? '']).map(c => c.split(';')[0]).filter(Boolean).join('; ');
  if (!cookie) throw new Error('ebfu.net gave no session');
  const r = await fetch(E.BASE + 'showTeamList.php', { headers: { 'User-Agent': UA, 'Accept-Language': 'bg-BG,bg;q=0.9', Cookie: cookie }, signal: AbortSignal.timeout(20000) });
  if (!r.ok) throw new Error(`ebfu.net sheet ${code} → HTTP ${r.status}`);
  return E.parseSheet(await r.text());
}

type Match = { id: string; league: string; kickoff: string; home_name: string; away_name: string };
type Sheet = { match_id: string; found: boolean; complete: boolean; fetched_at: string | null; tries: number; officials?: any[]; home?: any; away?: any };

// is it time to read this match's sheet again? (ebfu.js)
const due = (m: Match, s: Sheet | undefined, now: number) => E.due(m, s, now);
// our fixtures of these leagues come from other sites; ebfu.net's date and time are the BFU's own, and a match ebfu lists
// at another time is moved to it (efbet Лига and Втора лига keep the times their own sync gives them)
const OWN_TIMES = new Set(['efbet', 'mrbit']);

// a sheet as read from ebfu.net → its row in match_sheets (a complete sheet isn't replaced by a re-read without the teams)
function sheetRow(m: Match, e: any, s: any, p: any, at: string) {
  const team = (i: number, head: any) => {
    const t = s.teams[i];
    return { name: (t && t.name) || head?.name || '', town: head?.town || '', coach: t?.coach ?? null, xi: t?.xi ?? [], subs: t?.subs ?? [] };
  };
  const done = E.complete(s);
  const row: any = { match_id: m.id, league: m.league, kickoff: m.kickoff, ebfu_id: e.id, found: true, complete: done,
    officials: s.officials, stadium: s.stadium || e.venue || null, competition: s.competition || null, tries: 0, fetched_at: at, updated_at: at,
    home: team(0, s.home), away: team(1, s.away) };
  if (p && p.complete && !done) { row.complete = true; row.home = p.home; row.away = p.away; }
  return row;
}

/* ───────────── the past matches without a result ─────────────
   The Third League's and the youth groups' fixtures and results come from bulgarian-football.com (refs-sync), which has
   answered our server 403 since 30 Nov 2026: a match postponed after that kept its old day on the site, and its sheet the
   referees appointed for that day (Септември – Академик U16, 14th round: listed on 2 Dec, played on 9 Dec with another
   referee). ebfu.net lists each match on the day it is really played, so each past match of those leagues without a
   result (the last 5 weeks, each at most every 6 hours) is looked for on its day, the days around it and the five weeks
   after it: found, it takes ebfu's date and time (and the score, when the list gives one), and its sheet is read again
   unless it was read on that day already; not found anywhere up to today, it was not played: it is marked postponed, and
   a sheet read before its old day (the appointment for a match that wasn't played) is emptied. */
const DATED = OURS.filter(l => !OWN_TIMES.has(l) && l !== 'cup');
const DAY = 24 * HOUR;
async function catchUp(c: { now: number; started: number; dry: boolean; out: any; rows: any[]; shown: any[]; lists: (d: string) => Promise<any[]>; budget: number }) {
  // (rows: the run's rows to save, added to here)
  const { now, started, dry, out, rows, shown, lists } = c;
  const left = () => c.budget - (Date.now() - started);
  if (left() < 25e3) { out.catchUp = 'no time left this run'; return; }
  const all: any[] = await rest(`football_matches?select=id,league,kickoff,status,home_name,away_name,home_score&league=in.(${DATED.join(',')})` +
    `&kickoff=gte.${new Date(now - (E.LATER_DAYS + 3) * DAY).toISOString()}&kickoff=lte.${new Date(now + 4 * DAY).toISOString()}&order=kickoff`);
  const past = all.filter(m => m.home_score == null && m.status !== 'finished' && Date.parse(m.kickoff) < now - 6 * HOUR);
  if (!past.length) { out.catchUp = { stale: 0 }; return; }
  const have: any[] = [];
  for (let i = 0; i < past.length; i += 80)
    have.push(...await rest(`match_sheets?select=match_id,found,complete,fetched_at,kickoff,ebfu_id,checked_at,home,away&match_id=${inList(past.slice(i, i + 80).map(m => m.id))}`));
  const sheetOf = new Map(have.map(s => [s.match_id, s]));
  // (up to four days ahead: a postponed match ebfu already lists on its new day takes it, and its referees come as usual)
  const today = sofiaDay(new Date(now + 4 * DAY).toISOString());
  const busy = new Set(rows.map(r => r.match_id));     // (read in this run already)
  // each at most every 6 hours, the latest first
  const stale = past.filter(m => { const s = sheetOf.get(m.id); return !busy.has(m.id) && (!s?.checked_at || now - Date.parse(s.checked_at) > 6 * HOUR); })
    .sort((a, b) => Date.parse(b.kickoff) - Date.parse(a.kickoff)).slice(0, 40)
    .map(m => ({ ...m, day: sofiaDay(m.kickoff), days: new Set(E.searchDays(sofiaDay(m.kickoff), today)) }));
  const o: any = out.catchUp = { stale: past.length, checked: 0, found: 0, moved: [] as string[], scored: [] as string[], reread: 0, notPlayed: [] as string[] };
  if (!stale.length) return;
  const staleIds = new Set(stale.map(m => m.id));
  // the days to read, in order; the other matches of each day are paired first
  const days = [...new Set(stale.flatMap(m => [...m.days]))].sort();
  const ofDay = new Map<string, any[]>();
  for (const m of all) if (!staleIds.has(m.id)) { const d = sofiaDay(m.kickoff); if (!ofDay.has(d)) ofDay.set(d, []); ofDay.get(d)!.push(m); }
  const hit = new Map<string, { e: any; day: string }>(), read = new Set<string>();
  for (const d of days) {
    const want = stale.filter(m => !hit.has(m.id) && m.days.has(d));
    if (!want.length) continue;
    if (left() < 15e3) break;
    let list: any[];
    try { list = await lists(d); read.add(d); } catch (e) { out.errors.push(String((e as Error).message ?? e)); continue; }
    // (nearest to its own day first: a match listed on its own day, else the nearest other day)
    for (const [id, e] of E.pairStale(d, list, ofDay.get(d) ?? [], want)) hit.set(id, { e, day: d });
  }
  const at = new Date().toISOString();
  for (const m of stale) {
    const s = sheetOf.get(m.id), h = hit.get(m.id);
    // every day it may be on was read (else it is looked at again next run)
    const looked = [...m.days].every(d => read.has(d));
    if (!h && !looked) continue;
    o.checked++;
    if (!h) {
      o.notPlayed.push(`${m.day} ${m.home_name} – ${m.away_name}`);
      if (!dry) {
        if (m.status !== 'postponed')
          await rest(`football_matches?id=eq.${encodeURIComponent(m.id)}`, { method: 'PATCH', headers: { Prefer: 'return=minimal' },
            body: JSON.stringify({ status: 'postponed', updated_at: at }) }).catch(err => out.errors.push(`${m.id} status: ${String((err as Error).message ?? err)}`));
        // the referees appointed for a day it wasn't played on
        const appointed = s && s.found && (!s.fetched_at || Date.parse(s.fetched_at) < Date.parse(m.kickoff) + 10 * MIN);
        rows.push(appointed ? { match_id: m.id, league: m.league, kickoff: m.kickoff, found: false, complete: false, officials: [], home: null, away: null, checked_at: at, updated_at: at }
          : { match_id: m.id, league: m.league, kickoff: m.kickoff, checked_at: at });
      }
      continue;
    }
    o.found++;
    const { e, day } = h, ko = E.sofiaIso(day, e.time) || E.sofiaIso(day, sofiaTime(m.kickoff)) || m.kickoff, patch: any = {};
    if (Math.abs(Date.parse(ko) - Date.parse(m.kickoff)) >= 5 * MIN) { patch.kickoff = ko; o.moved.push(`${m.home_name} – ${m.away_name}: ${m.day} → ${day} ${e.time}`); }
    if (e.score) { Object.assign(patch, { home_score: e.score[0], away_score: e.score[1], status: 'finished' }); o.scored.push(`${m.home_name} – ${m.away_name} ${e.score.join(':')}`); }
    else if (m.status === 'postponed') patch.status = 'scheduled';
    if (Object.keys(patch).length && !dry)
      await rest(`football_matches?id=eq.${encodeURIComponent(m.id)}`, { method: 'PATCH', headers: { Prefer: 'return=minimal' },
        body: JSON.stringify({ ...patch, updated_at: at }) }).catch(err => out.errors.push(`${m.id}: ${String((err as Error).message ?? err)}`));
    const mm = { ...m, kickoff: ko };
    // its sheet: read again unless it was read for this ebfu match after its kick-off (the final one)
    const fresh = s && s.found && s.ebfu_id === e.id && s.fetched_at && Date.parse(s.fetched_at) >= Date.parse(ko) + 10 * MIN;
    if (fresh) { if (!dry) rows.push({ match_id: m.id, league: m.league, kickoff: ko, checked_at: at }); continue; }
    if (left() < 8e3) continue;                     // (its sheet next run)
    try {
      await sleep(300);
      const sh = await ebfuSheet(day, e.id);
      out.read++;
      if (!E.readable(sh) || (sh.home && E.tokens(sh.home.name).join() !== E.tokens(e.home).join())) { out.errors.push(`${e.id}: not its sheet`); continue; }
      const row = { ...sheetRow(mm, e, sh, s, at), checked_at: at };
      rows.push(row); o.reread++;
      if (dry) shown.push({ match: `${m.home_name} – ${m.away_name}`, day, time: e.time, score: e.score, officials: sh.officials.map((x: any) => `${x.r} ${x.n}`) });
    } catch (err) { out.errors.push(`${e.id}: ${String((err as Error).message ?? err)}`); }
  }
}

Deno.serve(async (req) => {
  const started = Date.now();
  const key = req.headers.get('x-sync-key') ?? '';
  if (!key || !(await rpc('football_sync_key_ok', { k: key }).catch(() => false)))
    return Response.json({ ok: false, error: 'forbidden' }, { status: 403 });
  const body = await req.json().catch(() => ({}));
  const max = Math.max(1, Math.min(40, Number(body.max) || 32)), dry = !!body.dry, now = Date.now();
  const out: Record<string, any> = { ok: true, at: new Date(now).toISOString(), live: 0, backfill: 0, read: 0, saved: 0, complete: 0, unpaired: [] as string[], errors: [] as string[] };
  // the competitions ebfu lists on some days, by its labels (to see what a new one is called)
  if (Array.isArray(body.labels)) {
    const res: Record<string, any> = {};
    for (const d of body.labels.slice(0, 7).map(String)) {
      try {
        const c: Record<string, any> = {};
        if (body.raw) {     // the page itself, from the first match on (to see what a row holds)
          const r = await fetch(E.BASE, form({ curDate: d, selectDateBtn: '1' })), c0 = E.compact(await r.text());
          const i = Math.max(0, c0.indexOf('class="teamName"') - 400);
          res[d] = c0.slice(i, i + Math.min(20000, Number(body.raw) || 6000));
          continue;
        }
        for (const x of await ebfuList(d)) (c[x.label] ??= { n: 0, league: x.league, e: `${x.time} ${x.home} – ${x.away}` }).n++;
        res[d] = c;
      } catch (e) { res[d] = String((e as Error).message ?? e); }
      await sleep(300);
    }
    return Response.json({ ...out, labels: res });
  }
  try {
    // the matches to read: asked for by id, or the ones around now that are due, then the season's earlier ones
    let todo: Match[] = [];
    const sel = 'select=id,league,kickoff,home_name,away_name';
    if (Array.isArray(body.ids) && body.ids.length) todo = await rest(`football_matches?${sel}&id=${inList(body.ids.map(String))}`);
    else {
      const near: Match[] = await rest(`football_matches?${sel}&league=in.(${OURS.join(',')})&status=neq.postponed&kickoff=gte.${new Date(now - 6 * HOUR).toISOString()}&kickoff=lte.${new Date(now + 4 * 24 * HOUR).toISOString()}&order=kickoff`);
      const have: Sheet[] = [];
      for (let i = 0; i < near.length; i += 80)       // (a long list of ids in one address is too long)
        have.push(...await rest(`match_sheets?select=match_id,found,complete,fetched_at,tries,officials&match_id=${inList(near.slice(i, i + 80).map(m => m.id))}`));
      const by = new Map(have.map(s => [s.match_id, s]));
      // the ones around kick-off first (the teams), then the coming days' (the referees)
      const soon = (m: Match) => Date.parse(m.kickoff) - now <= 6 * HOUR;
      const dueNow = near.filter(m => due(m, by.get(m.id), now));
      todo = [...dueNow.filter(soon), ...dueNow.filter(m => !soon(m))].slice(0, max);
      out.live = todo.filter(soon).length; out.ahead = todo.length - out.live;
      if (body.backfill !== false && todo.length < max) {
        const old: Match[] = await rpc('sheets_backfill', { p_limit: max - todo.length });
        todo.push(...old); out.backfill = old.length;
      }
    }
    const prev: Sheet[] = !todo.length ? [] : await rest(`match_sheets?select=match_id,found,complete,fetched_at,tries,home,away&match_id=${inList(todo.map(m => m.id))}`)
      .catch(e => { if (dry) return []; throw e; });     // a dry run works before the table exists
    const prevBy = new Map(prev.map(s => [s.match_id, s]));

    // each day's list read once in a run
    const listCache = new Map<string, Promise<any[]>>();
    const lists = (d: string) => { if (!listCache.has(d)) listCache.set(d, ebfuList(d)); return listCache.get(d)!; };
    // a day at a time: its list, then the sheets
    const days = new Map<string, Match[]>();
    for (const m of todo) { const d = sofiaDay(m.kickoff); if (!days.has(d)) days.set(d, []); days.get(d)!.push(m); }
    const rows: any[] = [], shown: any[] = [];
    for (const [day, ms] of days) {
      if (Date.now() - started > BUDGET) { out.later = (out.later ?? 0) + ms.length; continue; }
      let list: any[] = [];
      try { list = await lists(day); } catch (e) { out.errors.push(String((e as Error).message ?? e)); continue; }
      const pairs = E.pair(ms, list), eDay = new Map<string, string>();
      for (const id of pairs.keys()) eDay.set(id, day);
      // not on its day's list: a match moved by a day or two that our fixtures still have on the old day (ebfu has it
      // on the new one, with its referees and teams)
      for (const n of E.NEAR_DAYS) {
        const left = ms.filter(m => !pairs.has(m.id));
        if (!left.length || Date.now() - started > BUDGET) break;
        const d2 = E.addDays(day, n);
        let l2: any[] = [];
        try { l2 = await lists(d2); } catch { continue; }
        for (const [id, e] of E.pair(left, l2)) { pairs.set(id, e); eDay.set(id, d2); }
      }
      for (const m of ms) {
        const e = pairs.get(m.id), p = prevBy.get(m.id), at = new Date().toISOString(), eday = eDay.get(m.id) || day;
        if (!e) {
          out.unpaired.push(`${day} ${m.home_name} – ${m.away_name}`);
          // (not listed yet days ahead is no try: the tries count from the day of the match)
          const ahead = Date.parse(m.kickoff) - now > 6 * HOUR;
          if (!p || !p.found) rows.push({ match_id: m.id, league: m.league, kickoff: m.kickoff, found: false, tries: (p?.tries ?? 0) + (ahead ? 0 : 1), fetched_at: at, updated_at: at });
          continue;
        }
        if (Date.now() - started > BUDGET) { out.later = (out.later ?? 0) + 1; continue; }   // the rest next run
        try {
          await sleep(300);                         // politely, one request after another
          const s = await ebfuSheet(eday, e.id);
          out.read++;
          if (!E.readable(s)) { out.errors.push(`${e.id}: a page without a sheet on it`); continue; }
          // the session showed another match (it can happen if two runs meet): left for the next run
          if (s.home && E.tokens(s.home.name).join() !== E.tokens(e.home).join()) { out.errors.push(`${e.id}: the sheet showed ${s.home.name}`); continue; }
          // ebfu's date and time: the match moved there (our other leagues' fixtures can be days out of date)
          const ko = E.sofiaIso(eday, e.time);
          if (ko && !OWN_TIMES.has(m.league) && Math.abs(Date.parse(ko) - Date.parse(m.kickoff)) >= 5 * MIN) {
            (out.moved ??= []).push(`${m.home_name} – ${m.away_name}: ${m.kickoff} → ${ko}`);
            if (!dry) await rest(`football_matches?id=eq.${encodeURIComponent(m.id)}`, { method: 'PATCH', headers: { Prefer: 'return=minimal' },
              body: JSON.stringify({ kickoff: ko, updated_at: new Date().toISOString() }) }).catch(err => out.errors.push(`${m.id} kickoff: ${String((err as Error).message ?? err)}`));
            m.kickoff = ko;
          }
          const done = E.complete(s), row = sheetRow(m, e, s, p, at);
          if (row.complete) out.complete++;
          rows.push(row);
          if (dry) shown.push({ match: `${m.home_name} – ${m.away_name}`, ebfu: `${e.home} – ${e.away}`, code: e.id, complete: done,
            officials: s.officials.map(o => `${o.r} ${o.n}`), home: `${row.home.xi.length}+${row.home.subs.length} (${row.home.coach})`, away: `${row.away.xi.length}+${row.away.subs.length} (${row.away.coach})` });
        } catch (err) { out.errors.push(`${e.id}: ${String((err as Error).message ?? err)}`); }
      }
    }
    // the past matches of the Third League and the youth groups without a result: where ebfu.net really has them
    if (!(Array.isArray(body.ids) && body.ids.length) && body.stale !== false) {
      try { await catchUp({ now, started, dry, out, rows, shown, lists, budget: BUDGET }); }
      catch (e) { out.errors.push('catch-up: ' + String((e as Error).message ?? e)); }
    }
    if (dry) out.sheets = shown;
    else if (rows.length) {
      // rows with the same columns go together (an unpaired match only updates its tries, not a sheet read before)
      const groups = new Map<string, any[]>();
      for (const r of rows) { const k = Object.keys(r).sort().join(); if (!groups.has(k)) groups.set(k, []); groups.get(k)!.push(r); }
      for (const g of groups.values())
        await rest('match_sheets?on_conflict=match_id', { method: 'POST', headers: { Prefer: 'resolution=merge-duplicates,return=minimal' }, body: JSON.stringify(g) });
      out.saved = rows.length;
    }
  } catch (e) { out.ok = false; out.errors.push(String((e as Error).message ?? e)); }
  return Response.json({ ...out, seconds: (Date.now() - started) / 1000 });
});
