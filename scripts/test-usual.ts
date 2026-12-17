// What the rep usually gives (components/discounts.ts usualDiscounts), on invented numbers.
// Run: npx tsx scripts/test-usual.ts
import type { CompPlan } from '@/lib/calc';
import type { DealRow } from '@/lib/queries';
import { usualDiscounts } from '@/components/discounts';

let pass = 0;
let fail = 0;
function check(name: string, ok: boolean, detail = '') {
  if (ok) pass++;
  else fail++;
  console.log(`${ok ? 'pass' : 'FAIL'}  ${name}${ok || !detail ? '' : `  (${detail})`}`);
}

const plan = { period: 'month', commission_style: 'percent', base_rate: 8, one_time_weight: 33.3, hardware_rate: null } as unknown as CompPlan;
const TODAY = '2026-12-17';
const row = (sub: number, pct: number, at: string, over: Partial<DealRow> = {}) =>
  ({ subscription_amount: sub, subscription_mode: 'mrr', subscription_discount_pct: pct, one_time_amount: 0, one_time_discount_pct: 0, hardware_amount: 0, hardware_discount_pct: 0, created_at: at, kind: 'deal', ...over }) as unknown as DealRow;

const three = [row(1000, 10, '2026-12-01T12:00:00Z'), row(1000, 20, '2026-11-20T12:00:00Z'), row(1000, 15, '2026-10-30T12:00:00Z')];
check('averages the subscription discount over three deals', usualDiscounts(plan, three, TODAY).software === 15);
check('two deals is too few to call a habit', usualDiscounts(plan, three.slice(0, 2), TODAY).software === undefined);
check('weighs by dollars, not by deal', usualDiscounts(plan, [row(3000, 10, '2026-12-01T12:00:00Z'), row(1000, 30, '2026-12-02T12:00:00Z'), row(1000, 30, '2026-12-03T12:00:00Z')], TODAY).software === 18);
check('deals older than 90 days do not count', usualDiscounts(plan, [...three.slice(0, 2), row(1000, 15, '2026-08-01T12:00:00Z')], TODAY).software === undefined);
check('an upsell has no discount to measure', usualDiscounts(plan, [...three.slice(0, 2), row(1000, 0, '2026-12-03T12:00:00Z', { kind: 'upsell' })], TODAY).software === undefined);
check('a line never sold has no usual', usualDiscounts(plan, three, TODAY).services === undefined);
const svc = three.map((d) => ({ ...d, one_time_amount: 2000, one_time_discount_pct: 50 }) as DealRow);
check('services are measured on their own', usualDiscounts(plan, svc, TODAY).services === 50);

console.log(`\n${pass} passed${fail ? `, ${fail} failed` : ''}`);
process.exit(fail ? 1 : 0);
