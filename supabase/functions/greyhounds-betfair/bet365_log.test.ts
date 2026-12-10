// Tests for bet365_log.ts with a fake MoviOdds board. Runs with Node 23.6+ (no packages):
//   node supabase/functions/greyhounds-betfair/bet365_log.test.ts [rows.json]
// The optional path gets the rows "saved", as Supabase would hand them back, for testing the job's export.
import { writeFileSync } from 'node:fs'
import { logBoard, matchRaces, type Tick } from './bet365_log.ts'

let failures = 0
const check = (what: string, ok: boolean, detail: unknown = '') => {
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${what}${ok ? '' : ` ${JSON.stringify(detail)}`}`)
  if (!ok) failures++
}

const DAY = '2026-12-10'
const MATCH_MS = 3 * 60 * 1000
const runner = (number: number, name: string, frac: string | null, odds: number | null, ts: string | null, more = {}) =>
  ({ sel_id: `s${number}`, number, name, win_frac: frac, win_odds: odds, price_ts: ts, scratched: false, suspended: false, ...more })

// The board at each check. Race A is one of ours (Valley 18:29); B has no runners until its result; C is Irish,
// not ours; D is Australian and E is tomorrow's, so neither is logged.
function board(check: number) {
  const a: any = {
    race_id: '900001', region: '101', date: '20261210', course: 'Valley', number: 3, jump_utc: '2026-12-10T18:29:00Z', status: 'open',
    runners: [
      runner(1, 'Dog One', '2/1', 3, '2026-12-10T09:00:10.1'),
      runner(2, 'Dog Two', '5/2', 3.5, '2026-12-10T09:00:10.2'),
      runner(3, 'Dog Three', '3/1', 4, '2026-12-10T09:00:10.3'),
      runner(5, 'Trap 5 (Hawkfield Echo)', '9/4', 3.25, '2026-12-10T09:00:10.5', { favourite: true }),
      runner(6, 'Dog Six', '8/1', 9, '2026-12-10T09:00:10.6'),
    ],
  }
  const b: any = { race_id: '900002', region: '101', date: '20261210', course: 'Kinsley', number: 4, jump_utc: '2026-12-10T13:11:00Z', status: 'open', runners: [] }
  const c: any = {
    race_id: '900003', region: '101', date: '20261210', course: 'Shelbourne Park', number: 1, jump_utc: '2026-12-10T19:50:00Z', status: 'open',
    runners: [runner(1, 'Irish One', '6/4', 2.5, '2026-12-10T09:00:11'), runner(2, 'Irish Two', '7/4', 2.75, '2026-12-10T09:00:11')],
  }
  const d = { race_id: '900004', region: '103', date: '20261210', course: 'Bendigo', jump_utc: '2026-12-10T08:00:00Z', status: 'open', runners: [runner(1, 'Aus', '2/1', 3, 'x')] }
  const e = { race_id: '900005', region: '101', date: '20261211', course: 'Valley', jump_utc: '2026-12-11T18:29:00Z', status: 'open', runners: [runner(1, 'Tomorrow', '2/1', 3, 'x')] }
  if (check >= 2) {
    a.runners[0] = runner(1, 'Dog One', '7/4', 2.75, '2026-12-10T09:12:44.0') // price changed
    a.runners[2] = { ...a.runners[2], scratched: true } // scratched
  }
  if (check >= 3) {
    a.status = 'result_final'
    a.result = {
      status: 'final', resulted_at: '2026-12-10T18:31:05Z', off_time: '2026-12-10T18:29:20Z',
      placings: [
        { position: 1, number: 5, name: 'Hawkfield Echo', sp_frac: '9/4', sp_odds: 3.25, favourite: false },
        { position: 2, number: 1, name: 'Dog One', sp_frac: '7/4', sp_odds: 2.75, favourite: true },
        { position: 3, number: 2, name: 'Dog Two', derived: true }, // a 3rd bet365 adds without an SP
      ],
    }
    b.status = 'result_interim'
    b.result = {
      status: 'interim', resulted_at: '2026-12-10T13:13:00Z',
      placings: [
        { position: 1, number: 2, name: 'Trap 2 (Bee Dog)', sp_frac: '3/1', sp_odds: 4, favourite: false },
        { position: 2, number: 4, name: 'Trap 4 (Sea Dog)', sp_frac: '5/1', sp_odds: 6, favourite: false },
      ],
    }
  }
  return { races: [a, b, c, d, e] }
}

// Our races. Before the morning's picks there are none; after, Valley 18:29 (matched by the bet's dog) and
// Kinsley 13:11 (by a Betfair runner).
const ours = (check: number) => (check === 1 ? [] : [
  { race_id: 'R100', race_dt: '2026-12-10T18:29:00+00:00', dogs: new Set(['5|hawkfieldecho']) },
  { race_id: 'R200', race_dt: '2026-12-10T13:11:00+00:00', dogs: new Set(['2|beedog', '4|seadog']) },
])

// The table, and the view of each runner's last row, as Supabase hands them back (times as +00:00, numbers as numbers).
const table: any[] = []
const asSaved = (t: Tick) => ({
  ...t,
  check_at: new Date(t.check_at).toISOString().replace('Z', '+00:00'),
  jump_at: t.jump_at ? new Date(t.jump_at).toISOString().replace('Z', '+00:00') : null,
})
const lastRows = () => {
  const last = new Map<string, any>()
  for (const r of table) {
    const k = [r.day, r.mv_race_id, r.kind, r.trap, r.dog].join('|')
    if (!last.has(k) || last.get(k).check_at < r.check_at) last.set(k, r)
  }
  return [...last.values()]
}
const checkAt = (n: number) => new Date(Date.parse('2026-12-10T09:01:02Z') + (n - 1) * 15 * 60 * 1000).toISOString()
const run = (n: number) => {
  const r = logBoard(board(n), ours(n), lastRows(), DAY, checkAt(n), MATCH_MS)
  table.push(...r.rows.map(asSaved))
  return r
}
const find = (rows: Tick[], kind: string, race: string, trap: number) => rows.filter((t) => t.kind === kind && t.mv_race_id === race && t.trap === trap)

// Check 1: every runner of today's UK and Irish races, none of B (no runners), D (Australia) or E (tomorrow).
const r1 = run(1)
check('check 1: 3 races on the board today (A, B with no runners, C)', r1.races === 3, r1.races)
check('check 1: a row for each of the 7 runners', r1.rows.length === 7 && r1.changes === 7, r1.rows.length)
check('check 1: 7 runners priced', r1.priced === 7, r1.priced)
check('check 1: no races of ours yet, so no race_id', r1.rows.every((t) => t.race_id === null))
check('check 1: dog name without "Trap 5 (...)"', find(r1.rows, 'price', '900001', 5)[0]?.dog === 'Hawkfield Echo')
check('check 1: the favourite is marked', find(r1.rows, 'price', '900001', 5)[0]?.fav === true)
check('check 1: nothing from Australia or tomorrow', !r1.rows.some((t) => t.mv_race_id === '900004' || t.mv_race_id === '900005'))

// Check 2: T1's price changed and T3 was scratched; T2, T5 and the Irish race are unchanged.
const r2 = run(2)
check('check 2: only the 2 changed runners get a row', r2.rows.length === 2, r2.rows.map((t) => `${t.mv_race_id} T${t.trap}`))
const t1 = find(r2.rows, 'price', '900001', 1)[0]
check('check 2: the changed price is 7/4 (2.75) with its new price time', t1?.win_frac === '7/4' && t1?.win_odds === 2.75 && t1?.price_ts === '2026-12-10T09:12:44.0', t1)
check('check 2: the scratched dog is saved as scratched', find(r2.rows, 'price', '900001', 3)[0]?.scratched === true)
check('check 2: an unchanged price gets no row', !find(r2.rows, 'price', '900001', 2).length && !find(r2.rows, 'price', '900001', 5).length && !find(r2.rows, 'price', '900001', 6).length)
check('check 2: the race is matched to ours (R100) now', r2.rows.every((t) => t.race_id === 'R100'))
check('check 2: the race with no runners still has no rows', !r2.rows.some((t) => t.mv_race_id === '900002'))
check('check 2: 6 runners priced (the scratched one isn\'t)', r2.priced === 6, r2.priced)

// Check 3: both results arrive.
const r3 = run(3)
const res = r3.rows.filter((t) => t.kind === 'result')
check('check 3: 2 results saved', r3.results === 2, r3.results)
check('check 3: a result row for each of A\'s 5 runners and B\'s 2 placings', res.length === 7, res.map((t) => `${t.mv_race_id} T${t.trap}`))
const win = find(res, 'result', '900001', 5)[0]
check('check 3: the winner: 1st at 9/4', win?.pos === 1 && win?.sp_frac === '9/4' && win?.sp_odds === 3.25, win)
const second = find(res, 'result', '900001', 1)[0]
check('check 3: 2nd at 7/4, favourite from its placing', second?.pos === 2 && second?.sp_frac === '7/4' && second?.fav === true, second)
const third = find(res, 'result', '900001', 2)[0]
check('check 3: a 3rd with no SP: its position, its last price (5/2), and no SP', third?.pos === 3 && third?.win_frac === '5/2' && third?.win_odds === 3.5 && third?.sp_frac === null && third?.sp_odds === null, third)
const unplaced = find(res, 'result', '900001', 6)[0]
check('check 3: an unplaced dog: no position, its last price (8/1), and no SP', unplaced?.pos === null && unplaced?.win_frac === '8/1' && unplaced?.sp_frac === null && unplaced?.sp_odds === null, unplaced)
check('check 3: the winner\'s last price is kept as well as its SP', win?.win_frac === '9/4' && win?.sp_frac === '9/4')
check('check 3: every SP saved comes from a placing with one', res.every((t) => t.sp_odds === null || t.pos !== null))
const scratched = find(res, 'result', '900001', 3)[0]
check('check 3: the scratched dog: no position and no SP', scratched?.scratched === true && scratched?.pos === null && scratched?.sp_odds === null, scratched)
const bee = find(res, 'result', '900002', 2)[0]
check('check 3: the race with no runners gets its placings, named without "Trap 2 (...)"', bee?.pos === 1 && bee?.dog === 'Bee Dog' && bee?.sp_frac === '3/1' && bee?.win_odds === null, bee)
check('check 3: that race is matched by its placings now (R200)', res.filter((t) => t.mv_race_id === '900002').every((t) => t.race_id === 'R200'))
check('check 3: A\'s 5 runners get a price row too, as the race status changed', r3.changes === 5 && find(r3.rows, 'price', '900001', 1)[0]?.race_status === 'result_final', r3.changes)

// Check 4: the same board again: nothing new.
const r4 = run(4)
check('check 4: an unchanged board saves nothing', r4.rows.length === 0 && r4.results === 0, r4.rows.length)

// Checks 5 and 6: a name that changes only in its capitals is saved once, then compared with its own row.
const renamed = board(4)
renamed.races[2].runners[0].name = 'IRISH ONE'
const r5 = logBoard(renamed, ours(5), lastRows(), DAY, checkAt(5), MATCH_MS)
table.push(...r5.rows.map(asSaved))
const r6 = logBoard(renamed, ours(6), lastRows(), DAY, checkAt(6), MATCH_MS)
check('checks 5 and 6: a renamed runner gets one row, then none', r5.rows.length === 1 && r6.rows.length === 0, [r5.rows.length, r6.rows.length])

// Matching: a board race that two of ours could be is left unmatched, and so is one of ours two board races claim.
const near = [{ race_id: 'X', race_dt: '2026-12-10T12:00:00Z', dogs: new Set(['1|ace']) }, { race_id: 'Y', race_dt: '2026-12-10T12:01:00Z', dogs: new Set(['1|ace']) }]
const two = matchRaces([{ race_id: 'm1', jump_utc: '2026-12-10T12:00:00Z', runners: [{ number: 1, name: 'Ace' }] }], near, MATCH_MS)
check('matching: a race that could be two of ours is left unmatched', two.size === 0)
const claimed = matchRaces([
  { race_id: 'm1', jump_utc: '2026-12-10T12:00:00Z', runners: [{ number: 1, name: 'Ace' }] },
  { race_id: 'm2', jump_utc: '2026-12-10T12:02:00Z', runners: [{ number: 1, name: 'Ace' }] },
], [near[0]], MATCH_MS)
check('matching: one of ours two board races claim is left unmatched', claimed.size === 0)
const far = matchRaces([{ race_id: 'm1', jump_utc: '2026-12-10T12:04:00Z', runners: [{ number: 1, name: 'Ace' }] }], [near[0]], MATCH_MS)
check('matching: more than 3 minutes apart doesn\'t match', far.size === 0)

console.log(`${table.length} rows saved over 6 checks`)
if (process.argv[2]) writeFileSync(process.argv[2], JSON.stringify(table, null, 1))
if (failures) {
  console.log(`${failures} failed`)
  process.exit(1)
}
console.log('all passed')
