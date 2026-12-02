// What carries across a month line (lib/rollover.ts), on invented numbers: a
// day is read in the rep's own zone, the quarter splits into months with the
// pre-IOI part left over, and the period just ended is found and totaled.
// Run: npx tsx scripts/test-rollover.ts
import { calc, calendarInZone, DEMO_PLAN } from '@/lib/calc';
import { dayInZone, lastPeriodCredit, lastPeriodPosition, previousPeriod, quarterView } from '@/lib/rollover';

let pass = 0;
let fail = 0;
function check(name: string, ok: boolean, detail = '') {
  if (ok) pass++;
  else fail++;
  console.log(`${ok ? 'pass' : 'FAIL'}  ${name}${ok || !detail ? '' : `  (${detail})`}`);
}

const NY = 'America/New_York';
// 9pm Eastern on Oct 31 is already Nov 1 in UTC.
check('a late-night deal on the last day is still that day', dayInZone('2026-11-01T01:30:00Z', NY) === '2026-10-31');
check('the same instant is next month in UTC', dayInZone('2026-11-01T01:30:00Z', 'UTC') === '2026-11-01');
check('a bad date gives nothing', dayInZone('not a date', NY) === '');

check('the month before November is October', previousPeriod('month', '2026-11-01').key === '2026-10' && previousPeriod('month', '2026-11-01').start === '2026-10-01');
check('the month before January is last December', previousPeriod('month', '2027-01-01').key === '2026-12' && previousPeriod('month', '2027-01-01').start === '2026-12-01');
check('the quarter before Q1 is last Q4', previousPeriod('quarter', '2027-01-01').key === '2026-Q4' && previousPeriod('quarter', '2027-01-01').start === '2026-10-01');

const deals = [
  { created_at: '2026-10-05T16:00:00Z', arr: 20000, quota_credit: 20000 },
  { created_at: '2026-11-01T01:30:00Z', arr: 5000, quota_credit: 5000 }, // Oct 31 in New York
  { created_at: '2026-11-02T15:00:00Z', arr: 7000, quota_credit: 7000 },
  { created_at: '2026-09-20T15:00:00Z', arr: 9999, quota_credit: 9999 }, // last quarter
];
const qv = quarterView(deals, 25000 + 7000 + 4000, '2026-11-03', NY);
check('the quarter is named', qv.label === 'Q4 2026');
check('three months, October to December', qv.months.map((m) => m.label).join() === 'October,November,December');
check('October counts the late-night deal', qv.months[0].arr === 25000, String(qv.months[0].arr));
check('November has its own', qv.months[1].arr === 7000);
check('December is ahead, October past, November now', qv.months.map((m) => m.state).join() === 'past,now,ahead');
check('what the deals do not explain is from before IOI', qv.before === 4000, String(qv.before));
check('nothing left over when deals explain it', quarterView(deals, 32000, '2026-11-03', NY).before === 0);
check('never negative', quarterView(deals, 100, '2026-11-03', NY).before === 0);
check('the first month of a quarter reads the same way', quarterView([], 0, '2027-01-04', NY).months[0].label === 'January');

check('last month is its deals, in the rep’s own zone', lastPeriodCredit('month', '2026-11-01', deals, null, NY) === 25000);
check('the same deals in UTC lose the late-night one', lastPeriodCredit('month', '2026-11-01', deals, null, 'UTC') === 20000);
check('a saved starting point for last month is added', lastPeriodCredit('month', '2026-11-01', deals, { periodKey: '2026-10', credit: 3000 }, NY) === 28000);
check('one for another month is not', lastPeriodCredit('month', '2026-11-01', deals, { periodKey: '2026-09', credit: 3000 }, NY) === 25000);

// ── A deal closed on the 30th and found on the 1st ──────────────────────────
const dec1 = new Date('2026-12-01T15:00:00Z');
const cal = calendarInZone('month', NY, dec1);
check('the calendar knows last month starts Nov 1', cal.lastStart === '2026-11-01' && cal.periodStart === '2026-12-01', cal.lastStart);
check('last month from January is December', calendarInZone('month', NY, new Date('2027-01-05T15:00:00Z')).lastStart === '2026-12-01');
check('last quarter from January is Q4', calendarInZone('quarter', NY, new Date('2027-01-05T15:00:00Z')).lastStart === '2026-10-01');

const row = (id: string, at: string, credit: number, base: number) => ({ id, created_at: at, quota_credit: credit, commission_base: base, commission_earned: base, hardware_commission: 0 });
const rows = [
  row('a', '2026-11-10T16:00:00Z', 10000, 800),
  row('b', '2026-11-20T16:00:00Z', 20000, 1600),
  row('c', '2026-12-01T16:00:00Z', 5000, 400), // booked Dec 1 (the late one, as it sits now)
];
const pos = lastPeriodPosition(DEMO_PLAN, cal.periodStart, rows, null, NY);
check('last month is its own deals only', pos.ptd.creditBooked === 30000 && pos.ptd.commissionBooked === 2400, String(pos.ptd.creditBooked));
const without = lastPeriodPosition(DEMO_PLAN, cal.periodStart, rows, null, NY, 'a');
check('a deal being changed is left out of its own period', without.ptd.creditBooked === 20000, String(without.ptd.creditBooked));
check('a Dec deal never counts in last month', pos.ptd.creditBooked === 30000);
const withOpening = lastPeriodPosition(DEMO_PLAN, cal.periodStart, rows, { periodKey: '2026-11', credit: 7000, quarterKey: '2026-Q4', quarterArr: null }, NY);
check('last month’s starting point is added when it is the saved one', withOpening.ptd.creditBooked === 37000 && withOpening.opening?.credit === 7000, String(withOpening.ptd.creditBooked));
const otherOpening = lastPeriodPosition(DEMO_PLAN, cal.periodStart, rows, { periodKey: '2026-12', credit: 7000, quarterKey: '2026-Q4', quarterArr: null }, NY);
check('this month’s starting point is not last month’s', otherOpening.ptd.creditBooked === 30000 && otherOpening.opening === null);

// Priced there, the deal sees November's pool: a deal that crosses the accelerator
// there crosses it for November, not December.
const deal = { oneTime: 0, subscription: 10000, subMode: 'acv' as const, units: 1, oneTimeDiscountPct: 0, subscriptionDiscountPct: 0 };
const novPool = calc(DEMO_PLAN, deal, pos.ptd);
const decPool = calc(DEMO_PLAN, deal, { creditBooked: 5000, commissionBooked: 400, earnedBooked: 400 });
// (The demo plan counts units, so one deal adds one.)
check('the same deal prices against the pool it closed in', novPool.creditAfter === pos.ptd.creditBooked + 1 && decPool.creditAfter === 5001, `${novPool.creditAfter} ${decPool.creditAfter}`);

console.log(`\n${pass} passed${fail ? `, ${fail} FAILED` : ''}`);
if (fail) process.exit(1);
