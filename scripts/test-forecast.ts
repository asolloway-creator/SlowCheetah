// The words under the forecast (lib/forecast.ts), on invented numbers.
// Run: npx tsx scripts/test-forecast.ts
import { periodToDateFrom, type CompPlan, type DealInput, type Quote } from '@/lib/calc';
import { closeLine, closeUnits, mustClose } from '@/lib/closeout';
import { unitHealth } from '@/lib/health';
import { costOfLosing, kickerLine, moves, pipeNeed, usd } from '@/lib/forecast';

let pass = 0;
let fail = 0;
function check(name: string, ok: boolean, detail = '') {
  if (ok) pass++;
  else fail++;
  console.log(`${ok ? 'pass' : 'FAIL'}  ${name}${ok || !detail ? '' : `  (${detail})`}`);
}

const plan = {
  role_name: 'Rep', period: 'month', quota_basis: 'arr', quota: 60000, commission_style: 'percent', base_rate: 8,
  accelerator_style: 'retro_bump', accelerator_threshold: 60000, accelerator_rate: 25, one_time_weight: 33.3,
  quarterly_kicker: null, industry: null, company_size_band: null,
} as unknown as CompPlan;
const ptd = periodToDateFrom([]);
const mrr = (sub: number): DealInput => ({ oneTime: 0, subscription: sub, subMode: 'mrr', units: 1, oneTimeDiscountPct: 0, subscriptionDiscountPct: 0 });
const TODAY = '2026-11-14';
const q = (id: string, sub: number, f: Quote['forecast'] = null): Quote => ({ id, name: id, deal: mrr(sub), createdAt: '2026-11-10T12:00:00Z', updatedAt: '2026-11-12T12:00:00Z', forecast: f, call: f });

// usd rounds to whole dollars
check('usd rounds', usd(4780.31) === '$4,780' && usd(1667.86) === '$1,668');

// pipeNeed
const none = { won: 0, lost: 0, rate: null, topReason: null };
check('reached when nothing left to book', pipeNeed(5000, 0, none).kind === 'reached');
check('empty when nothing open', pipeNeed(0, 1000, none).kind === 'empty');
check('short when all of it still falls short', pipeNeed(800, 1000, none).kind === 'short');
const sh = pipeNeed(2000, 1000, { won: 2, lost: 3, rate: 0.4, topReason: 'price' });
check('share needed is toGo over open', sh.kind === 'share' && sh.pct === 50 && sh.rate === 40 && sh.topReason === 'price');
const sh2 = pipeNeed(2000, 1000, none);
check('no win rate yet leaves rate null', sh2.kind === 'share' && sh2.rate === null);
const sh3 = pipeNeed(2000, 1000, { won: 3, lost: 0, rate: 1, topReason: 'price' });
check('no reason without losses', sh3.kind === 'share' && sh3.topReason === null);

// moves, mid-period, everything reaches quota only with the big deal
const quotes = [q('big', 6000, null), q('small', 500, 'commit')];
const units = closeUnits(quotes, []);
const health = unitHealth(plan, ptd, quotes, [], TODAY);
const commit = closeLine(plan, ptd, null, units, 'commit');
const stretch = closeLine(plan, ptd, null, units, 'stretch');
const all = closeLine(plan, ptd, null, units, 'all');
const mc = mustClose(plan, ptd, null, all);
const base = { plan, name: 'November', early: false, toGo: 60000, perWeek: 0, carriedCount: 0, commit, stretch, all, must: mc.must, cushion: mc.cushion, loseCost: costOfLosing(plan, ptd, null, all, mc.must), health, uncalled: 1 };
const m = moves(base);
check('always leads with a direction', m[0]?.key === 'direction');
check('short of quota says so in red', all.hits ? true : m[0].tone === 'red' && /short/.test(m[0].lead));
check('uncalled deals get a muted line', m.some((x) => x.key === 'uncalled' && x.tone === 'muted'));
check('no uncalled line when all are called', !moves({ ...base, uncalled: 0 }).some((x) => x.key === 'uncalled'));
check('early period with quota to go names the weekly pace', moves({ ...base, early: true, toGo: 14400, perWeek: 3476 })[0].text.includes('a week'));
check('early period with quota reached says upside', moves({ ...base, early: true, toGo: 0 })[0].lead === 'Quota reached');

// the discounts line names where the commission goes, and what easing would keep
const leaky = { ...base, all: { ...all, lost: 417 }, leak: { parts: [{ label: 'equipment', cost: 300 }, { label: 'subscription', cost: 117 }], hold: { label: 'equipment', keeps: 150 } } };
const leakMove = moves(leaky).find((m) => m.key === 'discounts');
check('discounts move splits the loss by line', Boolean(`${leakMove?.sub}`.includes('Equipment $300 · subscription $117')), leakMove?.sub);
check('discounts move names what easing keeps', Boolean(`${leakMove?.sub}`.includes('Easing equipment to 50% keeps $150')), leakMove?.sub);

// costOfLosing: nothing must close, nothing lost
check('no must-close units cost nothing', costOfLosing(plan, ptd, null, all, []) === 0);

// kickerLine needs a kicker plan
check('no kicker line without a Quarterly Bonus', kickerLine(plan, null, health, TODAY) === null);

console.log(`\n${pass} passed${fail ? `, ${fail} failed` : ''}`);
process.exit(fail ? 1 : 0);
