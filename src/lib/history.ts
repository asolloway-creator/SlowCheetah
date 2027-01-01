import {
  currentOpening,
  kickerTierAt,
  periodSummary,
  periodToDateFrom,
  quarterlyKickerSummary,
  quarterPosition,
  withPeriodOpening,
  type CompPlan,
  type Opening,
  type Period,
} from '@/lib/calc';
import { tierName } from '@/components/opening';
import { periodTotals, rateLift, type Line, type PeriodTotals } from '@/components/discounts';
import type { DealRow } from '@/lib/queries';
import { dayInZone, nextPeriodStart } from '@/lib/rollover';

/**
 * What the rep closed, period by period, against the goal each period was
 * set against. Pure: the page loads the deals and the goal history and this
 * lays them out, so the chart and the rows read from one place.
 */

/** The goal in force for one period, as saved when the plan was. */
export type GoalRow = { key: string; quota: number; basis: 'arr' | 'units'; thresholds: number[] };

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

const isQuarterKey = (k: string) => k.includes('Q');

/**
 * The goal for a period: its own row; else the latest one before it (a plan
 * saved earlier still stands); else the earliest one after it (history began
 * later, so it's the best guide to what came before); else the current plan's.
 * Rows of another kind (a quarterly goal for a monthly plan, a goal in units
 * for an ARR plan) are ignored.
 */
export function goalFor(rows: GoalRow[], key: string, plan: CompPlan): { quota: number; thresholds: number[] } {
  const usable = rows.filter((r) => isQuarterKey(r.key) === isQuarterKey(key) && r.basis === plan.quota_basis).sort((a, b) => a.key.localeCompare(b.key));
  const own = usable.find((r) => r.key === key);
  const before = [...usable].reverse().find((r) => r.key < key);
  const after = usable.find((r) => r.key > key);
  const row = own ?? before ?? after;
  if (row) return { quota: row.quota, thresholds: row.thresholds };
  return { quota: plan.quota, thresholds: currentThresholds(plan) };
}

/** The plan's accelerator thresholds, lowest first. */
export function currentThresholds(plan: CompPlan): number[] {
  if (plan.accelerator_style === 'none') return [];
  return [plan.accelerator_threshold, ...(plan.accelerator_steps ?? []).map((s) => s.threshold)].sort((a, b) => a - b);
}

/** The plan as it read for a period: that period's goal and thresholds, the
 *  plan's own rates. Thresholds only move when the number of steps hasn't
 *  changed (a rate for each can't be guessed otherwise). */
export function planAtGoal(plan: CompPlan, goal: { quota: number; thresholds: number[] }): CompPlan {
  const now = currentThresholds(plan);
  const same = goal.thresholds.length === now.length && now.length > 0;
  const steps = plan.accelerator_steps ?? [];
  return {
    ...plan,
    quota: goal.quota,
    ...(same
      ? {
          accelerator_threshold: goal.thresholds[0],
          accelerator_steps: steps.map((s, i) => ({ ...s, threshold: goal.thresholds[i + 1] ?? s.threshold })),
        }
      : {}),
  };
}

/** The key of the period a day ('YYYY-MM-DD') falls in. */
export function periodKeyOfDay(period: Period, ymd: string): string {
  const [y, m] = ymd.split('-').map(Number);
  return period === 'quarter' ? `${y}-Q${Math.floor((m - 1) / 3) + 1}` : `${y}-${String(m).padStart(2, '0')}`;
}

/** The first day of the period with this key. */
export function periodStartOfKey(key: string): string {
  if (isQuarterKey(key)) {
    const [y, q] = key.split('-Q').map(Number);
    return `${y}-${String((q - 1) * 3 + 1).padStart(2, '0')}-01`;
  }
  return `${key}-01`;
}

export type PeriodBar = {
  key: string;
  /** First day, and the first day after it. */
  start: string;
  end: string;
  /** "Oct", or "Q4". */
  label: string;
  /** "October", or "Q4 2026". */
  name: string;
  year: number;
  rows: DealRow[];
  /** What was booked before IOI, when the rep said so for this period. */
  before: number;
  /** Credit toward the goal (deals plus before), in the plan's own basis. */
  credit: number;
  goal: number;
  /** Credit over goal: 1 is 100%. */
  attainment: number;
  /** The accelerator steps above the goal, as fractions of it. */
  marks: number[];
  earned: number;
  lost: number;
  /** What each line's discount cost, and its average discount by dollars. */
  lines: PeriodTotals['lines'];
  /** The average discount across every line, by dollars (0 when nothing was quoted). */
  avgOff: number;
  /** How much more the period pays each deal than it was saved at (a retro accelerator, reached). */
  lift: number;
  /** Credit short of the accelerator the period hadn't reached (a retro accelerator only); null when it was reached or there isn't one. */
  accelGap: number | null;
  /** What reaching it would add on the period, as booked: the bump on every deal. 0 when accelGap is null. */
  crossingWorth: number;
  count: number;
  /** The period still running. */
  current: boolean;
  /** The plan as it read for the period (its goal and thresholds). */
  plan: CompPlan;
};

/**
 * Every period from the first one with a deal to the current one, empty ones
 * between included, oldest first. Each is read against its own goal and
 * priced at the rate it paid (a retro accelerator lifts the whole period it
 * is reached in).
 */
export function buildPeriods(
  plan: CompPlan,
  deals: DealRow[],
  goals: GoalRow[],
  saved: Opening | null,
  timeZone: string,
  today: string,
): PeriodBar[] {
  const nowKey = periodKeyOfDay(plan.period, today);
  const keyOf = (d: DealRow) => periodKeyOfDay(plan.period, dayInZone(d.created_at, timeZone));
  const keys = new Set(deals.map(keyOf));
  if (saved && saved.credit > 0 && (isQuarterKey(saved.periodKey) === (plan.period === 'quarter'))) keys.add(saved.periodKey);
  keys.add(nowKey);
  const first = [...keys].sort()[0];

  const out: PeriodBar[] = [];
  let start = periodStartOfKey(first);
  const nowStart = periodStartOfKey(nowKey);
  // Guard: never more than a few years of periods.
  for (let guard = 0; guard < 80 && start <= nowStart; guard++) {
    const key = periodKeyOfDay(plan.period, start);
    const end = nextPeriodStart(plan.period, start);
    const rows = deals.filter((d) => keyOf(d) === key);
    const goalRow = goalFor(goals, key, plan);
    const p = planAtGoal(plan, goalRow);
    const opening = currentOpening(saved, key);
    const before = opening && opening.credit > 0 ? opening.credit : 0;
    const ptd = withPeriodOpening(p, periodToDateFrom(rows), saved, key);
    const lift = rateLift(p, ptd);
    const totals = periodTotals(p, rows, lift);
    const sum = periodSummary(p, ptd);
    const open = p.accelerator_style === 'retro_bump' && !sum.accelerated && sum.next !== null;
    const credit = rows.reduce((n, d) => n + d.quota_credit, 0) + before;
    const [y, m] = start.split('-').map(Number);
    out.push({
      key,
      start,
      end,
      label: plan.period === 'quarter' ? `Q${Math.floor((m - 1) / 3) + 1}` : MONTHS[m - 1].slice(0, 3),
      name: plan.period === 'quarter' ? `Q${Math.floor((m - 1) / 3) + 1} ${y}` : MONTHS[m - 1],
      year: y,
      rows,
      before,
      credit,
      goal: goalRow.quota,
      attainment: goalRow.quota > 0 ? credit / goalRow.quota : 0,
      marks: goalRow.quota > 0 ? goalRow.thresholds.map((t) => t / goalRow.quota).filter((f) => Math.abs(f - 1) > 0.005) : [],
      earned: totals.earned,
      lost: totals.lost,
      lines: totals.lines,
      avgOff: avgOff(totals.lines),
      lift,
      accelGap: open && sum.next ? Math.max(0, sum.next.threshold - ptd.creditBooked) : null,
      crossingWorth: open ? sum.acceleratorValue : 0,
      count: rows.length,
      current: key === nowKey,
      plan: p,
    });
    start = end;
  }
  return out;
}

const avgOff = (lines: PeriodTotals['lines']): number => {
  let list = 0;
  let off = 0;
  for (const l of Object.values(lines)) {
    list += l?.list ?? 0;
    off += l?.off ?? 0;
  }
  return list > 0 ? (off / list) * 100 : 0;
};

/** The lines a period's discounts can fall on, in the order they're drawn. */
export const LINE_ORDER: Line[] = ['software', 'services', 'hardware'];

export type QuarterBar = {
  key: string;
  /** "Q4". */
  label: string;
  /** Where its periods start in the list, and how many of them are shown. */
  from: number;
  span: number;
  /** New ARR in it (what a Quarterly Bonus counts), against the bonus's own target. */
  arr: number;
  attainment: number;
  /** The bonus tier reached, and what it pays. */
  tier: string | null;
  bump: number;
  /** The next tier up: its attainment (percent) and the new ARR still needed. */
  next: { pct: number; toGo: number } | null;
  current: boolean;
  /** Fewer months in it than the quarter has had: the rest were before IOI, so the total is only part of it. */
  partial: boolean;
};

/**
 * The calendar quarters the periods fall in, for a monthly plan with a
 * Quarterly Bonus: each quarter's new ARR against the bonus's target and the
 * tier it reached, so months read as the quarter they add up to. Nothing for
 * a plan without a bonus, or one whose period is already a quarter.
 */
export function buildQuarters(plan: CompPlan, periods: PeriodBar[], saved: Opening | null): QuarterBar[] {
  const kicker = plan.quarterly_kicker;
  if (!kicker || plan.period !== 'month' || !(kicker.target > 0)) return [];
  const tiers = [...kicker.tiers].sort((a, b) => a.attainmentPct - b.attainmentPct);
  const out: QuarterBar[] = [];
  periods.forEach((p, i) => {
    const key = periodKeyOfDay('quarter', p.start);
    const last = out[out.length - 1];
    if (last && last.key === key) {
      last.span += 1;
      last.current = last.current || p.current;
      return;
    }
    out.push({ key, label: `Q${key.split('-Q')[1]}`, from: i, span: 1, arr: 0, attainment: 0, tier: null, bump: 0, next: null, current: p.current, partial: false });
  });
  for (const q of out) {
    const qtd = quarterPosition(plan, periods.slice(q.from, q.from + q.span), saved, q.key);
    const s = quarterlyKickerSummary(plan, qtd);
    if (!s) continue;
    // A finished quarter has three months; the current one has had as many as have started.
    const lastStart = periods[q.from + q.span - 1].start;
    const had = q.current ? ((Number(lastStart.slice(5, 7)) - 1) % 3) + 1 : 3;
    q.partial = q.span < had;
    q.arr = qtd.saasArrBooked;
    q.attainment = s.attainmentPct / 100;
    q.tier = s.tier ? tierName(tiers.indexOf(kickerTierAt(kicker, qtd.saasArrBooked) ?? s.tier) + 1) : null;
    q.bump = s.tier ? s.bumpValue : 0;
    q.next = s.nextTier ? { pct: s.nextTier.attainmentPct, toGo: s.toNextTierArr } : null;
  }
  return out;
}

/**
 * The Quarterly Bonus to show with a month's earnings: on the quarter's last
 * month only, once a tier is reached, so it's counted once. Nothing for a
 * quarter that is only partly in IOI, whose total can't be trusted.
 */
export function quarterBonusIn(quarters: QuarterBar[], periods: PeriodBar[], at: number): { label: string; amount: number } | null {
  if (Number(periods[at].start.slice(5, 7)) % 3 !== 0) return null;
  const q = quarters.find((x) => at >= x.from && at < x.from + x.span);
  return q && !q.partial && q.bump > 0 ? { label: q.label, amount: q.bump } : null;
}
