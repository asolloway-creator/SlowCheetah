import { acceleratorSteps, type CompPlan } from '@/lib/calc';

/**
 * Where a deal sits against quota. Earnings are what a deal pays; attainment
 * is what gets them paid (past quota the rate steps up), so each deal is
 * also read as a share of quota and as where it leaves the rep. Fractions
 * throughout: 1 is 100% of quota. Pure.
 */

/** Credit as a fraction of the plan's quota. */
export const attainment = (plan: CompPlan, credit: number): number => (plan.quota > 0 ? credit / plan.quota : 0);

/** Whole percents the way a rep says them: 0.543 is "54%". */
export const pctText = (f: number): string => `${Math.round(f * 100)}%`;

/** The points on a quota line besides 0 and 100%: each accelerator step, as a
 *  fraction of quota, rising. A step at quota itself is the quota mark's. */
export function stepMarks(plan: CompPlan): number[] {
  if (!(plan.quota > 0)) return [];
  return acceleratorSteps(plan)
    .map((s) => s.threshold / plan.quota)
    .filter((f) => Math.abs(f - 1) > 0.005);
}

export type Standing = {
  /** Attainment before this deal, and after it. */
  before: number;
  after: number;
  /** This deal's own size as a share of quota. */
  share: number;
  /** Credit still short of quota after it (0 once past). */
  toGo: number;
  /** How far past quota it leaves the rep (0 below). */
  over: number;
  /** This deal is the one that takes the rep from under quota to quota. */
  crossesQuota: boolean;
  /** Already at quota before it. */
  wasPast: boolean;
};

/** A deal of `credit` landing on `creditBefore` already booked (or called in). */
export function standing(plan: CompPlan, creditBefore: number, credit: number): Standing {
  const after = creditBefore + credit;
  return {
    before: attainment(plan, creditBefore),
    after: attainment(plan, after),
    share: attainment(plan, credit),
    toGo: Math.max(0, plan.quota - after),
    over: Math.max(0, after - plan.quota),
    crossesQuota: creditBefore < plan.quota && after >= plan.quota,
    wasPast: creditBefore >= plan.quota,
  };
}

/** How a decision is called: Commit and Stretch count this period, anything
 *  not called yet comes last, and Next month isn't in this period's ladder. */
export type Tier = 'commit' | 'stretch' | 'open';

export type LadderIn = { key: string; forecast: 'commit' | 'stretch' | 'next' | null | undefined; closeDate?: string | null; credit: number };

export type LadderStep = {
  key: string;
  tier: Tier;
  credit: number;
  /** Attainment before it and after it, with the decisions ahead of it landing first. */
  before: number;
  after: number;
  share: number;
  /** The one that takes the rep past quota. */
  crossesQuota: boolean;
};

export type Ladder = {
  booked: number;
  /** Attainment with Commit landing, then with Stretch too, then with everything open. */
  withCommit: number;
  withStretch: number;
  withOpen: number;
  steps: LadderStep[];
  /** Credit in each tier. */
  credit: Record<Tier, number>;
  /** Next-month decisions left out. */
  leftOut: number;
};

const TIER: Record<Tier, number> = { commit: 0, stretch: 1, open: 2 };

/**
 * The open decisions stacked on what's booked, in the order they'd land:
 * Commit first, then Stretch, then what has no call, each soonest close date
 * first (undated last) and the bigger one first on a tie. Each step reads
 * where it leaves the rep, so the one that crosses quota is the one to watch.
 * Next-month decisions are left out.
 */
export function ladder(plan: CompPlan, bookedCredit: number, items: LadderIn[]): Ladder {
  const live = items
    .filter((i) => i.forecast !== 'next')
    .map((i) => ({ ...i, tier: (i.forecast ?? 'open') as Tier }))
    .sort(
      (a, b) =>
        TIER[a.tier] - TIER[b.tier] ||
        (a.closeDate ?? '9999-12-31').localeCompare(b.closeDate ?? '9999-12-31') ||
        b.credit - a.credit ||
        a.key.localeCompare(b.key),
    );
  let run = bookedCredit;
  const credit: Record<Tier, number> = { commit: 0, stretch: 0, open: 0 };
  const steps = live.map((i) => {
    const s = standing(plan, run, i.credit);
    run += i.credit;
    credit[i.tier] += i.credit;
    return { key: i.key, tier: i.tier, credit: i.credit, before: s.before, after: s.after, share: s.share, crossesQuota: s.crossesQuota };
  });
  const at = (n: number) => attainment(plan, n);
  return {
    booked: at(bookedCredit),
    withCommit: at(bookedCredit + credit.commit),
    withStretch: at(bookedCredit + credit.commit + credit.stretch),
    withOpen: at(bookedCredit + credit.commit + credit.stretch + credit.open),
    steps,
    credit,
    leftOut: items.length - live.length,
  };
}

/** How wide a quota bar reads: at least a bit past 100% so the quota mark has
 *  room, wider when the rep lands beyond it (capped, so it never goes thin). */
export function barDomain(peak: number, marks: number[] = []): number {
  const top = Math.max(1, peak, ...marks);
  return Math.min(2, Math.max(1.12, top * 1.04));
}
