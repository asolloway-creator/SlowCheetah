// What was closed, period by period, against the goal each was set against
// (lib/history.ts), on invented numbers.
// Run: npx tsx scripts/test-history.ts
import { DEMO_PLAN, type CompPlan, type Opening } from '@/lib/calc';
import type { DealRow } from '@/lib/queries';
import { atDay, buildPeriods, curveOf, goalFor, periodKeyOfDay, periodStartOfKey, planAtGoal, type GoalRow } from '@/lib/history';

let pass = 0;
let fail = 0;
function check(name: string, ok: boolean, detail = '') {
  if (ok) pass++;
  else fail++;
  console.log(`${ok ? 'pass' : 'FAIL'}  ${name}${ok || !detail ? '' : `  (${detail})`}`);
}
const near = (a: number, b: number, e = 1e-6) => Math.abs(a - b) < e;

const NY = 'America/New_York';
// $60,000 of ARR a month; the retro accelerator starts at quota (25% more).
const plan: CompPlan = { ...DEMO_PLAN, quota_basis: 'arr', quota: 60000, accelerator_style: 'retro_bump', accelerator_threshold: 60000, accelerator_rate: 25, accelerator_steps: undefined, base_rate: 8, commission_style: 'percent', one_time_weight: 33.3 };

const deal = (id: string, at: string, credit: number, name = id): DealRow => ({
  id, one_time_amount: 0, subscription_amount: credit, subscription_mode: 'acv', units: 1, one_time_discount_pct: 0, subscription_discount_pct: 0,
  quota_credit: credit, arr: credit, commission_base: credit * 0.08, commission_earned: credit * 0.08, money_left_on_table: 0, saas_commission: credit * 0.08,
  hardware_amount: 0, hardware_discount_pct: 0, hardware_commission: 0, created_at: at, name, kind: 'deal',
});
const deals = [
  deal('o1', '2026-10-05T16:00:00Z', 20000), deal('o2', '2026-10-20T16:00:00Z', 29522),
  deal('n1', '2026-11-03T16:00:00Z', 30000), deal('n2', '2026-11-12T16:00:00Z', 20000), deal('n3', '2026-12-01T01:30:00Z', 4578), // Nov 30 in New York
];
const goals: GoalRow[] = [{ key: '2026-12', quota: 60000, basis: 'arr', thresholds: [60000] }];
const today = '2026-12-02';

const ps = buildPeriods(plan, deals, goals, null, NY, today);
check('periods run from the first deal to now, empty ones included', ps.map((p) => p.label).join() === 'Oct,Nov,Dec', ps.map((p) => p.label).join());
check('October is its deals over its goal', ps[0].credit === 49522 && near(ps[0].attainment, 49522 / 60000) && ps[0].count === 2);
check('a late-night deal on the 30th counts in November, in the rep’s zone', ps[1].count === 3 && ps[1].credit === 54578, `${ps[1].count} ${ps[1].credit}`);
check('December has nothing yet and is the current one', ps[2].count === 0 && ps[2].current && !ps[0].current);
check('names and years read for the chart', ps[0].name === 'October' && ps[0].year === 2026 && ps[2].end === '2027-01-01');
check('earned is the period’s own, at its own rate', near(ps[0].earned, 49522 * 0.08) && ps[1].earned < 54578 * 0.08 * 1.25 + 1);
check('a period past its retro accelerator pays every deal at the lifted rate', (() => {
  const big = buildPeriods(plan, [deal('x', '2026-12-02T16:00:00Z', 70000)], goals, null, NY, today).at(-1)!;
  return near(big.earned, 70000 * 0.08 * 1.25) && big.attainment > 1;
})());

// Goals: a period's own, else the latest before, else the earliest after.
const g: GoalRow[] = [
  { key: '2026-10', quota: 50000, basis: 'arr', thresholds: [50000] },
  { key: '2026-12', quota: 60000, basis: 'arr', thresholds: [60000] },
];
check('a period reads its own goal', goalFor(g, '2026-12', plan).quota === 60000);
check('a period without one takes the latest before it', goalFor(g, '2026-11', plan).quota === 50000);
check('before any history it takes the earliest after', goalFor(g, '2026-08', plan).quota === 50000);
check('with no history it is the current plan’s', goalFor([], '2026-11', plan).quota === 60000);
check('a quarterly goal is not a monthly period’s', goalFor([{ key: '2026-Q4', quota: 1, basis: 'arr', thresholds: [] }], '2026-11', plan).quota === 60000);
check('a goal in units is not an ARR plan’s', goalFor([{ key: '2026-11', quota: 5, basis: 'units', thresholds: [] }], '2026-11', plan).quota === 60000);
const ps2 = buildPeriods(plan, deals, g, null, NY, today);
check('history reads against the goal each month had', ps2[0].goal === 50000 && ps2[1].goal === 50000 && ps2[2].goal === 60000 && near(ps2[0].attainment, 49522 / 50000), JSON.stringify(ps2.map((p) => p.goal)));
const stepped = planAtGoal({ ...plan, accelerator_steps: [{ threshold: 90000, rate: 40 }] }, { quota: 50000, thresholds: [50000, 75000] });
check('a goal carries its own thresholds when the steps line up', stepped.accelerator_threshold === 50000 && stepped.accelerator_steps?.[0].threshold === 75000 && stepped.accelerator_steps?.[0].rate === 40);
check('and keeps the plan’s when they do not', planAtGoal(plan, { quota: 50000, thresholds: [50000, 75000] }).accelerator_threshold === 60000);
check('marks above the goal are fractions of it', buildPeriods({ ...plan, accelerator_threshold: 90000 }, deals, [{ key: '2026-10', quota: 60000, basis: 'arr', thresholds: [60000, 90000] }], null, NY, today)[0].marks.join() === '1.5');

// What was booked before IOI, when saved for the period.
const opening: Opening = { periodKey: '2026-12', credit: 7000, quarterKey: '2026-Q4', quarterArr: null };
const ps3 = buildPeriods(plan, deals, goals, opening, NY, today);
check('a saved starting point counts toward its period', ps3[2].credit === 7000 && ps3[2].before === 7000);
check('and not toward any other', ps3[1].before === 0);

// The closing curve.
const nov = ps[1];
const c = curveOf(nov, NY);
check('the curve has a point per deal, deal by deal', c.points.length === 3 && c.points.map((p) => p.at).join() === '30000,50000,54578', c.points.map((p) => p.at).join());
check('the curve knows the period’s days', c.days === 30);
check('the 30th is the last day of the curve', c.points[2].day === 29, String(c.points[2].day));
check('the goal was not reached in November', c.crossedOn === null);
const oct = curveOf({ ...ps[0], goal: 45000 }, NY);
check('the curve names the day the goal was crossed', oct.crossedOn === '2026-10-20', String(oct.crossedOn));
check('the line is a step line', atDay(c, 0, 5) === 30000 && atDay(c, 0, 10) === 30000 && atDay(c, 0, 11) === 50000 && atDay(c, 0, 0) === 0);
check('a starting point is where the line begins', curveOf({ ...nov, before: 5000 }, NY).points[0].at === 35000);

check('a quarter plan makes quarters', periodKeyOfDay('quarter', '2026-11-20') === '2026-Q4' && periodStartOfKey('2026-Q4') === '2026-10-01');
check('a month key starts on the 1st', periodStartOfKey('2026-11') === '2026-11-01');
const qs = buildPeriods({ ...plan, period: 'quarter', quota: 180000, accelerator_threshold: 180000 }, deals, [], null, NY, today);
check('a quarter plan reads quarters', qs.length === 1 && qs[0].label === 'Q4' && qs[0].credit === 104100 + 0 && qs[0].count === 5, `${qs.length} ${qs[0]?.credit}`);

console.log(`\n${pass} passed${fail ? `, ${fail} FAILED` : ''}`);
if (fail) process.exit(1);
