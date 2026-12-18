import { paysHardware, periodSummary, periodToDateFrom, sellsEquipment, type CompPlan, type PeriodToDate } from '@/lib/calc';
import type { DealRow } from '@/lib/queries';

/** The lines a deal's discounts fall on. */
export type Line = 'software' | 'services' | 'hardware';

/** The rep's own discount ceilings, per line, in percent: the most they mean
 *  to give. Their rule, not the company's approval limits. */
export type Targets = Partial<Record<Line, number>>;

export const LINES: Line[] = ['software', 'services', 'hardware'];

/** What the rep usually gives, per line: the average discount in percent. */
export type Usual = Partial<Record<Line, number>>;

/** One line's last 90 days: how many deals sold it, how many gave it away
 *  (90% off or more), and the commission those discounts cost. */
export type LineStat = { n: number; full: number; cost: number };
export type LineStats = Partial<Record<Line, LineStat>>;

/** A line given away on at least three deals and at least half of them: a
 *  reflex, where a comparison to the rep's own average says nothing. */
export const isReflex = (s: LineStat | undefined): s is LineStat => Boolean(s && s.full >= 3 && s.full / s.n >= 0.5);

/**
 * What each line's discounts added up to over the last `days` days: the
 * running total no single deal shows. A line needs `min` deals that sold it.
 */
export function lineStats(plan: CompPlan, deals: DealRow[], today: string, days = 90, min = 3): LineStats {
  const [y, m, d] = today.split('-').map(Number);
  const cutoff = new Date(Date.UTC(y, m - 1, d - days)).toISOString().slice(0, 10);
  const out: LineStats = {};
  for (const line of LINES) {
    let n = 0;
    let full = 0;
    let cost = 0;
    for (const deal of deals) {
      if (deal.kind === 'upsell' || deal.created_at.slice(0, 10) < cutoff) continue;
      const o = offByLine(plan, deal)[line];
      if (!(o.list > 0)) continue;
      n += 1;
      if (o.off / o.list >= 0.9) full += 1;
      cost += lostByLine(plan, deal)[line];
    }
    if (n >= min) out[line] = { n, full, cost };
  }
  return out;
}

/**
 * The rep's habit: each line's average discount (by dollars) over the
 * booked deals of the last `days` days, as the thing to measure the next
 * quote against when they haven't set a ceiling of their own. A line needs
 * `min` deals that sold it, or the average is only a guess.
 */
export function usualDiscounts(plan: CompPlan, deals: DealRow[], today: string, days = 90, min = 3): Usual {
  const [y, m, d] = today.split('-').map(Number);
  const cutoff = new Date(Date.UTC(y, m - 1, d - days)).toISOString().slice(0, 10);
  const out: Usual = {};
  for (const line of LINES) {
    let list = 0;
    let off = 0;
    let n = 0;
    for (const deal of deals) {
      if (deal.kind === 'upsell' || deal.created_at.slice(0, 10) < cutoff) continue;
      const o = offByLine(plan, deal)[line];
      if (!(o.list > 0)) continue;
      list += o.list;
      off += o.off;
      n += 1;
    }
    if (n >= min && list > 0) out[line] = Math.round((off / list) * 100);
  }
  return out;
}

/** Targets as stored (comp_plans.targets), cleaned. Anything odd is dropped. */
export function parseTargets(v: unknown): Targets {
  const out: Targets = {};
  if (!v || typeof v !== 'object') return out;
  for (const line of LINES) {
    const n = (v as Record<string, unknown>)[line];
    if (typeof n === 'number' && Number.isFinite(n) && n >= 0 && n <= 100) out[line] = Math.round(n * 10) / 10;
  }
  return out;
}

/**
 * What each line's discount cost, from the deal's stored total
 * (money_left_on_table). On a percent plan every line pays the same rate on
 * its commissionable dollars, so the total splits by the commissionable
 * dollars each discount took off: a year of subscription, one-time at the
 * plan's weight. Hardware on its own flat rate is its own slice, worked out
 * exactly. A plan paid in months of MRR pays on the subscription only.
 */
export function lostByLine(plan: CompPlan, d: DealRow): Record<Line, number> {
  // Equipment on a rate of its own is its own slice; sold without one, it's
  // one-time dollars like services, in the same pool.
  const own = paysHardware(plan);
  const hwRate = own ? (plan.hardware_rate as number) / 100 : 0;
  const hwOff = (d.hardware_amount ?? 0) * ((d.hardware_discount_pct ?? 0) / 100);
  const hwOwn = own ? Math.min(d.money_left_on_table, hwOff * hwRate) : 0;
  const rest = Math.max(0, d.money_left_on_table - hwOwn);
  if (plan.commission_style !== 'percent') return { software: rest, services: 0, hardware: hwOwn };
  const off = offByLine(plan, d);
  const w = plan.one_time_weight / 100;
  const subOff = off.software.off;
  const svcOff = off.services.off * w;
  const hwPool = own ? 0 : off.hardware.off * w;
  const total = subOff + svcOff + hwPool;
  if (!(total > 0)) return { software: rest, services: 0, hardware: hwOwn };
  // Cents that add back up to the deal's own total.
  const software = Math.round(((rest * subOff) / total) * 100) / 100;
  const hardware = Math.round(((rest * hwPool) / total) * 100) / 100;
  return { software, services: Math.max(0, Math.round((rest - software - hardware) * 100) / 100), hardware: hwOwn + hardware };
}

/**
 * How much more every deal booked this period pays than it was saved at: on
 * a retro plan past its accelerator, the whole period moves to the higher
 * rate (8.26% deals now pay 10.26%), so what each earned and what each
 * discount cost both grow by the same factor. 1 otherwise: a rate-switch
 * deal is saved at the rate it actually earns.
 */
export function rateLift(plan: CompPlan, ptd: PeriodToDate): number {
  if (plan.accelerator_style !== 'retro_bump') return 1;
  const s = periodSummary(plan, ptd);
  return s.step ? 1 + s.step.rate / 100 : 1;
}

/** How far above its base rate a deal was saved: 1 for a deal saved before
 *  its period crossed a retro accelerator, the bump for one saved after. */
function savedLift(d: DealRow): number {
  const hw = d.hardware_commission ?? 0;
  return d.commission_base > 0 ? (d.commission_earned - hw) / d.commission_base : 1;
}

/**
 * A booked deal's commission as its period pays now. On a retro plan every
 * deal in the period is at its base commission times `lift`, whenever it was
 * saved (commission_base is always the pre-accelerator figure). Elsewhere,
 * and with `lift` null (an earlier period, as it was), what was saved.
 * Hardware on its own flat rate never moves.
 */
export function earnedNow(plan: CompPlan, d: DealRow, lift: number | null): number {
  if (lift === null || plan.accelerator_style !== 'retro_bump') return d.commission_earned;
  return d.commission_base * lift + (d.hardware_commission ?? 0);
}

/** What each line's discount costs as its period pays now (see earnedNow). */
export function lostNow(plan: CompPlan, d: DealRow, lift: number | null): Record<Line, number> {
  const l = lostByLine(plan, d);
  if (lift === null || plan.accelerator_style !== 'retro_bump') return l;
  const f = lift / savedLift(d);
  // Equipment on its own flat rate never moves with the accelerator.
  return { software: l.software * f, services: l.services * f, hardware: paysHardware(plan) ? l.hardware : l.hardware * f };
}

/** What a booked deal listed at and what its discount took off, per line,
 *  in the same dollars the plan counts: a year of subscription, one-time
 *  products and services (hardware too, unless it has its own rate). */
export function offByLine(plan: CompPlan, d: DealRow): Record<Line, { list: number; off: number }> {
  // Booked ARR entered without a quote has no discount to measure; counting
  // it at 0% off would pull every average down.
  if (d.kind === 'upsell') return { software: { list: 0, off: 0 }, services: { list: 0, off: 0 }, hardware: { list: 0, off: 0 } };
  const split = sellsEquipment(plan);
  const subList = d.subscription_mode === 'acv' ? d.subscription_amount : d.subscription_amount * 12;
  const hw = d.hardware_amount ?? 0;
  const hwOff = hw * ((d.hardware_discount_pct ?? 0) / 100);
  return {
    software: { list: subList, off: subList * (d.subscription_discount_pct / 100) },
    services: {
      list: d.one_time_amount + (split ? 0 : hw),
      off: d.one_time_amount * (d.one_time_discount_pct / 100) + (split ? 0 : hwOff),
    },
    hardware: split ? { list: hw, off: hwOff } : { list: 0, off: 0 },
  };
}

/** What a dollar off each line costs the rep, by the plan's own rules, for
 *  when there's nothing booked yet to measure it from. */
export function costPerDollar(plan: CompPlan, line: Line): number {
  if (line === 'hardware' && paysHardware(plan)) return (plan.hardware_rate as number) / 100;
  if (plan.commission_style !== 'percent') return 0;
  return (plan.base_rate / 100) * (line === 'software' ? 1 : plan.one_time_weight / 100);
}

export type PeriodTotals = {
  count: number;
  earned: number;
  lost: number;
  /** Per line with anything listed: average discount by dollars, and cost. */
  lines: Partial<Record<Line, { avg: number; cost: number; list: number; off: number }>>;
};

/**
 * One period's deals added up: what they earned and what their discounts
 * left on the table, at the rate that period paid. `lift` is that period's
 * (see rateLift); for a closed period, pass null to work it out from its own
 * deals, which is where it finished.
 */
export function periodTotals(plan: CompPlan, rows: DealRow[], lift: number | null): PeriodTotals {
  const l = lift ?? rateLift(plan, periodToDateFrom(rows));
  const totals: PeriodTotals = { count: rows.length, earned: 0, lost: 0, lines: {} };
  for (const line of LINES) {
    let list = 0;
    let off = 0;
    let cost = 0;
    for (const d of rows) {
      const o = offByLine(plan, d)[line];
      list += o.list;
      off += o.off;
      cost += lostNow(plan, d, l)[line];
    }
    if (list > 0) totals.lines[line] = { avg: (off / list) * 100, cost, list, off };
  }
  for (const d of rows) {
    totals.earned += earnedNow(plan, d, l);
  }
  totals.lost = Object.values(totals.lines).reduce((n, x) => n + (x?.cost ?? 0), 0);
  return totals;
}
