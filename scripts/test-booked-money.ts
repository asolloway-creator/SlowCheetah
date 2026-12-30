// What a booked deal pays after it's changed, and what the Quarterly Bonus
// pays, through the real server actions (app/actions.ts) and queries on
// invented deals. The database is a stand-in held in memory and the network
// is blocked, so nothing here can reach the live one.
// Run: npx tsx scripts/test-booked-money.ts
import Module, { createRequire } from 'node:module';
import type * as Actions from '@/app/actions';
import type * as Queries from '@/lib/queries';
import type { CompPlan, DealInput } from '@/lib/calc';
import { calc, periodSummary, quarterlyKickerSummary } from '@/lib/calc';
import { closeWith } from '@/lib/closeout';
import { crossEffect, outcome } from '@/components/opening';
import { buildPeriods, buildQuarters } from '@/lib/history';
import { rebookedAt, withoutDeal } from '@/lib/rollover';

let pass = 0;
let fail = 0;
function check(name: string, got: unknown, want: unknown) {
  const ok = typeof got === 'number' && typeof want === 'number' ? Math.abs(got - want) < 0.011 : got === want;
  if (ok) pass++;
  else fail++;
  console.log(`${ok ? 'pass' : 'FAIL'}  ${name}${ok ? '' : `  (got ${got}, want ${want})`}`);
}

// ── Stand-ins ────────────────────────────────────────────────────────────────

globalThis.fetch = () => {
  throw new Error('No network in this test.');
};

// December 30, 2026, a second later each time it's read.
const RealDate = Date;
let clock = RealDate.UTC(2026, 11, 30, 15);
globalThis.Date = new Proxy(RealDate, {
  construct: (T, args) => (args.length ? Reflect.construct(T, args) : new T((clock += 1000))),
}) as DateConstructor;

type Row = Record<string, unknown>;
let db: Record<string, Row[]> = {};
let ids = 0;

/** Just enough of the Supabase query builder for the calls under test. */
function from(table: string) {
  const where: ((r: Row) => boolean)[] = [];
  let op = 'select';
  let body: Row = {};
  let single = false;
  const run = () => {
    const rows = (db[table] ??= []);
    let out = rows.filter((r) => where.every((f) => f(r)));
    if (op === 'insert') {
      const row = { id: `00000000-0000-4000-8000-${String(++ids).padStart(12, '0')}`, created_at: new Date().toISOString(), ...body };
      rows.push(row);
      out = [row];
    } else if (op === 'update') out.forEach((r) => Object.assign(r, body));
    else if (op === 'delete') db[table] = rows.filter((r) => !out.includes(r));
    return { data: single ? (out[0] ?? null) : out, error: null };
  };
  const set = (o: string) => (b: Row = {}) => ((op = o), (body = b), q);
  const one = () => ((single = true), q);
  const same = () => q;
  const q = {
    select: same, order: same, limit: same, single: one, maybeSingle: one,
    insert: set('insert'), upsert: set('insert'), update: set('update'), delete: set('delete'),
    eq: (k: string, v: unknown) => (where.push((r) => r[k] === v), q),
    gte: (k: string, v: string) => (where.push((r) => String(r[k]) >= v), q),
    then: (ok: (v: unknown) => unknown, no: (e: unknown) => unknown) => Promise.resolve().then(run).then(ok, no),
  };
  return q;
}

const client = { from, auth: { getUser: async () => ({ data: { user: { id: 'rep' } } }) } };
const STAND_INS: [RegExp, unknown][] = [
  [/^next\/cache$/, { revalidatePath: () => {} }],
  [/^next\/headers$/, { cookies: async () => ({ get: () => ({ value: 'America/New_York' }) }) }],
  [/supabase\/server(\.ts)?$/, { createClient: async () => client }],
  [/supabase\/service(\.ts)?$/, { serviceClient: () => null }],
];
const loader = Module as unknown as { _load: (id: string, ...rest: unknown[]) => unknown };
const load = loader._load;
loader._load = function (id, ...rest) {
  const hit = STAND_INS.find(([re]) => re.test(id));
  return hit ? hit[1] : load.call(this, id, ...rest);
};
const need = createRequire(__filename);
const actions = need('../src/app/actions.ts') as typeof Actions;
const queries = need('../src/lib/queries.ts') as typeof Queries;

// ── Plans and deals ──────────────────────────────────────────────────────────

const BASE: CompPlan = {
  role_name: 'Rep', period: 'month', quota_basis: 'units', quota: 10, commission_style: 'percent', base_rate: 10,
  accelerator_style: 'rate_switch', accelerator_threshold: 8, accelerator_rate: 15, one_time_weight: 0,
  quarterly_kicker: null, industry: null, company_size_band: null,
};
const PCT = { target: 100000, tiers: [{ attainmentPct: 100, kickerPct: 25 }] as [{ attainmentPct: number; kickerPct: number }] };
const RETRO: CompPlan = {
  ...BASE, period: 'quarter', quota_basis: 'arr', quota: 100000, accelerator_style: 'retro_bump',
  accelerator_threshold: 100000, accelerator_rate: 20, quarterly_kicker: PCT,
};
const deal = (units: number, arr: number): DealInput => ({ oneTime: 0, subscription: arr, subMode: 'acv', units, oneTimeDiscountPct: 0, subscriptionDiscountPct: 0 });

function start(plan: CompPlan, opening: Row | null = null) {
  db = { comp_plans: [{ user_id: 'rep', ...plan, opening }], deals: [] };
}
async function book(d: DealInput, bookedOn: string) {
  const res = await actions.saveDealAction(d, { name: 'Deal', bookedOn });
  if (res.error) throw new Error(res.error);
  return db.deals[db.deals.length - 1];
}
async function edit(row: Row, d: DealInput, bookedOn: string, name = 'Deal') {
  const res = await actions.updateDealAction(String(row.id), d, { name, bookedOn });
  if (res.error) throw new Error(res.error);
}
const plan = async () => (await queries.getCompPlan('rep'))!;
const payout = async () => periodSummary(await plan(), await queries.getPeriodToDate('rep', await plan())).payout;
const bonus = async () => quarterlyKickerSummary(await plan(), await queries.getQuarterToDate('rep', await plan()))!.bumpValue;
const day = (r: Row) => new RealDate(String(r.created_at)).toLocaleDateString('en-CA', { timeZone: 'America/New_York' });

async function main() {
  // ── 1. Changing a booked deal ──
  start(BASE);
  let a = await book(deal(4, 12000), '2026-12-05');
  let b = await book(deal(5, 12000), '2026-12-15');
  check('the crossing deal earns the higher rate, the one before it does not', `${a.commission_earned} ${b.commission_earned}`, '1200 1800');
  await edit(a, deal(4, 12000), '2026-12-05', 'Renamed');
  check('renaming an early deal leaves what it pays alone', a.commission_earned, 1200);
  check('and the month', await payout(), 3000);
  check('and the name is saved', db.deal_labels[db.deal_labels.length - 1].name, 'Renamed');
  await edit(a, deal(4, 24000), '2026-12-05');
  check('a bigger early deal still pays the rate it was under', a.commission_earned, 2400);
  await edit(a, deal(8, 24000), '2026-12-05');
  check('one that now crosses by itself earns the higher rate', a.commission_earned, 3600);
  await edit(b, deal(5, 24000), '2026-12-15');
  check('the crossing deal keeps its rate when it changes', b.commission_earned, 3600);

  start(BASE);
  a = await book(deal(4, 12000), '2026-12-05');
  b = await book(deal(5, 12000), '2026-12-15');
  await edit(a, deal(4, 12000), '2026-12-04');
  check('moved a day earlier, still before the crossing', a.commission_earned, 1200);
  await edit(a, deal(4, 12000), '2026-12-20');
  check('moved past the crossing deal, it earns the higher rate', a.commission_earned, 1800);

  start(BASE);
  b = await book(deal(5, 12000), '2026-12-15');
  a = await book(deal(4, 12000), '2026-12-05'); // found late, entered last
  check('a deal entered late that crosses earns the higher rate', a.commission_earned, 1800);
  await edit(a, deal(4, 12000), '2026-12-05', 'Renamed');
  check('renaming it does not take that away', a.commission_earned, 1800);
  await edit(a, deal(4, 13000), '2026-12-05');
  check('nor does changing its price', a.commission_earned, 1950);

  // The one that crossed was entered last but dated first.
  start(BASE);
  a = await book(deal(4, 12000), '2026-12-10');
  b = await book(deal(5, 12000), '2026-12-02');
  await edit(a, deal(4, 24000), '2026-12-10');
  check('a base-rate deal stays there when a deal dated before it crossed', a.commission_earned, 2400);

  start(BASE, { periodKey: '2026-12', quarterKey: '2026-Q4', credit: 6, quarterArr: null, entered: true });
  a = await book(deal(2, 12000), '2026-12-05');
  await edit(a, deal(2, 24000), '2026-12-05');
  check('what was booked before IOI still counts toward the rate', a.commission_earned, 3600);

  start(BASE);
  a = await book(deal(4, 12000), '2026-11-05');
  b = await book(deal(5, 12000), '2026-11-15');
  await edit(a, deal(4, 24000), '2026-11-05');
  check('the same holds for a deal in the month just ended', a.commission_earned, 2400);

  // The card prices an edit in the browser; saving prices it on the server.
  start(BASE);
  a = await book(deal(4, 12000), '2026-12-05');
  b = await book(deal(5, 12000), '2026-12-15');
  for (const [d, on] of [[deal(4, 24000), '2026-12-05'], [deal(4, 24000), '2026-12-20'], [deal(3, 18000), '2026-12-02'], [deal(3, 18000), '2026-12-30']] as const) {
    const rows = await queries.listDeals('rep');
    const row = rows.find((x) => x.id === a.id)!;
    const zone = 'America/New_York';
    const when = rebookedAt(row, on, '2026-12-30', zone);
    const card = withoutDeal(await plan(), await queries.getPeriodToDate('rep', await plan()), row, rows, when, { start: '2026-12-01' }, zone);
    const shown = calc(await plan(), d, card);
    await edit(a, d, on);
    check(`the card shows what saves (${on})`, a.commission_earned, shown.commissionEffective);
    check(`and the whole month's quota credit (${on})`, shown.creditAfter, 5 + d.units);
  }

  // ── 2. The booked date ──
  start(BASE);
  a = await book(deal(4, 12000), '2026-11-20');
  await edit(a, deal(4, 12000), '2026-12-30');
  check('a deal moved to today is booked today', day(a), '2026-12-30');
  check('and counts this month', await payout(), 1200);
  await edit(a, deal(4, 12000), '2026-12-29');
  check('moved to yesterday, it is booked yesterday', day(a), '2026-12-29');
  a = await book(deal(1, 12000), '2026-12-30');
  const at = a.created_at;
  await edit(a, deal(1, 24000), '2026-12-30');
  check('a deal left on today keeps its time', a.created_at, at);
  const ok = await actions.updateDealAction(String(a.id), deal(1, 24000), { name: 'No day sent' });
  check('without a day sent, the date stays', `${ok.error} ${a.created_at}`, `undefined ${at}`);

  // ── 3. The Quarterly Bonus on a retroactive accelerator ──
  start(RETRO);
  a = await book(deal(1, 60000), '2026-12-05');
  check('below the line, no bonus', await bonus(), 0);
  b = await book(deal(1, 70000), '2026-12-15');
  check('commission after the bump', await payout(), 15600);
  check('the bonus is on commission after the bump', await bonus(), 3900);
  await edit(a, deal(1, 60000), '2026-12-05', 'Renamed');
  check('renaming a deal does not move it', await bonus(), 3900);
  start(RETRO);
  await book(deal(1, 70000), '2026-12-15');
  await book(deal(1, 60000), '2026-12-05');
  check('nor does the order deals were booked in', await bonus(), 3900);

  // Every order of four deals, two of them past the line.
  const orders = (xs: number[]): number[][] => (xs.length < 2 ? [xs] : xs.flatMap((x, i) => orders([...xs.slice(0, i), ...xs.slice(i + 1)]).map((r) => [x, ...r])));
  const seen = new Set<number>();
  for (const o of orders([20000, 35000, 50000, 65000])) {
    start(RETRO);
    for (const [i, arr] of o.entries()) await book(deal(1, arr), `2026-12-${10 + i}`);
    seen.add(Math.round((await bonus()) * 100) / 100);
  }
  check('one bonus, whichever of 24 orders four deals close in', [...seen].join(), '5100');

  const mixed = { ...deal(1, 60000), oneTime: 10000 };
  start({ ...RETRO, one_time_weight: 50 });
  await book(mixed, '2026-12-05');
  await book(deal(1, 60000), '2026-12-15');
  check('one-time revenue stays out of it', await bonus(), 3600);

  start({ ...RETRO, commission_style: 'months_of_mrr', base_rate: 1 });
  await book(deal(1, 60000), '2026-12-05');
  await book(deal(1, 60000), '2026-12-15');
  check('the same on a plan paid in months of MRR', await bonus(), 3000);

  // A month's bump lifts that month only: October crosses, December doesn't.
  start({ ...RETRO, period: 'month', quota: 50000, accelerator_threshold: 50000 });
  const seed = (arr: number, on: string) => {
    const r = calc(RETRO, deal(1, arr), { creditBooked: 0, commissionBooked: 0, earnedBooked: 0 });
    db.deals.push({ id: `x${++ids}`, user_id: 'rep', created_at: `${on}T17:00:00.000Z`, one_time_amount: 0, subscription_amount: arr, subscription_mode: 'acv', units: 1, one_time_discount_pct: 0, subscription_discount_pct: 0, quota_credit: arr, arr, commission_base: r.commissionBase, commission_earned: r.commissionBase, money_left_on_table: 0, saas_commission: r.commissionBase });
  };
  seed(30000, '2026-10-05');
  seed(30000, '2026-10-20');
  seed(45000, '2026-12-05');
  check('on a monthly plan, only the month that crossed is lifted', await bonus(), (7200 + 4500) * 0.25);
  {
    const p = await plan();
    const periods = buildPeriods(p, await queries.listDeals('rep'), [], null, 'America/New_York', '2026-12-30');
    const q = buildQuarters(p, periods, null);
    check('history reads the same bonus', q[q.length - 1].bump, (7200 + 4500) * 0.25);
  }

  start(RETRO, { periodKey: '2026-Q4', quarterKey: '2026-Q4', credit: 60000, quarterArr: null, entered: true });
  await book(deal(1, 60000), '2026-12-15');
  check('what was booked before IOI gets the bump too', await bonus(), 3600);

  // Projections: a quote that crosses lifts the deals already booked.
  start(RETRO);
  await book(deal(1, 60000), '2026-12-05');
  {
    const p = await plan();
    const ptd = await queries.getPeriodToDate('rep', p);
    const qtd = await queries.getQuarterToDate('rep', p);
    const run = closeWith(p, ptd, qtd, [deal(1, 60000)]);
    check('the pipeline projects the bonus after the bump', quarterlyKickerSummary(p, run.quarter!)!.bumpValue, 3600);
    check('and so does the deal card', crossEffect(p, outcome(p, deal(1, 60000), ptd), qtd)!.value, 3600);
  }

  // ── Unchanged ──
  start({ ...RETRO, quarterly_kicker: { target: 100000, tiers: [{ attainmentPct: 100, kickerPct: 0, amount: 5000 }] } });
  await book(deal(1, 60000), '2026-12-05');
  check('a flat bonus pays nothing below its line', await bonus(), 0);
  await book(deal(1, 60000), '2026-12-15');
  check('a flat bonus pays its own amount', await bonus(), 5000);
  start({ ...RETRO, accelerator_style: 'rate_switch', accelerator_rate: 15 });
  await book(deal(1, 60000), '2026-12-05');
  await book(deal(1, 60000), '2026-12-15');
  check('a rate-switch plan still pays on what each deal earned', await bonus(), 3750);

  console.log(`\n${pass} passed${fail ? `, ${fail} FAILED` : ''}`);
  if (fail) process.exit(1);
}

void main().catch((e) => {
  console.error(e);
  process.exit(1);
});
