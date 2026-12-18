'use client';

import { useState } from 'react';
import { calc, periodLabel, sellsEquipment, type CompPlan, type DealAccount, type DealInput, type Forecast, type LostReason, type PeriodToDate, type QuarterToDate, type Quote } from '@/lib/calc';
import { closeLine, closeUnits, closeWith, dealsOf, mustClose, withCloseDate, type CloseUnit } from '@/lib/closeout';
import { fmtCredit } from '@/lib/format';
import { unitHealth, winRate, type UnitHealth } from '@/lib/health';
import { suggestOffer, type OfferSuggestion } from '@/lib/offers';
import { attainment, barDomain, ladder, stepMarks } from '@/lib/quota';
import { daysBetween, nextPeriodStart, previousPeriod } from '@/lib/rollover';
import { isReflex, type Line, type LineStats, type Targets, type Usual } from '@/components/discounts';
import { costOf } from '@/components/opening';
import PipelineTable, { type PipelineRow } from '@/components/PipelineTable';
import ForecastCard, { type Scenario } from '@/components/Forecast';
import { costOfLosing, kickerLine, moves as forecastMoves, pipeNeed } from '@/lib/forecast';


const callLabel = (period: CompPlan['period'], f: Forecast) => (f === 'commit' ? 'Commit' : f === 'stretch' ? 'Stretch' : `Next ${period}`);

/**
 * The open pipeline, in one place: where the period lands (what's booked,
 * then Commit, then Stretch, then everything not pushed out, each with its
 * attainment and what the period pays), how healthy what's open is, and every
 * decision in one table to call, date, offer on or mark lost. It owns the
 * edits as they're made, so the figures above move with the table at once.
 * In the last week of a period it reads "Close out"; before that "Forecast";
 * in the first, "Start of": what carried in from the last period and the pace
 * the new one takes.
 */
export default function PipelineView({
  plan,
  ptd,
  qtd,
  quotes,
  accounts,
  deals,
  lost,
  calendar,
  targets = {},
  usual = {},
  stats = {},
  onForecast,
  onCloseDate,
  onLose,
  onReopen,
  onMakeOffer,
  onWithdrawOffer,
  openHref,
}: {
  plan: CompPlan;
  ptd: PeriodToDate;
  qtd: QuarterToDate | null;
  quotes: Quote[];
  accounts: DealAccount[];
  deals: { created_at: string; kind?: 'deal' | 'upsell' }[];
  lost: { closedAt: string; reason: string | null }[];
  calendar: { today: string; periodStart: string; quarterDaysLeft: number };
  /** The rep's own discount targets: an offer never goes past them. */
  targets?: Targets;
  /** What the rep usually gives per line: a quote past it is flagged in its row. */
  usual?: Usual;
  /** What each line's discounts added up to over the last 90 days. */
  stats?: LineStats;
  onForecast?: (ids: string[], forecast: Forecast | null) => Promise<{ error?: string }>;
  onCloseDate?: (ids: string[], date: string | null) => Promise<{ error?: string }>;
  onLose?: (ids: string[], reason: LostReason | null, note?: string | null, checkBackOn?: string | null) => Promise<{ error?: string }>;
  /** Takes a lost quote back, for Undo. */
  onReopen?: (ids: string[]) => Promise<{ error?: string }>;
  onMakeOffer?: (id: string, deal: DealInput, expires: string) => Promise<{ error?: string }>;
  onWithdrawOffer?: (id: string) => Promise<{ error?: string }>;
  /** Where a decision's name links: its quote on the deal desk. */
  openHref: (quoteId: string) => string;
}) {
  // A call or date shows at once; the saved one replaces it when the page refreshes.
  const [picked, setPicked] = useState<Record<string, Forecast | null>>({});
  const [dates, setDates] = useState<Record<string, string | null>>({});
  const [gone, setGone] = useState<Set<string>>(new Set());
  const [error, setError] = useState<string | null>(null);
  const [undo, setUndo] = useState<{ ids: string[]; name: string } | null>(null);
  const [offerBusy, setOfferBusy] = useState<string | null>(null);

  // The first day after this period: a close date on or past it counts the
  // decision in a later one.
  const end = nextPeriodStart(plan.period, calendar.periodStart);
  const live = quotes
    .filter((q) => !gone.has(q.id))
    .map((q) => {
      let x: Quote = q.id in picked ? { ...q, call: picked[q.id] } : q;
      if (q.id in dates) x = { ...x, closeDate: dates[q.id] };
      return withCloseDate(x, end);
    });
  if (!live.length) return null;

  const units = closeUnits(live, accounts);
  const health = unitHealth(plan, ptd, live, accounts, calendar.today);
  const commitL = closeLine(plan, ptd, qtd, units, 'commit');
  const stretchL = closeLine(plan, ptd, qtd, units, 'stretch');
  const allL = closeLine(plan, ptd, qtd, units, 'all');
  const base = closeWith(plan, ptd, qtd, []);
  const mc = mustClose(plan, ptd, qtd, allL);
  const mustKeys = new Set(mc.must.map((u) => u.key));

  const left = daysBetween(calendar.today, end);
  // An offer holds through the period's last day.
  const lastDay = new Date(Date.parse(end) - 86400000).toISOString().slice(0, 10);
  const name = periodLabel(plan.period).split(' ')[0];
  const closing = left <= 7;
  // The first week of a period: what's carried in, and the pace it takes.
  const early = daysBetween(calendar.periodStart, calendar.today) <= 6;
  const [py, pm] = previousPeriod(plan.period, calendar.periodStart).start.split('-').map(Number);
  const prevName = periodLabel(plan.period, new Date(py, pm - 1, 15)).split(' ')[0];
  const isCarried = (u: CloseUnit) => u.quotes.some((q) => q.carried);
  const carriedCount = units.filter(isCarried).length;
  const uncalled = units.filter((u) => u.forecast === null).length;
  const toGo = Math.max(0, plan.quota - ptd.creditBooked);
  const perWeek = left > 0 ? toGo / (left / 7) : toGo;

  // Each decision against quota, in the order of the calls.
  const lad = ladder(plan, ptd.creditBooked, health.map((h) => ({ key: h.unit.key, forecast: h.unit.forecast, closeDate: h.unit.closeDate, credit: h.credit })));
  const stepOf = new Map(lad.steps.map((s) => [s.key, s]));
  const marks = stepMarks(plan);
  const domain = barDomain(lad.withOpen, marks);

  // What a sign-by offer on a decision could be, closing alongside the rest of
  // what's called (Commit and Stretch). Single quotes only for now.
  const offerFor = (u: CloseUnit): OfferSuggestion | null => {
    if (!onMakeOffer || u.quotes.length !== 1 || (u.forecast !== 'commit' && u.forecast !== 'stretch')) return null;
    const others = stretchL.units.filter((x) => x.key !== u.key).flatMap((x) => x.quotes.map((q) => q.deal));
    return suggestOffer(plan, ptd, qtd, u.quotes[0].deal, others, targets);
  };

  // The line a decision's discount runs furthest past what the rep usually
  // gives, by what those points cost: the one worth another look.
  const KEYS: [Line, 'subscriptionDiscountPct' | 'oneTimeDiscountPct' | 'hardwareDiscountPct'][] = [
    ['software', 'subscriptionDiscountPct'],
    ['services', 'oneTimeDiscountPct'],
    ['hardware', 'hardwareDiscountPct'],
  ];
  function habitOf(ds: DealInput[]): PipelineRow['habit'] {
    let best: PipelineRow['habit'] = null;
    for (const [line, key] of KEYS) {
      const u = usual[line];
      if (u === undefined) continue;
      // A line given away as a habit is read in dollars, not against an
      // average that is itself the habit.
      const reflex = isReflex(stats[line]);
      let extra = 0;
      let pct = 0;
      for (const d of ds) {
        const v = d[key] ?? 0;
        if (reflex ? v < 85 : v - u < 2) continue;
        extra += Math.max(0, costOf(plan, d, ptd, key) - (reflex ? 0 : costOf(plan, { ...d, [key]: u }, ptd, key)));
        pct = Math.max(pct, v);
      }
      if (extra >= 1 && (!best || extra > best.extra)) best = { line, pct, usual: u, extra, abs: reflex };
    }
    return best;
  }

  const rows: PipelineRow[] = health.map((h) => {
    const u = h.unit;
    // This decision on its own, against where the period stands now.
    const own = closeWith(plan, ptd, qtd, u.quotes.map((q) => q.deal));
    const adds = own.commission - base.commission;
    const ownPay = u.quotes.reduce((n, q) => n + calc(plan, q.deal, ptd).commissionEffective, 0);
    const was = u.quotes.find((q) => q.lastCall)?.lastCall ?? null;
    return {
      h,
      adds,
      unlocks: adds - ownPay,
      must: !early && mustKeys.has(u.key),
      carriedFrom: isCarried(u) ? prevName : null,
      was: was ? callLabel(plan.period, was) : null,
      step: stepOf.get(u.key),
      habit: habitOf(u.quotes.map((q) => q.deal)),
      order: stepOf.has(u.key) ? lad.steps.findIndex((s) => s.key === u.key) + 1 : null,
      suggestion: offerFor(u),
    };
  });

  const scenarios: [Scenario, Scenario, Scenario, Scenario] = [
    { key: 'booked', label: 'Booked', note: 'What has closed', at: attainment(plan, ptd.creditBooked), commission: base.commission, credit: ptd.creditBooked },
    { key: 'commit', label: 'With Commit', note: 'Only what you called Commit', at: attainment(plan, commitL.credit), commission: commitL.commission, credit: commitL.credit },
    { key: 'stretch', label: 'With Stretch', note: 'Commit and Stretch', at: attainment(plan, stretchL.credit), commission: stretchL.commission, credit: stretchL.credit },
    { key: 'all', label: 'Everything', note: `All but next ${plan.period}, called or not`, at: attainment(plan, allL.credit), commission: allL.commission, credit: allL.credit },
  ];

  // Where the commission going to discounts goes, by line, across everything
  // open that closes this period; and the one line where easing it to half
  // would keep the most.
  const LINE_NAME: Record<Line, string> = { software: 'subscription', services: 'services', hardware: 'equipment' };
  const openDeals = dealsOf(allL.units);
  const leakRaw = KEYS.filter(([line]) => line !== 'hardware' || sellsEquipment(plan)).map(([line, key]) => ({
    line,
    cost: openDeals.reduce((n, d) => n + costOf(plan, d, ptd, key), 0),
    keeps: openDeals.reduce((n, d) => ((d[key] ?? 0) > 50 ? n + Math.max(0, costOf(plan, d, ptd, key) - costOf(plan, { ...d, [key]: 50 }, ptd, key)) : n), 0),
  }));
  const leakSum = leakRaw.reduce((n, p) => n + p.cost, 0);
  const leakParts = leakRaw
    .map((p) => ({ label: LINE_NAME[p.line], cost: leakSum > 0 ? (p.cost * allL.lost) / leakSum : 0 }))
    .filter((p) => p.cost >= 0.5)
    .sort((a, b) => b.cost - a.cost);
  const holdBest = [...leakRaw].sort((a, b) => b.keeps - a.keeps)[0];
  const leak = { parts: leakParts, hold: holdBest && holdBest.keeps >= 1 ? { label: LINE_NAME[holdBest.line], keeps: holdBest.keeps } : null };

  const openNow = health.filter((h) => h.unit.forecast !== 'next').reduce((n, h) => n + h.credit, 0);
  const forecastNotes = forecastMoves({
    plan,
    name,
    early,
    toGo,
    perWeek,
    carriedCount,
    commit: commitL,
    stretch: stretchL,
    all: allL,
    must: mc.must,
    cushion: mc.cushion,
    loseCost: costOfLosing(plan, ptd, qtd, allL, mc.must),
    health,
    uncalled,
    leak,
  });
  const need = pipeNeed(openNow, toGo, winRate(deals, lost, calendar.today));
  const kicker = kickerLine(plan, qtd, health, calendar.today);

  async function run(go: () => Promise<{ error?: string }>) {
    setError(null);
    let res: { error?: string };
    try {
      res = await go();
    } catch {
      res = { error: 'Could not reach the server. Check your connection and try again.' };
    }
    if (res.error) setError(res.error);
  }
  const ids = (h: UnitHealth) => h.unit.quotes.map((q) => q.id);

  function call(h: UnitHealth, f: Forecast) {
    const next = h.unit.forecast === f ? null : f;
    setPicked((c) => ({ ...c, ...Object.fromEntries(ids(h).map((id) => [id, next])) }));
    // Called in for this period: a date that kept it out goes, as it does on the server.
    if ((next === 'commit' || next === 'stretch') && h.unit.closeDate && h.unit.closeDate >= end) {
      setDates((c) => ({ ...c, ...Object.fromEntries(ids(h).map((id) => [id, null])) }));
    }
    if (onForecast) void run(() => onForecast(ids(h), next));
  }
  function closeOn(h: UnitHealth, date: string | null) {
    setDates((c) => ({ ...c, ...Object.fromEntries(ids(h).map((id) => [id, date])) }));
    if (onCloseDate) void run(() => onCloseDate(ids(h), date));
  }
  function lose(h: UnitHealth, reason: LostReason | null, note?: string | null, checkBackOn?: string | null) {
    if (!onLose) return;
    const got = ids(h);
    setGone((g) => new Set([...g, ...got]));
    void run(() => onLose(got, reason, note, checkBackOn));
    if (onReopen) {
      setUndo({ ids: got, name: h.unit.label || 'The quote' });
      window.setTimeout(() => setUndo((u) => (u && u.ids[0] === got[0] ? null : u)), 9000);
    }
  }
  function undoLose() {
    if (!undo || !onReopen) return;
    const got = undo.ids;
    setUndo(null);
    setGone((g) => new Set([...g].filter((id) => !got.includes(id))));
    void run(() => onReopen(got));
  }
  async function offer(q: Quote, deal: DealInput | null) {
    const act = deal ? onMakeOffer && (() => onMakeOffer(q.id, deal, lastDay)) : onWithdrawOffer && (() => onWithdrawOffer(q.id));
    if (!act) return;
    setOfferBusy(q.id);
    await run(act);
    setOfferBusy(null);
  }

  return (
    <>
      <section className="pv-top" aria-labelledby="pv-h">
        <header className="co-head">
          <h2 id="pv-h" className="cd-h">
            {early ? `Start of ${name}` : closing ? `Close out ${name}` : `Forecast ${name}`}
          </h2>
          <p className="co-sub">
            {early
              ? `${carriedCount ? `Carrying ${carriedCount} open ${carriedCount === 1 ? 'decision' : 'decisions'} from ${prevName}` : `Nothing carried over from ${prevName}`} · `
              : ''}
            {left > 0 ? `${left} ${left === 1 ? 'day' : 'days'} left` : 'Last day'} · {fmtCredit(plan, ptd.creditBooked)} booked of {fmtCredit(plan, plan.quota)}
            {!early && (ptd.creditBooked < plan.quota ? ` · ${fmtCredit(plan, plan.quota - ptd.creditBooked)} to go` : ' · quota reached')}
          </p>
        </header>
        <ForecastCard plan={plan} name={name} ladder={lad} scenarios={scenarios} moves={forecastNotes} need={need} kicker={kicker} />
      </section>
      {undo && (
        <p className="pv-undo" role="status">
          {undo.name} is marked lost.{' '}
          <button type="button" className="btn-text" onClick={undoLose}>
            Undo
          </button>
        </p>
      )}
      <PipelineTable
        plan={plan}
        rows={rows}
        domain={domain}
        marks={marks}
        today={calendar.today}
        lastDay={lastDay}
        early={early}
        offerBusy={offerBusy}
        onCall={call}
        onCloseDate={closeOn}
        onLose={onLose ? lose : undefined}
        onOffer={(q, d) => void offer(q, d)}
        openHref={openHref}
      />
      {error && (
        <p className="history-error" role="alert">
          {error}
        </p>
      )}
    </>
  );
}
