/**
 * IOI commission engine — generic, two proven plan shapes.
 *
 * Generalized only as far as the real plans we've seen (per the original
 * spec's "don't guess" rule):
 *  - Toast-style: monthly unit quota, commission as a % of commissionable
 *    deal value, rate SWITCHES to an accelerated % once N units land.
 *  - MarginEdge-style: quarterly ARR quota, commission as N months of MRR,
 *    a RETROACTIVE % bump on the whole period once quota is met.
 * Plus the flat-rate-no-accelerator case. Straight SaaS only — any add-on
 * is bundled into the subscription line, not tracked as its own product.
 */

export type Period = 'month' | 'quarter';
export type QuotaBasis = 'units' | 'arr';
export type CommissionStyle = 'percent' | 'months_of_mrr';
export type AcceleratorStyle = 'none' | 'rate_switch' | 'retro_bump';
export type SubscriptionMode = 'mrr' | 'acv';

/** One tier of a quarterly kicker: cross this % of the quarterly SaaS
 *  target, and the whole quarter's SaaS commission gets this % bump, or,
 *  on a tier with an `amount`, a fixed bonus of that many dollars instead
 *  ("$9,000 at 100% of quota"). */
export type QuarterlyKickerTier = {
  attainmentPct: number;
  /** The % bump. 0 on a fixed-amount tier. */
  kickerPct: number;
  /** A fixed bonus, in dollars. Absent on a percent tier, which is every
   *  plan saved before fixed bonuses existed. */
  amount?: number;
};

/** A tier that pays a fixed amount rather than a share of commission. */
export const isFixedTier = (t: QuarterlyKickerTier) => typeof t.amount === 'number';

/** What reaching `tier` pays, given the quarter's SaaS commission. */
export function kickerTierValue(tier: QuarterlyKickerTier | null, saasCommission: number): number {
  if (!tier) return 0;
  return isFixedTier(tier) ? Math.max(0, tier.amount as number) : saasCommission * (tier.kickerPct / 100);
}

/**
 * A second, independent incentive some real plans stack on top of whatever
 * `accelerator_style` already models — a tiered bonus on cumulative
 * quarterly SaaS attainment, always tracked against the calendar quarter
 * regardless of `plan.period`. One or two tiers rather than an arbitrary
 * list: a single bonus level is the common case, and two is the most any
 * confirmed real plan has used.
 */
export type QuarterlyKicker = {
  /** Quarterly SaaS ARR target — 100% attainment. */
  target: number;
  tiers: [QuarterlyKickerTier] | [QuarterlyKickerTier, QuarterlyKickerTier];
};

export type CompPlan = {
  role_name: string;
  period: Period;
  quota_basis: QuotaBasis;
  /** Units per period, or new ARR $ per period. */
  quota: number;
  commission_style: CommissionStyle;
  /** 'percent': % of commissionable value. 'months_of_mrr': months of MRR. */
  base_rate: number;
  accelerator_style: AcceleratorStyle;
  /** Same basis as quota. Ignored when accelerator_style is 'none'. */
  accelerator_threshold: number;
  /** 'rate_switch': the accelerated rate (same unit as base_rate).
   *  'retro_bump': the % bump applied to the whole period. */
  accelerator_rate: number;
  /** Further steps past the first one above, same style, each starting
   *  higher than the last: "12% past $150,000, 15% past $187,500" is the
   *  first step plus one here. Optional: most plans have a single step, and
   *  plans saved before steps existed have none. See acceleratorSteps(). */
  accelerator_steps?: AcceleratorStep[];
  /** % of one-time revenue that is commissionable ('percent' style): setup,
   *  implementation and services, and hardware too unless the plan pays
   *  hardware a rate of its own (hardware_rate). Counts at the deal's rate,
   *  so it accelerates with it. */
  one_time_weight: number;
  /** A flat % of hardware revenue, never accelerated: "hardware pays a flat
   *  3%". Null or absent when the plan doesn't pay hardware separately, and
   *  hardware is then one-time revenue like any other. See paysHardware(). */
  hardware_rate?: number | null;
  /** v22: the rep sells equipment (hardware, devices) as its own one-time
   *  line. It pays hardware_rate when the plan has one; otherwise it counts
   *  like services, at one_time_weight. See sellsEquipment(). */
  sells_equipment?: boolean;
  /** v22: the company's discount limits, per line (the most off it allows,
   *  0 to 100). Policy, set with the plan; the rep's own targets are apart. */
  limits?: LineLimits;
  /** v24: how the rep reads recurring revenue on screen, ARR or MRR. Display
   *  only: quota, credit and every stored number stay in ARR. See revUnit(). */
  display_unit?: 'arr' | 'mrr';
  /** Optional, independent of accelerator_style — most plans don't have
   *  one. See QuarterlyKicker. */
  quarterly_kicker: QuarterlyKicker | null;
  /** Benchmarking metadata only — never read by calc() or anything else in
   *  this file. Optional; most saved plans won't have it yet. See
   *  COMPANY_SIZE_BANDS below for why size is a band, not a raw headcount. */
  industry: string | null;
  company_size_band: string | null;
};

/** The fixed set of company-size bands a plan can be tagged with — a band,
 *  never a raw headcount, by design: this is the same anonymization
 *  discipline real comp-benchmarking players (Radford, Pave, OpenComp) use.
 *  Cohorts form from bands, never from an exact number or a company name
 *  (which this schema doesn't capture at all). One list, shared by the
 *  plan form and (eventually) whatever reads this column for a cohort
 *  view — never hand-typed in two places to drift apart. */
export const COMPANY_SIZE_BANDS: [string, string][] = [
  ['1-50', '1-50 employees'],
  ['51-200', '51-200 employees'],
  ['201-500', '201-500 employees'],
  ['501-1000', '501-1,000 employees'],
  ['1001-5000', '1,001-5,000 employees'],
  ['5001+', '5,001+ employees'],
];

/** One accelerator step: from `threshold` (in quota's basis), `rate` is the
 *  rate every deal earns ('rate_switch') or the bump on the whole period's
 *  commission ('retro_bump'). A higher step replaces the one below it. */
export type AcceleratorStep = { threshold: number; rate: number };

/** Every accelerator step, the first included, in rising order. Empty without one. */
export function acceleratorSteps(plan: CompPlan): AcceleratorStep[] {
  if (plan.accelerator_style === 'none') return [];
  return [{ threshold: plan.accelerator_threshold, rate: plan.accelerator_rate }, ...(plan.accelerator_steps ?? [])].sort(
    (a, b) => a.threshold - b.threshold,
  );
}

/** The highest step reached at `credit`, as an index into acceleratorSteps(); -1 below the first. */
export function stepIndexAt(steps: AcceleratorStep[], credit: number): number {
  let at = -1;
  steps.forEach((s, i) => {
    if (credit >= s.threshold) at = i;
  });
  return at;
}

export type DealInput = {
  /** One-time charges: setup, implementation, services. */
  oneTime: number;
  subscription: number;
  subMode: SubscriptionMode;
  units: number;
  oneTimeDiscountPct: number;
  subscriptionDiscountPct: number;
  /** Hardware, on a plan that pays it a rate of its own (absent on deals
   *  from before hardware had a line, which is the same as none). */
  hardware?: number;
  hardwareDiscountPct?: number;
};

/** The plan pays hardware its own flat rate. */
export const paysHardware = (plan: CompPlan) => typeof plan.hardware_rate === 'number';

/** The deal has an Equipment line: the rep sells it, or the plan pays it a
 *  rate of its own (which implies they do). */
export const sellsEquipment = (plan: CompPlan) => plan.sells_equipment === true || paysHardware(plan);

/** Per line, a percent: subscription ('software'), services, equipment ('hardware'). */
export type LineLimits = Partial<Record<'software' | 'services' | 'hardware', number>>;

/** Period-to-date position, rebuilt from saved deals. */
export type PeriodToDate = {
  /** Units or discounted ARR booked so far, per quota_basis. */
  creditBooked: number;
  /** Sum of commission at BASE rate (pre-accelerator). */
  commissionBooked: number;
  /** Sum of commission as earned at save time (rate_switch already applied). */
  earnedBooked: number;
  /** Of earnedBooked, what hardware paid at its own flat rate: never part of
   *  commissionBooked, so a retro bump never touches it. Absent means none. */
  hardwareBooked?: number;
  /** Of commissionBooked, the SaaS part: what a percent Quarterly Bonus counts,
   *  before any retro bump. Absent means none. */
  saasBooked?: number;
  /** Changing a booked deal on a rate_switch plan: the credit that came before
   *  it, which is what decides its rate. creditBooked stays the whole period's,
   *  for quota. Absent means everything booked came before. See withoutDeal
   *  (rollover.ts). */
  rateCredit?: number;
};

export type CalcResult = {
  units: number;
  /** Monthly subscription, at list. */
  subMrrList: number;
  subMrr: number;
  subAnnualList: number;
  subAnnual: number;
  /** Commissionable value ('percent' style) at list / after discount. */
  commissionableFull: number;
  commissionable: number;
  /** Commission at base rate, pre-accelerator. */
  commissionBase: number;
  commissionFullBase: number;
  /** Commission as it will actually pay on this deal (accelerator applied),
   *  hardware's flat-rate commission included. */
  commissionEffective: number;
  /** What hardware pays at its own flat rate: in commissionEffective, never
   *  in commissionBase, never accelerated. */
  hardwareCommission: number;
  commissionFullEffective: number;
  /** The SaaS-only slice of commissionEffective — all of it for
   *  months_of_mrr plans (already 100% SaaS by construction), the
   *  proportional share attributable to subscription revenue for percent
   *  plans that blend in one-time. What a quarterly SaaS kicker multiplies
   *  against; kept separate because the blended commissionEffective isn't
   *  otherwise splittable after the fact. */
  saasCommissionEffective: number;
  /** The same slice at the base rate, before any accelerator. */
  saasCommissionBase: number;
  /** retro_bump only: the SaaS part of retroBump, which a percent Quarterly
   *  Bonus counts too. */
  saasRetroBump: number;
  /** The rate shown to the user (percent or months) after accelerator. */
  effectiveRate: number;
  hasDiscount: boolean;
  lost: number;
  customerSavesAnnual: number;
  /** Quota credit this deal adds (units or ARR). */
  credit: number;
  creditFull: number;
  creditAfter: number;
  /** Past an accelerator step before this deal, and after it. */
  wasAccelerated: boolean;
  isAccelerated: boolean;
  /** This deal reaches a higher step than the period was on: the first one,
   *  or, on a plan with several, the next. */
  crossesAccelerator: boolean;
  /** The step reached before this deal, after it, and after it at full
   *  price: indexes into acceleratorSteps(plan), -1 below the first. */
  stepBefore: number;
  step: number;
  stepFull: number;
  /** retro_bump only: extra unlocked on prior deals if this one crosses. */
  retroBump: number;
  /** retro_bump only: what crossing the next step is worth on prior deals right now. */
  crossingWorth: number;
  /** Full price reaches a higher step than the discounted deal does. */
  discountBlocksAccelerator: boolean;
  attained: boolean;
  toQuota: number;
  quotaPct: number;
  totalPayoutImpact: number;
};

const clamp = (n: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, n));

export function calc(plan: CompPlan, deal: DealInput, ptd: PeriodToDate): CalcResult {
  const units = Math.max(1, Math.round(deal.units));
  const dOt = clamp(deal.oneTimeDiscountPct, 0, 100) / 100;
  const dSub = clamp(deal.subscriptionDiscountPct, 0, 100) / 100;

  const subMrrList = deal.subMode === 'acv' ? deal.subscription / 12 : deal.subscription;
  const subMrr = subMrrList * (1 - dSub);
  const subAnnualList = subMrrList * 12;
  const subAnnual = subMrr * 12;

  // Hardware on a plan that pays it its own flat rate stands apart; on any
  // other plan it's one-time revenue like setup, at the one-time weight.
  const split = paysHardware(plan);
  const hwList = Math.max(0, deal.hardware ?? 0);
  const dHw = clamp(deal.hardwareDiscountPct ?? 0, 0, 100) / 100;
  const hwDisc = hwList * (1 - dHw);
  const otList = deal.oneTime + (split ? 0 : hwList);
  const otDisc = deal.oneTime * (1 - dOt) + (split ? 0 : hwDisc);

  const w1 = plan.one_time_weight / 100;
  const commissionableFull = otList * w1 + subAnnualList;
  const commissionable = otDisc * w1 + subAnnual;
  const hwRate = split ? (plan.hardware_rate as number) / 100 : 0;
  const hardwareCommission = hwDisc * hwRate;
  const hardwareCommissionFull = hwList * hwRate;

  const commissionAt = (rate: number, full: boolean) =>
    plan.commission_style === 'percent'
      ? (full ? commissionableFull : commissionable) * (rate / 100)
      : rate * (full ? subMrrList : subMrr);

  const commissionBase = commissionAt(plan.base_rate, false);
  const commissionFullBase = commissionAt(plan.base_rate, true);

  // Quota credit. Discounted ARR counts; units are units.
  const credit = plan.quota_basis === 'units' ? units : subAnnual;
  const creditFull = plan.quota_basis === 'units' ? units : subAnnualList;
  const creditAfter = ptd.creditBooked + credit;

  const steps = acceleratorSteps(plan);
  const rateCredit = ptd.rateCredit ?? ptd.creditBooked;
  const stepBefore = stepIndexAt(steps, rateCredit);
  const step = stepIndexAt(steps, rateCredit + credit);
  const stepFull = stepIndexAt(steps, rateCredit + creditFull);
  const wasAccelerated = stepBefore >= 0;
  const isAccelerated = step >= 0;
  const crossesAccelerator = step > stepBefore;

  let commissionEffective = commissionBase;
  let commissionFullEffective = commissionFullBase;
  let effectiveRate = plan.base_rate;
  let retroBump = 0;
  let saasRetroBump = 0;
  let crossingWorth = 0;

  if (plan.accelerator_style === 'rate_switch' && isAccelerated) {
    effectiveRate = steps[step].rate;
    commissionEffective = commissionAt(effectiveRate, false);
    commissionFullEffective = commissionAt(effectiveRate, true);
  } else if (plan.accelerator_style === 'retro_bump') {
    // A higher step's bump replaces the one below it, on the whole period.
    const bump = (i: number) => (i >= 0 ? steps[i].rate : 0);
    const next = steps[stepBefore + 1];
    crossingWorth = next ? ((next.rate - bump(stepBefore)) / 100) * ptd.commissionBooked : 0;
    if (isAccelerated) {
      const mult = 1 + bump(step) / 100;
      commissionEffective = commissionBase * mult;
      commissionFullEffective = commissionFullBase * mult;
    }
    if (crossesAccelerator) {
      const lift = (bump(step) - bump(stepBefore)) / 100;
      retroBump = lift * ptd.commissionBooked;
      saasRetroBump = lift * (ptd.saasBooked ?? 0);
    }
  }
  // Hardware's flat rate, on top, after any accelerator: it never moves.
  commissionEffective += hardwareCommission;
  commissionFullEffective += hardwareCommissionFull;

  // The proportional slice of commissionEffective attributable to
  // subscription revenue — for months_of_mrr plans commissionEffective is
  // already 100% SaaS, no split needed. For percent plans that blend in
  // one-time at some weight, split by the same ratio the blend was built
  // from, so it carries through whatever accelerator effect already
  // applied above.
  const rateCommission = commissionEffective - hardwareCommission;
  const saasShare = plan.commission_style === 'months_of_mrr' ? 1 : commissionable > 0 ? subAnnual / commissionable : 0;
  const saasCommissionEffective = rateCommission * saasShare;
  const saasCommissionBase = commissionBase * saasShare;

  const hasDiscount = dOt > 0 || dSub > 0 || (hwList > 0 && dHw > 0);
  const lost = commissionFullEffective - commissionEffective;
  const customerSavesAnnual = deal.oneTime * dOt + hwList * dHw + subAnnualList * dSub;

  const discountBlocksAccelerator = stepFull > step;

  const attained = creditAfter >= plan.quota;
  const toQuota = Math.max(0, plan.quota - creditAfter);
  const quotaPct = plan.quota > 0 ? Math.min(100, Math.round((creditAfter / plan.quota) * 100)) : 0;

  return {
    units,
    subMrrList,
    subMrr,
    subAnnualList,
    subAnnual,
    commissionableFull,
    commissionable,
    commissionBase,
    commissionFullBase,
    commissionEffective,
    commissionFullEffective,
    hardwareCommission,
    saasCommissionEffective,
    saasCommissionBase,
    saasRetroBump,
    effectiveRate,
    hasDiscount,
    lost,
    customerSavesAnnual,
    credit,
    creditFull,
    creditAfter,
    wasAccelerated,
    isAccelerated,
    crossesAccelerator,
    stepBefore,
    step,
    stepFull,
    retroBump,
    crossingWorth,
    discountBlocksAccelerator,
    attained,
    toQuota,
    quotaPct,
    totalPayoutImpact: commissionEffective + retroBump,
  };
}

/** Period-level payout from saved deals. Retro bumps are applied here. */
export function periodSummary(plan: CompPlan, ptd: PeriodToDate) {
  const steps = acceleratorSteps(plan);
  const at = stepIndexAt(steps, ptd.creditBooked);
  const accelerated = at >= 0;
  const step = accelerated ? steps[at] : null;
  const next = steps[at + 1] ?? null;
  const attained = ptd.creditBooked >= plan.quota;
  const retro = plan.accelerator_style === 'retro_bump';
  const payout = retro && step ? ptd.commissionBooked * (1 + step.rate / 100) + (ptd.hardwareBooked ?? 0) : ptd.earnedBooked;
  return {
    accelerated,
    attained,
    /** The step reached, and the next one up (the first, below it). */
    step,
    next,
    /** Only once past more than one step. */
    stepNumber: at + 1,
    toQuota: Math.max(0, plan.quota - ptd.creditBooked),
    /** To the next step up; 0 past the last. */
    toAccelerator: next ? Math.max(0, next.threshold - ptd.creditBooked) : 0,
    quotaPct: plan.quota > 0 ? Math.min(100, Math.round((ptd.creditBooked / plan.quota) * 100)) : 0,
    payout,
    /** retro_bump: the bump already earned (once past a step) or what the first would unlock. */
    acceleratorValue: retro ? (((step ?? next)?.rate ?? 0) / 100) * ptd.commissionBooked : 0,
  };
}

/** What a stored deal says it was paid. */
type PaidRow = { commission_base: number; commission_earned: number; hardware_commission?: number; saas_commission?: number };

/** A stored deal's SaaS commission at its base rate. saas_commission is saved
 *  as the deal was paid then, so any bump in it comes back out. */
export function saasBaseOf(d: PaidRow): number {
  const paid = d.commission_earned - (d.hardware_commission ?? 0);
  return paid > 0 ? ((d.saas_commission ?? 0) * d.commission_base) / paid : 0;
}

/** Rebuild a period-to-date position from stored deal rows. */
export function periodToDateFrom(rows: (PaidRow & { quota_credit: number })[]): PeriodToDate {
  return {
    creditBooked: rows.reduce((s, d) => s + d.quota_credit, 0),
    commissionBooked: rows.reduce((s, d) => s + d.commission_base, 0),
    earnedBooked: rows.reduce((s, d) => s + d.commission_earned, 0),
    hardwareBooked: rows.reduce((s, d) => s + (d.hardware_commission ?? 0), 0),
    saasBooked: rows.reduce((s, d) => s + saasBaseOf(d), 0),
  };
}

/** Calendar-quarter aggregate for the kicker — always scoped to the real
 *  quarter via startOfPeriod('quarter'), independent of plan.period. A
 *  sibling to PeriodToDate rather than a 4th field on it: PeriodToDate is
 *  used unconditionally everywhere, and most plans have no kicker to make
 *  a quarterly figure meaningful. */
export type QuarterToDate = {
  /** Discounted new ARR booked this calendar quarter, all deals. */
  saasArrBooked: number;
  /** SaaS commission this quarter, which a percent Quarterly Bonus pays on:
   *  after a retro bump, on every deal in the period it was reached in.
   *  See quarterPosition. */
  saasCommissionBooked: number;
};

export function quarterToDateFrom(
  rows: { arr: number; saas_commission: number }[],
): QuarterToDate {
  return {
    saasArrBooked: rows.reduce((s, d) => s + d.arr, 0),
    saasCommissionBooked: rows.reduce((s, d) => s + d.saas_commission, 0),
  };
}

/** The highest tier reached at this ARR attainment, or null below Tier 1. */
export function kickerTierAt(kicker: QuarterlyKicker, arrBooked: number): QuarterlyKickerTier | null {
  if (kicker.target <= 0) return null;
  const pct = (arrBooked / kicker.target) * 100;
  return [...kicker.tiers].sort((a, b) => b.attainmentPct - a.attainmentPct).find((t) => pct >= t.attainmentPct) ?? null;
}

/** Quarter-level kicker status — the toAccelerator/quotaPct analogue of
 *  periodSummary(), for the second, independent metric. */
export function quarterlyKickerSummary(plan: CompPlan, qtd: QuarterToDate) {
  const kicker = plan.quarterly_kicker;
  if (!kicker) return null;
  const attainmentPct = kicker.target > 0 ? (qtd.saasArrBooked / kicker.target) * 100 : 0;
  const tier = kickerTierAt(kicker, qtd.saasArrBooked);
  const nextTier = [...kicker.tiers].sort((a, b) => a.attainmentPct - b.attainmentPct).find((t) => t.attainmentPct > attainmentPct) ?? null;
  return {
    tier,
    attainmentPct,
    bumpValue: kickerTierValue(tier, qtd.saasCommissionBooked),
    nextTier,
    toNextTierArr: nextTier ? Math.max(0, (kicker.target * nextTier.attainmentPct) / 100 - qtd.saasArrBooked) : 0,
  };
}

// ── Where a rep starts ───────────────────────────────────────────────────────

/**
 * What a rep had already booked before they started using IOI: their real
 * starting point, entered by them, so where they stand reflects the period
 * they're actually in rather than starting from zero. Never filed with plan
 * records; it lives with the working plan (the browser, or the account).
 *
 * Tied to the period it was entered for and ignored once that period ends.
 */
export type Opening = {
  /** periodKey of the plan's own period when this was entered: '2026-10' or '2026-Q4'. */
  periodKey: string;
  /** Quota credit already booked that period: units or new ARR, per quota_basis. */
  credit: number;
  /** periodKey('quarter') when this was entered. */
  quarterKey: string;
  /** New ARR already booked that calendar quarter, for a quarterly bonus, when
   *  it had to be asked for separately (see needsQuarterArr). */
  quarterArr: number | null;
  /** The rep answered the starting-point question for this period, even with
   *  nothing to add. Absent on openings saved before it existed, where a
   *  credit or quarter ARR above zero is the answer. See openingAnswered. */
  entered?: boolean;
  /** Points added to (or taken off) the plan's rate this period, from the
   *  rate on the rep's own commission statement: a monthly referral or MBO
   *  adjustment the plan document can't know in advance. Percent plans only.
   *  See planForPeriod. */
  rateAdjust?: number | null;
};

/** Whether the rep has told IOI what they'd booked before it, this period. */
export function openingAnswered(o: Opening | null): boolean {
  return Boolean(o && (o.entered || o.credit > 0 || (o.quarterArr ?? 0) > 0));
}

/** The rate a percent plan pays once a step is reached: the step's own rate,
 *  or, on a retro bump, the base rate lifted by the bump. */
export function stepRatePct(plan: CompPlan, step: AcceleratorStep): number {
  return plan.accelerator_style === 'retro_bump' ? plan.base_rate * (1 + step.rate / 100) : step.rate;
}

/**
 * The plan as it pays this period: every rate moved by the period's
 * adjustment (Opening.rateAdjust), in points, the way a statement shows it.
 * 8.26% base and 10.26% accelerated with +1 point become 9.26% and 11.26%.
 * A retro bump is re-expressed so the accelerated rate moves by the same
 * points, not by the bump's percent of them. Plans paid in months of MRR,
 * and hardware's flat rate, aren't touched.
 */
export function planForPeriod(plan: CompPlan, o: Opening | null): CompPlan {
  const adj = o?.rateAdjust ?? 0;
  if (!adj || plan.commission_style !== 'percent') return plan;
  const base = Math.max(0, plan.base_rate + adj);
  if (!(base > 0)) return plan;
  const lift = (s: AcceleratorStep): AcceleratorStep =>
    plan.accelerator_style === 'retro_bump'
      ? { threshold: s.threshold, rate: ((stepRatePct(plan, s) + adj) / base - 1) * 100 }
      : { threshold: s.threshold, rate: Math.max(0, s.rate + adj) };
  const first = lift({ threshold: plan.accelerator_threshold, rate: plan.accelerator_rate });
  return {
    ...plan,
    base_rate: base,
    accelerator_rate: plan.accelerator_style === 'none' ? plan.accelerator_rate : first.rate,
    accelerator_steps: plan.accelerator_steps?.map(lift),
  };
}

/** What a person types: the keys are stamped when it's saved. */
export type OpeningInput = { credit: number; quarterArr: number | null };

/** A plan with a quarterly bonus whose own quota isn't already the quarter's ARR
 *  needs the quarter's ARR asked for on its own. */
export function needsQuarterArr(plan: CompPlan): boolean {
  return Boolean(plan.quarterly_kicker) && !(plan.quota_basis === 'arr' && plan.period === 'quarter');
}

/** Base-rate commission on new ARR, by the plan's own rules: what ARR booked
 *  before IOI is counted at, since IOI never saw those deals. */
function commissionOnArr(plan: CompPlan, arr: number): number {
  return plan.commission_style === 'percent' ? (arr * plan.base_rate) / 100 : (arr / 12) * plan.base_rate;
}

/** The quarter's ARR a starting point stands for. */
export function openingQuarterArr(plan: CompPlan, o: Opening): number {
  if (o.quarterArr !== null) return o.quarterArr;
  return plan.quota_basis === 'arr' && plan.period === 'quarter' ? o.credit : 0;
}

/** The period's position with the starting point added, when it was entered
 *  for this period (`key`). Units carry no dollars, so a units starting point
 *  moves the accelerator but adds no commission. */
export function withPeriodOpening(plan: CompPlan, ptd: PeriodToDate, o: Opening | null, key: string): PeriodToDate {
  if (!o || o.periodKey !== key || !(o.credit > 0)) return ptd;
  const commission = plan.quota_basis === 'arr' ? commissionOnArr(plan, o.credit) : 0;
  // Only as much as the quarter counts too (withQuarterOpening).
  const saas = plan.quota_basis === 'arr' ? commissionOnArr(plan, Math.min(o.credit, openingQuarterArr(plan, o))) : 0;
  return {
    ...ptd,
    saasBooked: (ptd.saasBooked ?? 0) + saas,
    creditBooked: ptd.creditBooked + o.credit,
    commissionBooked: ptd.commissionBooked + commission,
    earnedBooked: ptd.earnedBooked + commission,
  };
}

/** The quarter's position with the starting point added, when it was entered
 *  for this quarter (`key`). */
export function withQuarterOpening(plan: CompPlan, qtd: QuarterToDate, o: Opening | null, key: string): QuarterToDate {
  if (!o || o.quarterKey !== key) return qtd;
  const arr = openingQuarterArr(plan, o);
  if (!(arr > 0)) return qtd;
  return {
    saasArrBooked: qtd.saasArrBooked + arr,
    saasCommissionBooked: qtd.saasCommissionBooked + commissionOnArr(plan, arr),
  };
}

/** A period's SaaS commission as that period pays it: its base commission with
 *  the retro bump it has reached. Null on any other plan, where each deal's
 *  own stored figure is already what it pays. */
export function saasPaid(plan: CompPlan, ptd: PeriodToDate): number | null {
  if (plan.accelerator_style !== 'retro_bump') return null;
  const step = periodSummary(plan, ptd).step;
  return (ptd.saasBooked ?? 0) * (1 + (step?.rate ?? 0) / 100);
}

/**
 * The quarter's position from its deals, grouped by the plan's own periods
 * (three months, or the one quarter), with the starting point added.
 *
 * ASSUMPTION: a percent Quarterly Bonus pays on commission after a retro
 * bump, not before it. Plans don't always say which. So every deal in a period
 * that reached its accelerator counts at the bumped rate, whichever side of
 * the line it was booked on, and the order deals were booked in never changes
 * the bonus. A flat-dollar bonus doesn't read commission, so this never
 * affects it.
 *
 * `plan` on a period is the plan as it read then, where that's known.
 */
export function quarterPosition(
  plan: CompPlan,
  periods: { key: string; plan?: CompPlan; rows: (PaidRow & { quota_credit: number; arr: number; saas_commission: number })[] }[],
  saved: Opening | null,
  quarterKey: string,
): QuarterToDate {
  const qtd = withQuarterOpening(plan, quarterToDateFrom(periods.flatMap((p) => p.rows)), saved, quarterKey);
  if (plan.accelerator_style !== 'retro_bump') return qtd;
  let saas = qtd.saasCommissionBooked;
  for (const { key, plan: own = plan, rows } of periods) {
    const paying = planForPeriod(own, currentOpening(saved, key));
    // Swap what was saved deal by deal for what the period pays.
    const saved0 = withPeriodOpening(plan, { ...periodToDateFrom([]), saasBooked: 0 }, saved, key).saasBooked ?? 0;
    const asSaved = rows.reduce((n, d) => n + d.saas_commission, 0) + saved0;
    saas += (saasPaid(paying, withPeriodOpening(paying, periodToDateFrom(rows), saved, key)) ?? 0) - asSaved;
  }
  return { ...qtd, saasCommissionBooked: saas };
}

/** The quarter with one more deal closed in it, any retro bump it unlocks on
 *  the period's earlier deals included. */
export function addToQuarter(q: QuarterToDate, r: CalcResult): QuarterToDate {
  return {
    saasArrBooked: q.saasArrBooked + r.subAnnual,
    saasCommissionBooked: q.saasCommissionBooked + r.saasCommissionEffective + r.saasRetroBump,
  };
}

/** The starting point that applies right now, or null once its period has passed. */
export function currentOpening(o: Opening | null, key: string): Opening | null {
  return o && o.periodKey === key ? o : null;
}

/**
 * The deal the deal page opens on for a plan of the rep's own, sized from
 * where they really stand (`creditBooked`). When the accelerator is within
 * one deal's reach, a deal that crosses it, with room to discount on ARR
 * plans: the moment worth seeing on your own numbers. Otherwise a deal a
 * quarter of the way to it. Never saved anywhere; it's what the builder
 * shows until the rep types their own deal.
 */
export function starterDeal(plan: CompPlan, creditBooked: number): DealInput {
  // The next accelerator step up from here, or the quota without one (or past the last).
  const next = acceleratorSteps(plan).find((s) => s.threshold > creditBooked);
  const target = Math.max(1, next ? next.threshold : plan.accelerator_style !== 'none' ? plan.accelerator_threshold : plan.quota);
  const typical = target * 0.25;
  const gap = Math.max(0, target - creditBooked);
  const withinReach = gap > 0 && gap <= typical * 1.2;
  const credit = withinReach ? (plan.quota_basis === 'arr' ? gap * 1.2 : gap) : typical;

  if (plan.quota_basis === 'units') {
    const units = Math.max(1, Math.ceil(credit - 1e-9));
    // A unit's dollar size isn't in a units plan's own numbers. A quarterly
    // bonus gives one real signal, its ARR target, so size units off it
    // (assuming the unit quota roughly maps to that target); otherwise $500
    // a month is a plain placeholder nothing else derives from.
    const unitsPerQuarter = plan.period === 'month' ? plan.quota * 3 : plan.quota;
    const perUnitMrr =
      plan.quarterly_kicker && plan.quarterly_kicker.target > 0 && unitsPerQuarter > 0
        ? Math.max(100, Math.round(plan.quarterly_kicker.target / unitsPerQuarter / 12))
        : 500;
    const size = units * perUnitMrr;
    return { oneTime: size, subscription: size, subMode: 'mrr', units, oneTimeDiscountPct: 0, subscriptionDiscountPct: 0 };
  }
  // Rounded up, so a deal meant to cross never lands a dollar short.
  const mrr = Math.max(1, Math.ceil(credit / 12));
  return { oneTime: mrr, subscription: mrr, subMode: 'mrr', units: 1, oneTimeDiscountPct: 0, subscriptionDiscountPct: 0 };
}

// ── Quotes ───────────────────────────────────────────────────────────────────

/**
 * A deal the rep is still working: saved so they can come back to it, and
 * counted in what their open quotes would add up to. Not booked; booking one
 * turns it into a deal and takes it off the list.
 */
export type Quote = {
  id: string;
  /** The rep's own label; may be empty. */
  name: string;
  deal: DealInput;
  createdAt: string;
  updatedAt: string;
  /** v17: the account it belongs to (one buyer, several deals), if any. */
  accountId?: string | null;
  /** v17: the rep's own call on it this period. */
  forecast?: Forecast | null;
  /** The rep's own call, as saved (after a new period clears an old one).
   *  `forecast` is what counts: this, unless the close date is past the
   *  period, which makes it 'next'. See withCloseDate (closeout.ts). */
  call?: Forecast | null;
  /** v24: when the rep expects it to close, 'YYYY-MM-DD'. */
  closeDate?: string | null;
  /** v24: how many times its close was pushed later. */
  closePushes?: number;
  /** v23: it was already open when this period began. */
  carried?: boolean;
  /** v23: the call the rep made on it in an earlier period. A call is about
   *  one period, so a new one starts blank and this is what it said. */
  lastCall?: Forecast | null;
  /** v21: a sign-by offer on it: good until `expires` ('YYYY-MM-DD'), then
   *  the quote goes back to `original`. */
  offer?: { expires: string; original: DealInput } | null;
};

/** The rep's call on an open quote: closes this period for sure, only if
 *  things break right, or not this period. */
export type Forecast = 'commit' | 'stretch' | 'next';
export const FORECASTS: Forecast[] = ['commit', 'stretch', 'next'];

/** Why a quote was lost (v18), when the rep says. */
export type LostReason = 'price' | 'competitor' | 'no_decision' | 'timing' | 'other';
export const LOST_REASONS: { key: LostReason; label: string }[] = [
  { key: 'price', label: 'Price' },
  { key: 'competitor', label: 'Competitor' },
  { key: 'no_decision', label: 'No decision' },
  { key: 'timing', label: 'Timing' },
  { key: 'other', label: 'Other' },
];

/**
 * One buyer with several deals (v17 deal_accounts): the locations of a
 * restaurant group, the offices of a firm. `oneDecision` means they all
 * close or none do; otherwise each deal is decided on its own.
 */
export type DealAccount = { id: string; name: string; oneDecision: boolean };

export type Pipeline = {
  count: number;
  /** Everything they'd pay, each landing on top of the ones before. */
  commission: number;
  /** The part of `commission` that's a retroactive bump on deals already
   *  closed (retro_bump plans), rather than commission on the quotes. */
  unlocked: number;
  creditAfter: number;
  /** Past an accelerator step once they all land. */
  accelerated: boolean;
  /** ...a higher one than before they did. */
  crossesAccelerator: boolean;
  /** The next step up once they all land, if there is one. */
  next: AcceleratorStep | null;
  /** The quarterly bonus once they all land, when the plan has one. */
  kicker: ReturnType<typeof quarterlyKickerSummary>;
};

/**
 * What a set of open quotes adds up to if they all close as quoted, in the
 * order given, each against the position the ones before it leave: so a later
 * quote that crosses the accelerator pays (and unlocks) what it really would.
 */
export function pipeline(plan: CompPlan, ptd: PeriodToDate, qtd: QuarterToDate | null, deals: DealInput[]): Pipeline {
  let p = ptd;
  let q = qtd;
  let commission = 0;
  let unlocked = 0;
  for (const deal of deals) {
    const r = calc(plan, deal, p);
    commission += r.totalPayoutImpact;
    unlocked += r.retroBump;
    p = {
      creditBooked: p.creditBooked + r.credit,
      commissionBooked: p.commissionBooked + r.commissionBase,
      earnedBooked: p.earnedBooked + r.commissionEffective,
      hardwareBooked: (p.hardwareBooked ?? 0) + r.hardwareCommission,
      saasBooked: (p.saasBooked ?? 0) + r.saasCommissionBase,
    };
    if (q) q = addToQuarter(q, r);
  }
  const steps = acceleratorSteps(plan);
  const before = stepIndexAt(steps, ptd.creditBooked);
  const after = stepIndexAt(steps, p.creditBooked);
  return {
    count: deals.length,
    commission,
    unlocked,
    creditAfter: p.creditBooked,
    accelerated: after >= 0,
    crossesAccelerator: after > before,
    next: steps[after + 1] ?? null,
    kicker: q ? quarterlyKickerSummary(plan, q) : null,
  };
}

// ── Period helpers ───────────────────────────────────────────────────────────

export function startOfPeriod(period: Period, now = new Date()): Date {
  return period === 'quarter'
    ? new Date(now.getFullYear(), Math.floor(now.getMonth() / 3) * 3, 1)
    : new Date(now.getFullYear(), now.getMonth(), 1);
}

/** The UTC-instant offset (in minutes) between `date` and how `timeZone`
 *  reads that same instant — evaluated at `date` itself, not cached, so
 *  DST transitions resolve correctly on either side of the change. */
/** Midday on a 'YYYY-MM-DD' day in the rep's zone: a booked date stored as
 *  a moment that falls on that day wherever it's read from in that zone. */
export function middayInZone(ymd: string, timeZone: string): Date {
  const [y, m, d] = ymd.split('-').map(Number);
  const guess = Date.UTC(y, m - 1, d, 12);
  return new Date(guess - utcOffsetMinutes(new Date(guess), timeZone) * 60000);
}

function utcOffsetMinutes(date: Date, timeZone: string): number {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat('en-US', {
      timeZone, hourCycle: 'h23',
      year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit',
    })
      .formatToParts(date)
      .map((p) => [p.type, p.value]),
  );
  const asUTC = Date.UTC(+parts.year, +parts.month - 1, +parts.day, +parts.hour, +parts.minute, +parts.second);
  return (asUTC - date.getTime()) / 60000;
}

/**
 * `startOfPeriod`'s server-side counterpart: the rep's own calendar, not
 * the server's. `startOfPeriod` above reads `now`'s LOCAL getters, which
 * is exactly right in the browser (demo.ts) — the runtime's local zone
 * already is the visitor's. It's wrong on the server, where "local" means
 * Vercel's UTC: a rep closing a deal at 9pm Eastern on the last day of the
 * month — already past midnight UTC — would have it silently counted
 * toward next month instead of the one they were racing to hit. This
 * computes "today" from `timeZone` (the rep's own, via a client-set
 * cookie — see queries.ts) instead of the runtime's, then finds the exact
 * UTC instant that midnight-on-the-1st corresponds to THERE, so the
 * Supabase `created_at >= since` filter lines up with the rep's own
 * calendar regardless of what timezone the query happens to run in. */
export function startOfPeriodInZone(period: Period, timeZone: string, now = new Date()): Date {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat('en-US', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' })
      .formatToParts(now)
      .map((p) => [p.type, p.value]),
  );
  const year = +parts.year;
  const month = +parts.month - 1;
  const startMonth = period === 'quarter' ? Math.floor(month / 3) * 3 : month;
  const guessUTC = Date.UTC(year, startMonth, 1);
  const offsetMin = utcOffsetMinutes(new Date(guessUTC), timeZone);
  return new Date(guessUTC - offsetMin * 60000);
}

export function periodLabel(period: Period, d = new Date()): string {
  return period === 'quarter'
    ? `Q${Math.floor(d.getMonth() / 3) + 1} ${d.getFullYear()}`
    : d.toLocaleDateString('en-US', { month: 'long', year: 'numeric' });
}

export function periodOf(period: Period, iso: string): string {
  return periodLabel(period, new Date(iso));
}

/** A stable name for the period a date falls in: '2026-10', or '2026-Q4' for a
 *  quarter. Local time, like startOfPeriod: right in the browser. */
export function periodKey(period: Period, d = new Date()): string {
  return keyFor(period, d.getFullYear(), d.getMonth());
}

/** periodKey in the rep's own time zone, for the server (see startOfPeriodInZone). */
export function periodKeyInZone(period: Period, timeZone: string, now = new Date()): string {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat('en-US', { timeZone, year: 'numeric', month: '2-digit' }).formatToParts(now).map((p) => [p.type, p.value]),
  );
  return keyFor(period, +parts.year, +parts.month - 1);
}

export type Calendar = {
  /** Today in the rep's zone, 'YYYY-MM-DD'. */
  today: string;
  /** First day of the plan's period, 'YYYY-MM-DD'. */
  periodStart: string;
  /** First day of the period before it: how far back a late booking can reach. */
  lastStart: string;
  /** Days left in the plan's period, today included. */
  daysLeft: number;
  /** Days left in the calendar quarter, today included. */
  quarterDaysLeft: number;
};

/** Where today sits in the period and the quarter, in the rep's own zone. */
export function calendarInZone(period: Period, timeZone: string, now = new Date()): Calendar {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat('en-US', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' })
      .formatToParts(now)
      .map((p) => [p.type, p.value]),
  );
  const y = +parts.year;
  const m = +parts.month - 1;
  const d = +parts.day;
  const ymd = (yy: number, mm: number, dd: number) => `${yy}-${String(mm + 1).padStart(2, '0')}-${String(dd).padStart(2, '0')}`;
  const dayNum = (yy: number, mm: number, dd: number) => Date.UTC(yy, mm, dd) / 86400000;
  const qStart = Math.floor(m / 3) * 3;
  const monthEnd = dayNum(y, m + 1, 0);
  const quarterEnd = dayNum(y, qStart + 3, 0);
  const todayN = dayNum(y, m, d);
  return {
    today: ymd(y, m, d),
    periodStart: ymd(y, period === 'quarter' ? qStart : m, 1),
    // Date.UTC rolls a negative month back into the year before.
    lastStart: (() => {
      const l = new Date(Date.UTC(y, (period === 'quarter' ? qStart : m) - (period === 'quarter' ? 3 : 1), 1));
      return ymd(l.getUTCFullYear(), l.getUTCMonth(), 1);
    })(),
    daysLeft: (period === 'quarter' ? quarterEnd : monthEnd) - todayN + 1,
    quarterDaysLeft: quarterEnd - todayN + 1,
  };
}

function keyFor(period: Period, year: number, month: number): string {
  return period === 'quarter' ? `${year}-Q${Math.floor(month / 3) + 1}` : `${year}-${String(month + 1).padStart(2, '0')}`;
}

// ── Presets ──────────────────────────────────────────────────────────────────

export type Preset = { id: string; name: string; blurb: string; plan: CompPlan };

export const PRESETS: Preset[] = [
  {
    id: 'arr-retro',
    name: 'Quarterly ARR · retroactive accelerator',
    blurb:
      'Earn N months of MRR per deal. Cross the ARR quota and a % bump applies to the whole quarter, past deals included.',
    plan: {
      role_name: 'Account Executive',
      period: 'quarter',
      quota_basis: 'arr',
      quota: 100000,
      commission_style: 'months_of_mrr',
      base_rate: 2,
      accelerator_style: 'retro_bump',
      accelerator_threshold: 100000,
      accelerator_rate: 25,
      one_time_weight: 0,
      quarterly_kicker: null,
      industry: null,
      company_size_band: null,
    },
  },
  {
    id: 'units-switch',
    name: 'Monthly units · rate accelerator',
    blurb:
      'Commission is a % of commissionable deal value. Hit quota and every deal that month earns the accelerated rate. One-time services and equipment count at 40%.',
    plan: {
      role_name: 'Senior AE',
      period: 'month',
      quota_basis: 'units',
      quota: 8,
      commission_style: 'percent',
      base_rate: 7,
      accelerator_style: 'rate_switch',
      accelerator_threshold: 8,
      accelerator_rate: 9.5,
      one_time_weight: 40,
      quarterly_kicker: null,
      industry: null,
      company_size_band: null,
    },
  },
  {
    id: 'flat',
    name: 'Flat rate · no accelerator',
    blurb: 'A straight % of commissionable value, every deal, all period long. Quota tracked, no rate change.',
    plan: {
      role_name: 'Account Executive',
      period: 'month',
      quota_basis: 'arr',
      quota: 40000,
      commission_style: 'percent',
      base_rate: 10,
      accelerator_style: 'none',
      accelerator_threshold: 0,
      accelerator_rate: 0,
      one_time_weight: 50,
      quarterly_kicker: null,
      industry: null,
      company_size_band: null,
    },
  },
];

// The demo's front door: a monthly unit quota with a forward rate-switch,
// not the quarterly ARR retroactive-bump shape — closer to a real,
// structurally complex comp plan (weighted revenue types, a separate
// quota metric) than a single-number plan with one surprising mechanic.
//
// Carries its own quarterly_kicker — the preset itself stays null, this is
// the one demo instance that shows the cross-effect: a subscription
// discount that costs nothing on the monthly accelerator (crossesAccelerator
// is driven by units here, not $) can still drop quarterly SaaS attainment
// below a tier. Sized against DEMO_PTD/DEMO_QTD below and SAMPLE in
// opening.ts: see those if these numbers ever need to move.
// 15%/20% -> 70%/85% (a prior pass) read as unrealistic for the percentage
// itself — real accelerator/SPIFF kickers don't run that high. The better
// lever is the dollar base kickerPct multiplies against: every $ amount in
// demo.ts's seeded deals and opening.ts's SAMPLE deal is scaled 3x from
// this file's original numbers (units, discount percentages, and this
// plan's own quota/rates untouched), and this target scales the same 3x
// (180,000 -> 540,000) so attainmentPct — a ratio of two things both
// scaled by the same factor — comes out byte-identical to before:
// 105.977% resting, crossing at 24.42% subscription discount, 103.977% at
// 50%, all unchanged. kickerPct only needed to move from 15/20 to a still-
// plausible 25/30 on top of that 3x base to clear $10,000 at rest
// ($10,780.92). DEMO_PTD/DEMO_QTD below and opening.ts's SAMPLE carry
// the matching 3x; they all have to move together or this ratio drifts.
export const DEMO_PLAN: CompPlan = {
  ...PRESETS.find((p) => p.id === 'units-switch')!.plan,
  quarterly_kicker: {
    target: 540000,
    tiers: [
      { attainmentPct: 105, kickerPct: 25 },
      { attainmentPct: 130, kickerPct: 30 },
    ],
  },
};

/**
 * Where the sample's rep stands: 6 of 8 units into the month (one deal from
 * the accelerator) and 102% of the Quarterly Bonus target, close enough that
 * a discount on the sample deal decides it. Fixed numbers rather than a
 * script of dated deals, so the sample never depends on today's date: it
 * once seeded a quarter of history that, early in a quarter, either counted
 * twice or showed deals from the previous quarter.
 */
export const DEMO_PTD: PeriodToDate = { creditBooked: 6, commissionBooked: 11068.68, earnedBooked: 11068.68 };
export const DEMO_QTD: QuarterToDate = { saasArrBooked: 550674, saasCommissionBooked: 41071.68 };
