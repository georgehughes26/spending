// Tests for plan.ts with a fake board and Betfair books. Runs with Node 23.6+ (no packages):
//   node supabase/functions/horses/plan.test.ts
import {
  coverage, distanceOf, due, eachWay, isDue, isHandicap, jumpsType, matchBoard, matchRunners, norm, planRaces, priceRows,
  requestsForDay, slots, uk, ukAt, type Race, type Runner, type Snap,
} from './plan.ts'

let failures = 0
const check = (what: string, ok: boolean, detail: unknown = '') => {
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${what}${ok ? '' : ` ${JSON.stringify(detail)}`}`)
  if (!ok) failures++
}
const eq = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b)
const at = (iso: string) => Date.parse(iso)

// ---- UK times
check('UK winter time is UTC', ukAt('2026-12-13', '09:30') === at('2026-12-13T09:30:00Z'))
check('UK summer time is UTC+1', ukAt('2026-07-01', '09:30') === at('2026-07-01T08:30:00Z'))
check('uk() reads it back', eq(uk(at('2026-07-01T08:30:00Z')), { day: '2026-07-01', hhmm: '09:30' }))

// ---- half-hour slots
const s = slots('2026-12-13', at('2026-12-13T16:05:00Z')).map((x) => x.label)
check('slots run 08:01, 08:30 ... to the last off', s[0] === '0801' && s[1] === '0830' && s[2] === '0900' && s.at(-1) === '1600' && s.length === 17, s)
check('summer slots are UK times', slots('2026-07-01', at('2026-07-01T12:00:00Z'))[0].at === at('2026-07-01T07:01:00Z'))

// ---- what's due
const DAY = '2026-12-13'
const race = (id: string, off: string, day = DAY, course = 'Ludlow'): Race => ({ race_id: id, day, off_at: `${day}T${off}:00Z`, course })
const races = [race('1.1', '12:40'), race('1.2', '13:15'), race('1.3', '13:50', DAY, 'Market Rasen'), race('1.9', '12:30', '2026-12-14', 'Ludlow')]
const snap = (o: Partial<Snap>): Snap => ({ day: DAY, slot: null, t10: null, eve: null, ok: true, ...o })

let p = due(at('2026-12-13T08:01:00Z'), races, [])
check('08:01 is due', p.slot === '0801' && !p.t10.length && !p.eve, p)
p = due(at('2026-12-13T08:00:00Z'), races, [])
check('08:00 is not', p.slot === null, p)
p = due(at('2026-12-13T08:06:00Z'), races, [])
check('08:01 can still be taken at 08:06', p.slot === '0801', p)
p = due(at('2026-12-13T08:06:00Z'), races, [snap({ slot: '0801' })])
check('...but not once it worked', p.slot === null, p)
p = due(at('2026-12-13T08:06:00Z'), races, [snap({ slot: '0801', ok: false })])
check('one failure: tried again', p.slot === '0801', p)
p = due(at('2026-12-13T08:07:00Z'), races, [snap({ slot: '0801', ok: false }), snap({ slot: '0801', ok: false })])
check('two failures: left', p.slot === null, p)
p = due(at('2026-12-13T08:11:00Z'), races, [])
check('10 minutes on, too late', p.slot === null, p)
p = due(at('2026-12-13T08:01:00Z'), races, [snap({ day: '2026-12-12', slot: '0801' })])
check("yesterday's 08:01 doesn't count", p.slot === '0801', p)
p = due(at('2026-12-13T12:30:00Z'), races, [])
check('12:30: the half hour and the 12:40 race\'s T-10 together', p.slot === '1230' && eq(p.t10, ['1.1']), p)
p = due(at('2026-12-13T12:35:00Z'), races, [snap({ slot: '1230', t10: ['1.1'] })])
check('...and neither again', p.slot === null && !p.t10.length, p)
p = due(at('2026-12-13T12:37:00Z'), races, [])
check('T-10 can still be taken 3 minutes before the off... not at 3', !p.t10.length, p)
p = due(at('2026-12-13T12:36:00Z'), races, [])
check('...but at 4', eq(p.t10, ['1.1']), p)
p = due(at('2026-12-13T13:05:00Z'), races, [snap({ slot: '1300' })])
check('13:05: the 13:15 race\'s T-10 alone', p.slot === null && eq(p.t10, ['1.2']), p)
p = due(at('2026-12-13T13:05:00Z'), races, [])
check('...with a missed 13:00 taken with it', p.slot === '1300' && eq(p.t10, ['1.2']), p)
p = due(at('2026-12-13T14:00:00Z'), races, [])
check('after the last off, no half hours', p.slot === null && !p.t10.length, p)
{
  // every minute from the last off (13:50) to midnight: the 20:00 snapshot alone, and nothing at all when
  // tomorrow has no jumps races (as 15 Dec)
  const walk = (list: typeof races) => {
    const hits: string[] = []
    for (let t = at('2026-12-13T13:50:00Z'); t < at('2026-12-14T00:00:00Z'); t += 60000) {
      const q = due(t, list, [])
      if (isDue(q)) hits.push(uk(t).hhmm + (q.eve ? ' eve' : '') + (q.slot ? ' ' + q.slot : '') + (q.t10.length ? ' t10' : ''))
    }
    return hits
  }
  const withTomorrow = walk(races)
  check('after the last off, only the 20:00 one (its window, taken once)', withTomorrow.length === 10 && withTomorrow.every((h) => h.endsWith(' eve')) && withTomorrow[0] === '20:00 eve', withTomorrow)
  check('...and nothing at all with no racing tomorrow', walk(races.slice(0, 3)).length === 0, walk(races.slice(0, 3)))
}
p = due(at('2026-12-13T20:00:00Z'), races, [])
check('20:00: tomorrow\'s races', p.eve === true && p.eveDay === '2026-12-14', p)
p = due(at('2026-12-13T20:00:00Z'), races.slice(0, 3), [])
check('...unless there are none yet', p.eve === false, p)
p = due(at('2026-12-13T20:04:00Z'), races, [snap({ eve: true })])
check('...and only once', p.eve === false, p)
p = due(at('2026-12-13T09:00:00Z'), [], [])
check('no races, nothing due', p.slot === null && !p.t10.length && !p.eve, p)
const summer = [race('2.1', '17:00', '2026-07-01')]
p = due(at('2026-07-01T07:01:00Z'), summer, [])
check('summer: 08:01 UK is 07:01 UTC', p.day === '2026-07-01' && p.slot === '0801', p)

// ---- which races a plan logs
let lab = planRaces(due(at('2026-12-13T12:30:00Z'), races, []), races, at('2026-12-13T12:30:00Z'))
check('12:30 logs every race still to run, T-10 on the 12:40', eq([...lab], [['1.1', ['1230', 'T-10']], ['1.2', ['1230']], ['1.3', ['1230']]]), [...lab])
lab = planRaces(due(at('2026-12-13T13:20:00Z'), races, []), races, at('2026-12-13T13:20:00Z'))
check('a race that has gone off is left out', !lab.has('1.1') && !lab.has('1.2'), [...lab])
lab = planRaces(due(at('2026-12-13T20:00:00Z'), races, []), races, at('2026-12-13T20:00:00Z'))
check('20:00 logs tomorrow\'s', eq([...lab], [['1.9', ['eve']]]), [...lab])

// ---- requests a day takes
const r = requestsForDay(DAY, races)
check('requests: 12 half hours, 3 T-10s (one shared), and the evening', r.slots === 12 && r.t10 === 3 && r.total === 15, r)
check('no races, no requests', requestsForDay('2026-12-25', races).total === 0)

// ---- names, types
check('norm drops the country and punctuation', norm("Cobbler's Lad (IRE)") === 'cobblerslad' && norm('COBBLERS LAD') === 'cobblerslad')
check('jumps types from Betfair', jumpsType('Chase', '') === 'chase' && jumpsType('Steeple', '') === 'chase' && jumpsType('Hurdle', '') === 'hurdle' &&
  jumpsType('NH Flat', '') === 'nh flat' && jumpsType('Bumper', '') === 'nh flat')
check("...and the market name when Betfair's type is wrong or missing (Plumpton's 15:30 bumper, 14 Dec)",
  jumpsType('Flat', '2m Mares NHF') === 'nh flat' && jumpsType('NO_VALUE', '2m Hcap Hrd') === 'hurdle' &&
  jumpsType('NO_VALUE', '3m Hcap Chs') === 'chase' && jumpsType('Flat', '7f Hcap') === null && jumpsType('NO_VALUE', '1m Mdn Stks') === null)
check('...or the market name', jumpsType(null, '2m4f Hcap Chs') === 'chase' && jumpsType(null, '2m Nov Hrd') === 'hurdle' && jumpsType(null, '2m NHF') === 'nh flat' &&
  jumpsType(null, '7f Hcap') === null)
check('handicap and distance from the name', isHandicap('2m4f Hcap Chs') && !isHandicap('2m Nov Hrd') && distanceOf('2m4f Hcap Chs') === '2m4f' && distanceOf('Hcap Chs') === null)
check('each-way terms', eq(eachWay({ each_way: { places: 3, frac_num: 1, frac_den: 5, raw: 'E/W 1/5 1-2-3' } }), { places: 3, frac: '1/5', raw: 'E/W 1/5 1-2-3' }) &&
  eq(eachWay({}), { places: null, frac: null, raw: null }))

// ---- matching the board
const b = (id: string, course: string, jump: string, runners: any[], more = {}) => ({ race_id: id, course, date: '20261213', jump_utc: jump, runners, ...more })
const hr = (number: number, name: string, odds: number | null, more = {}) => ({ number, name, win_odds: odds, win_frac: odds ? `${odds - 1}/1` : null, scratched: false, suspended: false, price_source: 'pm', price_ts: '2026-12-13T08:00:00Z', ...more })
const board = [
  b('900', 'Ludlow', '2026-12-13T12:40:00Z', [hr(1, 'Turbocharged (IRE)', 4), hr(2, 'Eastern Fire', 6), hr(3, 'Gone Away', null, { scratched: true })],
    { each_way: { places: 3, frac_num: 1, frac_den: 5, raw: 'E/W 1/5 1-2-3' } }),
  b('901', 'Ludlow', '2026-12-13T13:15:00Z', [hr(1, 'Alpha', 3), hr(2, 'Bravo', 5)]),
  b('902', 'Market Rasen', '2026-12-13T13:50:00Z', []),
  b('903', 'Market Rasen', '2026-12-13T13:52:00Z', [hr(1, 'X', 2)]),
  b('904', 'Ludlow', '2026-12-14T12:30:00Z', [], { date: '20261214' }),
  b('906', 'Ludlow', '2026-12-13T12:30:00Z', []), // today's at the same time: not tomorrow's
  b('905', 'Aintree', '2026-12-13T12:40:00Z', []),
]
const m = matchBoard(board, races)
check('race matched by course and time', m.get('1.1')?.race_id === '900' && m.get('1.2')?.race_id === '901')
check('two board races could be ours: left out', !m.has('1.3'))
check("tomorrow's board race matches tomorrow's race only", matchBoard(board, [races[3]]).get('1.9')?.race_id === '904')
check('another course at the same time is not ours', !matchBoard([board[5]], [races[0]]).size)

const runners: Runner[] = [
  { race_id: '1.1', selection_id: '11', horse: 'Turbocharged', cloth: 1 },
  { race_id: '1.1', selection_id: '12', horse: 'Eastern Fyre', cloth: 2 }, // a spelling the names don't match
  { race_id: '1.1', selection_id: '13', horse: 'Gone Away', cloth: 3 },
  { race_id: '1.1', selection_id: '14', horse: 'Not On Board', cloth: null },
  { race_id: '1.2', selection_id: '21', horse: 'Alpha', cloth: 1 },
  { race_id: '1.2', selection_id: '22', horse: 'Bravo', cloth: 2 },
]
const mr = matchRunners(board[0].runners, runners.filter((x) => x.race_id === '1.1'))
check('runners by name, then cloth number', mr.get('11')?.number === 1 && mr.get('12')?.number === 2 && mr.get('13')?.number === 3 && !mr.has('14'))
check('a cloth number already taken by name is not reused', !matchRunners([hr(1, 'Alpha', 3)], [{ race_id: 'x', selection_id: 'a', horse: 'Alpha', cloth: 2 }, { race_id: 'x', selection_id: 'b', horse: 'Zulu', cloth: 1 }]).has('b'))

// ---- the rows
const book = (id: string, rs: any[]) => [id, { marketId: id, runners: rs }] as [string, any]
const bfr = (id: number, back: number | null, lay: number | null, ltp: number | null, status = 'ACTIVE') =>
  ({ selectionId: id, status, lastPriceTraded: ltp, ex: { availableToBack: back ? [{ price: back }] : [], availableToLay: lay ? [{ price: lay }] : [] } })
const books = new Map([
  book('1.1', [bfr(11, 4.1, 4.3, 4.2), bfr(12, 6.8, 7.2, null), bfr(13, null, null, null, 'REMOVED')]),
  book('1.10', [bfr(11, 1.6, 1.7, 1.65)]),
])
const labels = new Map([['1.1', ['1230', 'T-10']], ['1.3', ['1230']]])
const rows = priceRows(labels, races, runners, m, books, new Map([['1.1', '1.10'], ['1.3', null]]), '2026-12-13T12:30:00Z', 'com')
const row = (id: string, label: string) => rows.find((x) => x.selection_id === id && x.label === label)
check('a row per runner per label', rows.length === 8, rows.length)
const t = row('11', 'T-10')
check('bet365 price, terms and source', t?.b365_win === 4 && t.b365_frac === '3/1' && t.b365_places === 3 && t.b365_ew_frac === '1/5' && t.b365_source === 'pm' && t.site === 'com', t)
check('Betfair win and place prices', t?.bf_back === 4.1 && t.bf_lay === 4.3 && t.bf_ltp === 4.2 && t.bf_place_back === 1.6 && t.bf_place_ltp === 1.65, t)
check('the same prices under both labels', eq({ ...row('11', '1230'), label: '' }, { ...t, label: '' }))
check('no last traded price: empty, not 0', row('12', 'T-10')?.bf_ltp === null && row('12', 'T-10')?.b365_win === 6)
check('Betfair removed or bet365 scratched: a non-runner', row('13', 'T-10')?.nonrunner === true && row('11', 'T-10')?.nonrunner === false)
check('a horse not on the board: no bet365 price, still logged', row('14', 'T-10')?.b365_win === null && row('14', 'T-10')?.b365_scratched === null && row('14', 'T-10')?.site === 'com')
check('a race not on the board: no site', row('31', '1230') === undefined && rows.filter((x) => x.race_id === '1.3').length === 0)
const rows3 = priceRows(new Map([['1.3', ['1230']]]), races, [{ race_id: '1.3', selection_id: '31', horse: 'Y', cloth: 1 }], m, books, new Map(), '2026-12-13T12:30:00Z', 'com')
check('...its runners logged with Betfair only', rows3.length === 1 && rows3[0].site === null && rows3[0].b365_win === null && rows3[0].b365_places === null)
const wrong = matchRunners([hr(1, 'Xray', 2), hr(2, 'Yankee', 3)], [{ race_id: 'x', selection_id: 'a', horse: 'Alpha', cloth: 1 }, { race_id: 'x', selection_id: 'b', horse: 'Bravo', cloth: 2 }])
check('no names match: numbers alone are not trusted', wrong.size === 0)

// ---- the check's counts
const c = coverage(board, races.slice(0, 3), runners)
check('coverage counts', c.races === 3 && c.races_on_board === 2 && c.runners === 6 && c.runners_found === 5 && c.runners_priced === 4 && c.races_part_priced === 0 && c.board_runners_unpriced === 0 &&
  eq(c.each_way, { 'E/W 1/5 1-2-3': 1, none: 1 }), c)
const part = coverage([b('900', 'Ludlow', '2026-12-13T12:40:00Z', [hr(1, 'Turbocharged', 4, { price_source: 'ws' }), hr(2, 'Eastern Fire', null)])], [races[0]], runners)
check('a race with runners unpriced counts as part priced', part.races_part_priced === 1 && part.board_runners_unpriced === 1 && part.price_sources.ws === 1, part)

console.log(failures ? `\n${failures} FAILED` : '\nall passed')
if (failures) process.exit(1)
