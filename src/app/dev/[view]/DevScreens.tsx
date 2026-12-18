'use client';

import {
  calc,
  calendarInZone,
  periodKey,
  periodToDateFrom,
  quarterToDateFrom,
  withPeriodOpening,
  withQuarterOpening,
  type CompPlan,
  type DealInput,
  type Opening,
  type Quote,
} from '@/lib/calc';
import type { DealRow } from '@/lib/queries';
import { Shell } from '@/app/AccountViews';
import { withCloseDate } from '@/lib/closeout';
import { nextPeriodStart } from '@/lib/rollover';
import PipelineHome from '@/components/PipelineHome';
import type { View } from '@/components/app/AppShell';
import PlanCapture from '@/components/capture/PlanCapture';

const ok = async () => ({});
const EMAIL = 'rep@example.com';

/** The October tester's plan. */
const PLAN: CompPlan = {
  role_name: 'Account Executive', period: 'quarter', quota_basis: 'arr', quota: 150000, commission_style: 'percent',
  base_rate: 8, accelerator_style: 'rate_switch', accelerator_threshold: 150000, accelerator_rate: 12,
  accelerator_steps: [{ threshold: 187500, rate: 15 }], one_time_weight: 50, hardware_rate: 3,
  quarterly_kicker: { target: 150000, tiers: [{ attainmentPct: 100, kickerPct: 0, amount: 9000 }] },
  industry: null, company_size_band: null,
};

/** A monthly plan with a retroactive accelerator and a quarterly bonus in
 *  fixed tiers: the shape a rate adjustment and month pacing matter on. */
const RETRO: CompPlan = {
  role_name: 'Account Executive', period: 'month', quota_basis: 'arr', quota: 60000, commission_style: 'percent',
  base_rate: 8, accelerator_style: 'retro_bump', accelerator_threshold: 60000, accelerator_rate: 25,
  one_time_weight: 33.3, hardware_rate: null,
  quarterly_kicker: { target: 180000, tiers: [{ attainmentPct: 105, kickerPct: 0, amount: 7500 }, { attainmentPct: 140, kickerPct: 0, amount: 15000 }] },
  industry: null, company_size_band: null,
};

const day = (n: number) => new Date(Date.now() - n * 86400000);
const deal = (annual: number, off = 0, hardware = 0): DealInput => ({
  oneTime: 2000, subscription: annual, subMode: 'acv', units: 1, oneTimeDiscountPct: 0, subscriptionDiscountPct: off, hardware, hardwareDiscountPct: 0,
});

function rows(opening: Opening | null, plan: CompPlan = PLAN): DealRow[] {
  const PLAN = plan;
  const out: DealRow[] = [];
  let ptd = withPeriodOpening(PLAN, periodToDateFrom([]), opening, periodKey(PLAN.period));
  [[{ ...deal(24000, 10, 3000), oneTimeDiscountPct: 25, hardwareDiscountPct: 100 }, 9], [{ ...deal(18000, 0, 4000), hardwareDiscountPct: 100 }, 4], [{ ...deal(30000, 12, 6000), hardwareDiscountPct: 100 }, 20]].forEach(([d, ago], i) => {
    const r = calc(PLAN, d as DealInput, ptd);
    const row: DealRow = {
      id: `dev-${i}`, one_time_amount: (d as DealInput).oneTime, subscription_amount: (d as DealInput).subscription, subscription_mode: 'acv', units: 1,
      one_time_discount_pct: (d as DealInput).oneTimeDiscountPct, subscription_discount_pct: (d as DealInput).subscriptionDiscountPct, quota_credit: r.credit, arr: r.subAnnual,
      commission_base: r.commissionBase, commission_earned: r.commissionEffective, money_left_on_table: r.lost, saas_commission: r.saasCommissionEffective,
      hardware_amount: (d as DealInput).hardware, hardware_discount_pct: (d as DealInput).hardwareDiscountPct ?? 0, hardware_commission: r.hardwareCommission, created_at: day(ago as number).toISOString(),
      name: ['Harbor Grill Annapolis', 'Northside Coffee Co', 'Linden Bistro'][i],
    };
    out.unshift(row);
    ptd = { ...ptd, creditBooked: ptd.creditBooked + r.credit, commissionBooked: ptd.commissionBooked + r.commissionBase, earnedBooked: ptd.earnedBooked + r.commissionEffective };
  });
  return out;
}

export default function DevScreens({ view, tab = 'home', open = {} }: { view: string; tab?: View; open?: { quote?: string; deal?: string; fresh?: string; lens?: string } }) {
  // The workspace in the app frame, its sidebar pointed back at this fixture.
  const frame = { view: tab, email: EMAIL, linkBase: `/dev/${view}`, open };
  const opening: Opening | null =
    view === 'stand' ? null : { periodKey: periodKey(PLAN.period), credit: 98000, quarterKey: periodKey('quarter'), quarterArr: null };
  const deals = rows(opening);
  const ptd = withPeriodOpening(PLAN, periodToDateFrom(deals), opening, periodKey(PLAN.period));
  const qtd = withQuarterOpening(PLAN, quarterToDateFrom(deals), opening, periodKey('quarter'));
  const quotes: Quote[] = [
    { id: 'q1', name: 'Q4 expansion', deal: deal(9000), createdAt: day(2).toISOString(), updatedAt: day(1).toISOString() },
  ];

  if (view === 'home-recap') {
    // A month that just started: last month's deals and the month before,
    // and two open quotes, so the recap, earlier months and quick Won/Lost show.
    const plan = RETRO;
    const now = new Date();
    const at = (monthsBack: number, day: number) => new Date(now.getFullYear(), now.getMonth() - monthsBack, day, 12).toISOString();
    const mk = (id: string, name: string, when: string, annual: number, subOff: number, ot: number, otOff: number): DealRow => {
      const d: DealInput = { oneTime: ot, subscription: annual, subMode: 'acv', units: 1, oneTimeDiscountPct: otOff, subscriptionDiscountPct: subOff, hardware: 0, hardwareDiscountPct: 0 };
      const r = calc(plan, d, periodToDateFrom([]));
      return {
        id, name, created_at: when, one_time_amount: ot, subscription_amount: annual, subscription_mode: 'acv', units: 1,
        one_time_discount_pct: otOff, subscription_discount_pct: subOff, quota_credit: r.credit, arr: r.subAnnual,
        commission_base: r.commissionBase, commission_earned: r.commissionEffective, money_left_on_table: r.lost,
        saas_commission: r.saasCommissionEffective, hardware_amount: 0, hardware_discount_pct: 0, hardware_commission: 0,
      };
    };
    const deals = [
      mk('a1', 'Harbor Grill', at(0, 1), 14000, 10, 4000, 80),
      mk('b1', 'Harbor Grill Annapolis', at(1, 24), 21600, 15, 6000, 90),
      mk('b2', 'Northside Coffee Co', at(1, 12), 18000, 20, 5000, 95),
      mk('c1', 'Copper Pot', at(2, 20), 16000, 25, 6000, 98),
      mk('c2', 'Juniper Hall', at(2, 8), 12000, 30, 4000, 100),
    ];
    const cur = deals.filter((d) => new Date(d.created_at).getMonth() === now.getMonth());
    // Two quotes carried in from last month (their old calls cleared, what
    // they were remembered), one that is one decision of three, and one new.
    const quotes: Quote[] = [
      { id: 'q1', name: 'Saltwater Kitchen', deal: deal(9060, 21.6), createdAt: day(24).toISOString(), updatedAt: day(2).toISOString(), carried: true, lastCall: 'commit' },
      { id: 'q3', name: 'Dockside Fairfax', accountId: 'a1', deal: deal(7200), createdAt: day(19).toISOString(), updatedAt: day(5).toISOString(), carried: true, lastCall: 'next' },
      { id: 'q4', name: 'Dockside Vienna', accountId: 'a1', deal: deal(7200), createdAt: day(19).toISOString(), updatedAt: day(5).toISOString(), carried: true, lastCall: 'next' },
      { id: 'q2', name: 'Maple and Rye Fairfax', deal: deal(9060), createdAt: day(0).toISOString(), updatedAt: day(0).toISOString() },
    ];
    const inQuarter = deals.filter((d) => Math.floor(new Date(d.created_at).getMonth() / 3) === Math.floor(now.getMonth() / 3));
    const cal = calendarInZone('month', 'America/New_York');
    return (
      <PipelineHome
        {...frame}
        plan={plan}
        ptd={periodToDateFrom(cur)}
        qtd={quarterToDateFrom(inQuarter)}
        opening={null}
        quotes={quotes}
        deals={deals}
        accounts={[{ id: 'a1', name: 'Dockside', oneDecision: true }]}
        lastCredit={deals.filter((d) => new Date(d.created_at).getMonth() === (now.getMonth() + 11) % 12).reduce((n, d) => n + d.quota_credit, 0)}
        onForecast={ok}
        onSave={ok}
        onSaveQuote={async () => ({ id: 'q9' })}
        onDeleteQuote={ok}
        onLoseQuotes={ok}
        onDeleteDeal={ok}
        onUnbookDeal={async () => ({ id: 'q8' })}
        onOpening={ok}
        onUpdateDeal={ok}
        onRate={ok}
        calendar={{ ...cal, today: cal.periodStart.replace(/-01$/, '-03') }}
        targets={{ software: 15, services: 75 }}
        onTarget={ok}
      />
    );
  }
  if (view === 'home-close' || view === 'home-pipe' || view === 'home-early') {
    // The last days of a month: booked deals short of quota, open quotes
    // including one account that decides as one and one that doesn't, and
    // calls on some of them. Sells equipment; services can't be discounted.
    // Invented names and numbers.
    const plan: CompPlan = { ...RETRO, sells_equipment: true, limits: { services: 0 } };
    const rr = rows(null, plan);
    const cal = calendarInZone('month', 'America/New_York');
    const [y, m] = cal.periodStart.split('-').map(Number);
    const last = new Date(Date.UTC(y, m, 0)).getUTCDate();
    // home-pipe: the middle of the month, with close dates, pushes, old and
    // quiet quotes, and losses, for pipeline health.
    // home-early: the third day of the month, with what carried in from the last one.
    const early = view === 'home-early';
    const pipe = view === 'home-pipe' || early;
    const today = `${cal.periodStart.slice(0, 8)}${String(early ? 3 : pipe ? 14 : last - 2).padStart(2, '0')}`;
    const ago = (n: number) => new Date(Date.parse(`${today}T15:00:00Z`) - n * 86400000).toISOString();
    const on = (n: number) => ago(-n).slice(0, 10);
    const mrr = (sub: number, off: number, ot = 3000, otOff = 90, hw = 0, hwOff = 0): DealInput => ({
      oneTime: ot, subscription: sub, subMode: 'mrr', units: 1, oneTimeDiscountPct: otOff, subscriptionDiscountPct: off, hardware: hw, hardwareDiscountPct: hwOff,
    });
    const at = (n: number) => `${today}T1${n}:00:00Z`;
    // ARR booked without a quote (an upsell): in the period, no discount data.
    const upD: DealInput = { oneTime: 0, subscription: 6000, subMode: 'acv', units: 1, oneTimeDiscountPct: 0, subscriptionDiscountPct: 0 };
    const upR = calc(plan, upD, periodToDateFrom(rr));
    const upsell: DealRow = {
      id: 'dev-up', one_time_amount: 0, subscription_amount: 6000, subscription_mode: 'acv', units: 1, one_time_discount_pct: 0,
      subscription_discount_pct: 0, quota_credit: upR.credit, arr: upR.subAnnual, commission_base: upR.commissionBase,
      commission_earned: upR.commissionEffective, money_left_on_table: 0, saas_commission: upR.saasCommissionEffective,
      hardware_amount: 0, hardware_discount_pct: 0, hardware_commission: 0, created_at: `${today}T15:00:00Z`, name: 'Harbor Table', kind: 'upsell',
    };
    const booked = [...rr, upsell];
    const quotes: Quote[] = [
      { id: 'k1', name: 'Copper Pot', deal: mrr(1050, 10, 3900, 50, 6000, 100), createdAt: at(6), updatedAt: at(6), accountId: null, forecast: 'commit' },
      { id: 'k2', name: 'Blue Fern', deal: mrr(200, 0), createdAt: at(5), updatedAt: at(5), accountId: null, forecast: 'stretch' },
      { id: 'k3', name: 'Juniper Hall Downtown', deal: mrr(950, 30, 3000, 90, 8000, 100), createdAt: at(4), updatedAt: at(4), accountId: 'acc-1', forecast: 'stretch' },
      { id: 'k4', name: 'Juniper Hall Midtown', deal: mrr(500, 15), createdAt: at(3), updatedAt: at(3), accountId: 'acc-1', forecast: 'stretch' },
      { id: 'k5', name: 'Juniper Hall Uptown', deal: mrr(1150, 35, 3000, 90, 4000, 100), createdAt: at(2), updatedAt: at(2), accountId: 'acc-1', forecast: 'stretch' },
      { id: 'k6', name: 'Maple and Rye Fairfax', deal: mrr(430, 20), createdAt: at(1), updatedAt: at(1), accountId: 'acc-2', forecast: null },
      { id: 'k7', name: 'Maple and Rye Vienna', deal: mrr(430, 20), createdAt: at(0), updatedAt: at(0), accountId: 'acc-2', forecast: 'next' },
    ];
    if (pipe) {
      // Ages, touches, dates and pushes that read as healthy, quiet, slipping.
      const set = (id: string, x: Partial<Quote>) => Object.assign(quotes.find((q) => q.id === id)!, x);
      set('k1', { createdAt: ago(12), updatedAt: ago(2), closeDate: on(6), call: 'commit' });
      set('k2', { createdAt: ago(41), updatedAt: ago(26), closeDate: on(-3), call: 'stretch' });
      set('k3', { createdAt: ago(72), updatedAt: ago(9), closeDate: on(20), closePushes: 2 });
      set('k4', { createdAt: ago(72), updatedAt: ago(9), closeDate: on(20), closePushes: 2 });
      set('k5', { createdAt: ago(70), updatedAt: ago(9), closeDate: on(20), closePushes: 1 });
      set('k6', { createdAt: ago(33), updatedAt: ago(4), closeDate: null });
      set('k7', { createdAt: ago(95), updatedAt: ago(30), closeDate: on(30), forecast: null, call: null });
    }
    if (early) {
      // Open when the month began: calls cleared, each remembering what it was.
      const set = (id: string, x: Partial<Quote>) => Object.assign(quotes.find((q) => q.id === id)!, x);
      set('k1', { carried: true, forecast: null, call: null, lastCall: 'commit', createdAt: ago(20), updatedAt: ago(3) });
      set('k2', { carried: true, forecast: null, call: null, lastCall: 'stretch', createdAt: ago(34), updatedAt: ago(3) });
      set('k6', { carried: true, forecast: null, call: null, createdAt: ago(8), updatedAt: ago(3) });
    }
    // As the page reads them: a date past the month counts it next month.
    quotes.forEach((q, i) => (quotes[i] = withCloseDate(q, nextPeriodStart('month', cal.periodStart))));
    const lost = pipe
      ? [
          { closedAt: ago(10), reason: 'price' },
          { closedAt: ago(40), reason: 'price' },
          { closedAt: ago(70), reason: 'competitor' },
        ]
      : [];
    const accounts = [
      { id: 'acc-1', name: 'Juniper Hall', oneDecision: true },
      { id: 'acc-2', name: 'Maple and Rye', oneDecision: false },
    ];
    return (
      <PipelineHome
        {...frame}
        plan={plan}
        ptd={periodToDateFrom(booked)}
        qtd={quarterToDateFrom(booked)}
        opening={null}
        quotes={quotes}
        deals={booked}
        onSave={ok}
        onSaveQuote={async () => ({ id: 'q1' })}
        onDeleteQuote={ok}
        onLoseQuotes={ok}
        onDeleteDeal={ok}
        onUnbookDeal={async () => ({ id: 'q8' })}
        onOpening={ok}
        onUpdateDeal={ok}
        onRate={ok}
        calendar={{ ...cal, today }}
        // Last month finished past the accelerator: a deal booked back into it is priced there.
        lastPtd={pipe ? { creditBooked: 80000, commissionBooked: 6400, earnedBooked: 6400, hardwareBooked: 0 } : null}
        targets={{ software: 5, services: 20 }}
        onTarget={ok}
        accounts={accounts}
        onForecast={ok}
        onUpdateAccount={ok}
        onAssignAccount={async () => ({ accountId: 'acc-1' })}
        onMakeOffer={ok}
        onWithdrawOffer={ok}
        onCloseDate={ok}
        onUnit={ok}
        lost={lost}
      />
    );
  }
  if (view === 'home-history') {
    // Four months of closed deals on a retro plan: one under quota, one just
    // short, one past it, and the current month under way. Invented names.
    const plan: CompPlan = { ...RETRO, sells_equipment: true, limits: { services: 0 } };
    const cal = calendarInZone('month', 'America/New_York');
    const [y, m] = cal.periodStart.split('-').map(Number);
    const at = (back: number, d: number) => new Date(Date.UTC(y, m - 1 - back, d, 16)).toISOString();
    const mk = (back: number, d: number, name: string, sub: number, off: number, ot = 2000, otOff = 40, hw = 0): DealRow => {
      const input: DealInput = { oneTime: ot, subscription: sub, subMode: 'acv', units: 1, oneTimeDiscountPct: otOff, subscriptionDiscountPct: off, hardware: hw, hardwareDiscountPct: hw ? 30 : 0 };
      const r = calc(plan, input, { creditBooked: 0, commissionBooked: 0, earnedBooked: 0 });
      return {
        id: `h-${back}-${d}`, one_time_amount: ot, subscription_amount: sub, subscription_mode: 'acv', units: 1, one_time_discount_pct: otOff, subscription_discount_pct: off,
        quota_credit: r.credit, arr: r.subAnnual, commission_base: r.commissionBase, commission_earned: r.commissionEffective, money_left_on_table: r.lost,
        saas_commission: r.saasCommissionEffective, hardware_amount: hw, hardware_discount_pct: input.hardwareDiscountPct, hardware_commission: r.hardwareCommission, created_at: at(back, d), name,
      };
    };
    const history = [
      mk(3, 4, 'Cedar Table', 14000, 20), mk(3, 12, 'Birch and Barley', 9000, 10, 1500, 20), mk(3, 22, 'Oak Street Pizza', 12000, 25),
      mk(2, 3, 'Linden Kitchen', 15000, 18), mk(2, 8, 'Alder Group Hall', 11000, 30, 3000, 60, 4000), mk(2, 14, 'Spruce Cafe', 6000, 5), mk(2, 19, 'Maple Row', 9000, 22),
      mk(2, 24, 'Willow Tap House', 8500, 15), mk(2, 27, 'Ash Corner', 5000, 0), mk(2, 29, 'Poplar Diner', 4000, 10),
      mk(1, 2, 'Hazel Bakery', 12000, 12), mk(1, 5, 'Elm and Ember', 9000, 20, 2500, 50, 3000), mk(1, 9, 'Birchwood Deli', 7000, 8), mk(1, 13, 'Cypress Social', 10500, 25),
      mk(1, 18, 'Rowan Wine Bar', 8000, 15), mk(1, 22, 'Sage Brothers', 6000, 0), mk(1, 26, 'Pine Hollow', 7000, 30), mk(1, 29, 'Aspen Ramen', 3500, 10), mk(1, 30, 'Fir Street Grill', 5000, 12),
      mk(0, 1, 'Juniper Lane', 11000, 15), mk(0, 2, 'Magnolia Cafe', 8000, 20),
    ];
    const ptd = periodToDateFrom(history.filter((d) => d.created_at >= `${cal.periodStart}T00:00:00Z`));
    return (
      <PipelineHome
        {...frame}
        plan={plan}
        ptd={ptd}
        qtd={quarterToDateFrom(history)}
        opening={null}
        quotes={[]}
        deals={[...history].sort((a, b) => b.created_at.localeCompare(a.created_at))}
        onSave={ok}
        onSaveQuote={async () => ({ id: 'q1' })}
        onDeleteQuote={ok}
        onLoseQuotes={ok}
        onDeleteDeal={ok}
        onUnbookDeal={async () => ({ id: 'q8' })}
        onOpening={ok}
        onUpdateDeal={ok}
        onRate={ok}
        calendar={{ ...cal, today: `${cal.periodStart.slice(0, 8)}05` }}
        history={{ goals: [{ key: `${y}-${String(m - 3 <= 0 ? m - 3 + 12 : m - 3).padStart(2, '0')}`, quota: 50000, basis: 'arr', thresholds: [50000] }, { key: cal.periodStart.slice(0, 7), quota: 60000, basis: 'arr', thresholds: [60000] }], saved: null, timeZone: 'America/New_York' }}
        targets={{ software: 15, services: 20, hardware: 25 }}
        onTarget={ok}
        accounts={[]}
        onForecast={ok}
        onUpdateAccount={ok}
        onAssignAccount={async () => ({ accountId: null })}
        onMakeOffer={ok}
        onWithdrawOffer={ok}
        onCloseDate={ok}
        onUnit={ok}
      />
    );
  }
  if (view === 'home-retro' || view === 'home-crossed') {
    // home-crossed: the same deals against a lower quota, so the month is
    // past its retro accelerator and every deal has moved up with it.
    const plan = view === 'home-crossed' ? { ...RETRO, quota: 30000, accelerator_threshold: 30000 } : RETRO;
    const o: Opening = { periodKey: periodKey('month'), credit: 0, quarterKey: periodKey('quarter'), quarterArr: null, rateAdjust: 1 };
    const rr = rows(null, plan);
    return (
      <PipelineHome
        {...frame}
        plan={plan}
        ptd={periodToDateFrom(rr)}
        qtd={quarterToDateFrom(rr)}
        opening={o}
        quotes={[]}
        deals={rr}
        onSave={ok}
        onSaveQuote={async () => ({ id: 'q1' })}
        onDeleteQuote={ok}
        onLoseQuotes={ok}
        onDeleteDeal={ok}
        onUnbookDeal={async () => ({ id: 'q8' })}
        onOpening={ok}
        onUpdateDeal={ok}
        onRate={ok}
        calendar={calendarInZone('month', 'America/New_York')}
        targets={{ software: 5, services: 20 }}
        onTarget={ok}
      />
    );
  }
  if (view === 'home' || view === 'home-new') {
    return (
      <PipelineHome
        {...frame}
        plan={PLAN}
        ptd={ptd}
        qtd={qtd}
        opening={view === 'home-new' ? null : opening}
        quotes={view === 'home-new' ? [] : quotes}
        deals={view === 'home-new' ? [] : deals}
        onSave={ok}
        onSaveQuote={async () => ({ id: 'q1' })}
        onDeleteQuote={ok}
        onLoseQuotes={ok}
        onDeleteDeal={ok}
        onUnbookDeal={async () => ({ id: 'q8' })}
        onOpening={ok}
        onUpdateDeal={ok}
        onRate={ok}
        calendar={calendarInZone(PLAN.period, 'America/New_York')}
      />
    );
  }
  if (view === 'plan' || view === 'plan-new') {
    return (
      <Shell current="/plan" email={EMAIL} width="plan">
        <PlanCapture current={view === 'plan' ? PLAN : null} onSave={ok} onOpening={ok} onSetup={ok} account />
      </Shell>
    );
  }
  return null;
}
