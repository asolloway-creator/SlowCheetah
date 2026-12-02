// Where a deal sits against quota (lib/quota.ts), on invented numbers.
// Run: npx tsx scripts/test-quota.ts
import { DEMO_PLAN, type CompPlan } from '@/lib/calc';
import { attainment, barDomain, ladder, pctText, standing, stepMarks } from '@/lib/quota';

let pass = 0;
let fail = 0;
function check(name: string, ok: boolean, detail = '') {
  if (ok) pass++;
  else fail++;
  console.log(`${ok ? 'pass' : 'FAIL'}  ${name}${ok || !detail ? '' : `  (${detail})`}`);
}
const near = (a: number, b: number) => Math.abs(a - b) < 1e-9;

// $5,000 a month of quota, as ARR; the accelerator starts at quota.
const plan: CompPlan = { ...DEMO_PLAN, quota_basis: 'arr', quota: 60000, accelerator_style: 'retro_bump', accelerator_threshold: 60000, accelerator_rate: 20, accelerator_steps: undefined };

check('attainment is credit over quota', near(attainment(plan, 30000), 0.5));
check('no quota reads as zero, not infinity', attainment({ ...plan, quota: 0 }, 5000) === 0);
check('percents are whole', pctText(0.5434) === '54%' && pctText(1.077) === '108%');

const s = standing(plan, 30000, 6000);
check('a deal moves attainment from 50% to 60%', near(s.before, 0.5) && near(s.after, 0.6), `${s.before} ${s.after}`);
check('its share of quota is its own size', near(s.share, 0.1));
check('it leaves 24,000 to go', s.toGo === 24000 && s.over === 0 && !s.crossesQuota && !s.wasPast);
const c = standing(plan, 55000, 10000);
check('a deal that takes the rep past quota says so', c.crossesQuota && c.over === 5000 && c.toGo === 0, JSON.stringify(c));
const p = standing(plan, 70000, 5000);
check('past quota already is not a crossing', p.wasPast && !p.crossesQuota && p.over === 15000);
check('landing exactly on quota counts as reaching it', standing(plan, 50000, 10000).crossesQuota);

check('the accelerator at quota is the quota mark, not a second one', stepMarks(plan).length === 0);
const stepped: CompPlan = { ...plan, accelerator_threshold: 90000, accelerator_steps: [{ threshold: 120000, rate: 35 }] };
check('steps above quota are marked as fractions of it', stepMarks(stepped).join() === '1.5,2', stepMarks(stepped).join());

const items = [
  { key: 'late-stretch', forecast: 'stretch' as const, closeDate: '2026-12-20', credit: 12000 },
  { key: 'commit-big', forecast: 'commit' as const, closeDate: '2026-12-15', credit: 18000 },
  { key: 'commit-soon', forecast: 'commit' as const, closeDate: '2026-12-08', credit: 6000 },
  { key: 'commit-nodate', forecast: 'commit' as const, closeDate: null, credit: 3000 },
  { key: 'uncalled', forecast: null, closeDate: '2026-12-02', credit: 9000 },
  { key: 'next-month', forecast: 'next' as const, closeDate: '2027-01-10', credit: 40000 },
];
const l = ladder(plan, 24000, items);
check('commit lands first, soonest date first, undated last', l.steps.slice(0, 3).map((x) => x.key).join() === 'commit-soon,commit-big,commit-nodate', l.steps.map((x) => x.key).join());
check('stretch follows commit, then what has no call', l.steps.map((x) => x.tier).join() === 'commit,commit,commit,stretch,open');
check('next month is left out and counted', l.steps.length === 5 && l.leftOut === 1);
check('booked is 40% of 60,000', near(l.booked, 0.4));
check('with commit: 24,000 + 27,000 = 85%', near(l.withCommit, 0.85), String(l.withCommit));
check('with stretch: + 12,000 = 105%', near(l.withStretch, 1.05), String(l.withStretch));
check('with everything open: + 9,000 = 120%', near(l.withOpen, 1.2), String(l.withOpen));
check('each step starts where the one before ends', l.steps.every((x, i) => (i === 0 ? near(x.before, 0.4) : near(x.before, l.steps[i - 1].after))));
check('the one that crosses quota is the stretch', l.steps.filter((x) => x.crossesQuota).map((x) => x.key).join() === 'late-stretch');
check('exactly one step crosses', l.steps.filter((x) => x.crossesQuota).length === 1);
check('credit by tier adds up', l.credit.commit === 27000 && l.credit.stretch === 12000 && l.credit.open === 9000);
check('an empty pipe is just what is booked', (() => { const e = ladder(plan, 24000, []); return near(e.withOpen, 0.4) && e.steps.length === 0; })());
check('a tie in date goes to the bigger deal', ladder(plan, 0, [
  { key: 'a', forecast: 'commit', closeDate: '2026-12-01', credit: 1000 },
  { key: 'b', forecast: 'commit', closeDate: '2026-12-01', credit: 5000 },
]).steps[0].key === 'b');

check('a bar reads a bit past 100%', near(barDomain(0.5), 1.12));
check('a bar widens for a deal past quota', near(barDomain(1.4), 1.4 * 1.04));
check('and never goes thin', barDomain(9) === 2);
check('a far accelerator step widens it too', near(barDomain(0.5, [1.5]), 1.56));

console.log(`\n${pass} passed${fail ? `, ${fail} FAILED` : ''}`);
if (fail) process.exit(1);
