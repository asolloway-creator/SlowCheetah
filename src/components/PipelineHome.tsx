'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import {
  planForPeriod,
  type Calendar,
  type CompPlan,
  type DealAccount,
  type DealInput,
  type Forecast,
  type LostReason,
  type Opening,
  type OpeningInput,
  LOST_REASONS,
  type PeriodToDate,
  type QuarterToDate,
  type Quote,
} from '@/lib/calc';
import type { DealRow, LostDeal, LostQuote } from '@/lib/queries';
import DealStage from '@/components/DealStage';
import Overview from '@/components/Overview';
import ClosedWon from '@/components/ClosedWon';
import AppShell, { type View } from '@/components/app/AppShell';
import PipelineView from '@/components/PipelineView';
import NeedsYou from '@/components/NeedsYou';
import type { FindItem } from '@/components/app/FindDeal';
import { unitHealth } from '@/lib/health';
import { quarterView, type QuarterView } from '@/lib/rollover';
import { lineStats, usualDiscounts, type Line, type Targets } from '@/components/discounts';
import type { GoalRow } from '@/lib/history';

type Result = { error?: string };
type AccountMeta = { id?: string | null; name?: string; oneDecision?: boolean; from?: { kind: 'quote' | 'deal'; id: string } | null } | null;
type BookMeta = { name?: string; bookedOn?: string; account?: AccountMeta; kind?: 'deal' | 'upsell' };

/**
 * The signed-in workspace, one view at a time inside the app frame
 * (AppShell): Home (where the rep stands), the Deal desk (pricing a deal),
 * Pipeline (the period's forecast, its health and every open decision),
 * Closed (what's booked) and Discounts. Every view reads the same data; every save
 * revalidates it. `linkBase` points the sidebar at a fixture instead of the
 * real pages (dev only), and `open` is what the deal desk opens on.
 */
export default function PipelineHome({
  view = 'home',
  email = '',
  linkBase,
  open = {},
  navPinned = null,
  plan,
  ptd,
  qtd,
  opening,
  quotes,
  deals,
  onSave,
  onSaveQuote,
  onDeleteQuote,
  onDeleteDeal,
  onUnbookDeal,
  onOpening,
  onUpdateDeal,
  onRate,
  calendar,
  targets = {},
  onTarget,
  accounts = [],
  onForecast,
  onUpdateAccount,
  onAssignAccount,
  onLoseQuotes,
  onReopenQuotes,
  onDismissCheckBack,
  lostDeals = [],
  lostQuote = null,
  onMakeOffer,
  onWithdrawOffer,
  quarter = null,
  lastCredit = 0,
  lastPtd = null,
  history = { goals: [], saved: null, timeZone: 'UTC' },
  onUnit,
  onCloseDate,
  lost = [],
}: {
  view?: View;
  email?: string;
  linkBase?: string;
  /** What the deal desk opens on: a quote, a booked deal to change, or a new deal (a stamp). */
  open?: { quote?: string; deal?: string; fresh?: string; lens?: string; add?: string };
  /** The sidebar pinned open (the rep's choice, from a cookie); null if unmade. */
  navPinned?: boolean | null;
  plan: CompPlan;
  ptd: PeriodToDate;
  qtd: QuarterToDate | null;
  opening: Opening | null;
  quotes: Quote[];
  deals: DealRow[];
  onSave: (deal: DealInput, meta?: BookMeta) => Promise<Result>;
  onUpdateDeal: (id: string, deal: DealInput, meta?: BookMeta) => Promise<Result>;
  onRate: (rate: number | null) => Promise<Result>;
  calendar: Calendar;
  /** The calendar quarter month by month (with a Quarterly Bonus), and the
   *  quota credit the period just ended came to. */
  quarter?: QuarterView | null;
  lastCredit?: number;
  /** Where the period just ended stands: what a deal booked into it late is priced against. */
  lastPtd?: PeriodToDate | null;
  /** What Closed Won reads history from: the goal each period had, the saved starting point, the rep's zone. */
  history?: { goals: GoalRow[]; saved: Opening | null; timeZone: string };
  /** ARR or MRR on screen, saved with the plan. */
  onUnit?: (unit: 'arr' | 'mrr') => Promise<Result>;
  /** When the rep expects open quotes to close. */
  onCloseDate?: (ids: string[], date: string | null) => Promise<Result>;
  /** Quotes marked lost in the last 90 days, for the win rate. */
  lost?: { closedAt: string; reason: string | null }[];
  /** The rep's own discount targets, per line. */
  targets?: Targets;
  onTarget?: (line: Line, pct: number | null) => Promise<Result>;
  onSaveQuote: (q: { id?: string | null; name: string; deal: DealInput; account?: AccountMeta }) => Promise<Result & { id?: string }>;
  onDeleteQuote: (id: string) => Promise<Result>;
  onDeleteDeal: (id: string) => Promise<Result>;
  /** A booked deal back to an open quote. */
  onUnbookDeal: (id: string) => Promise<Result & { id?: string }>;
  onOpening: (o: OpeningInput) => Promise<Result>;
  /** The rep's accounts: buyers with several deals. */
  accounts?: DealAccount[];
  /** The rep's call on open quotes. */
  onForecast?: (ids: string[], forecast: Forecast | null) => Promise<Result>;
  onUpdateAccount?: (id: string, patch: { name?: string; oneDecision?: boolean }) => Promise<Result>;
  onLoseQuotes?: (ids: string[], reason: LostReason | null, note?: string | null, checkBackOn?: string | null) => Promise<Result>;
  /** Lost quotes back on the open list (Undo, a check-back, Reopen). */
  onReopenQuotes?: (ids: string[]) => Promise<Result>;
  onDismissCheckBack?: (id: string) => Promise<Result>;
  /** Every lost quote: what search finds, and what asked to be checked on. */
  lostDeals?: LostDeal[];
  /** The lost quote the desk was opened on, from search. */
  lostQuote?: LostQuote | null;
  /** A sign-by offer on an open quote, and taking it back. */
  onMakeOffer?: (id: string, deal: DealInput, expires: string) => Promise<Result>;
  onWithdrawOffer?: (id: string) => Promise<Result>;
  onAssignAccount?: (target: { kind: 'quote' | 'deal'; id: string }, account: AccountMeta) => Promise<Result & { accountId?: string | null }>;
}) {
  // ARR or MRR: shows at once everywhere below, then saves.
  const [unit, setUnit] = useState<'arr' | 'mrr'>(plan.display_unit ?? 'arr');
  const shown: CompPlan = { ...plan, display_unit: unit };
  function pickUnit(u: 'arr' | 'mrr') {
    setUnit(u);
    void onUnit?.(u);
  }
  // The plan as it pays this period, with the rate from the rep's statement.
  const paying = planForPeriod(shown, opening);
  // Without the server's (in the rep's own zone), the browser's.
  const usual = usualDiscounts(plan, deals, calendar.today);
  const stats = lineStats(plan, deals, calendar.today);
  const quarterNow = quarter ?? (qtd ? quarterView(deals, qtd.saasArrBooked, calendar.today, Intl.DateTimeFormat().resolvedOptions().timeZone) : null);
  const router = useRouter();
  const href = linkBase ? (v: View) => `${linkBase}${linkBase.includes('?') ? '&' : '?'}v=${v}` : undefined;
  const to = (v: View, q = '') => {
    const base = href ? href(v) : v === 'home' ? '/' : `/${v}`;
    return q ? `${base}${base.includes('?') ? '&' : '?'}${q}` : base;
  };

  // What the top bar's search finds: open quotes, the accounts they're in,
  // and booked deals, each opening on the deal desk.
  const acctName = new Map(accounts.map((a) => [a.id, a.name]));
  const CALL: Record<string, string> = { commit: 'Commit', stretch: 'Stretch', next: 'Next month' };
  const reasonName = (key: string | null) => (key ? (LOST_REASONS.find((r) => r.key === key)?.label ?? null) : null);
  const day = (iso: string) => new Date(iso).toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
  const find: FindItem[] = [
    ...quotes.map((q) => {
      const a = q.accountId ? acctName.get(q.accountId) : undefined;
      return {
        key: `q:${q.id}`,
        label: q.name.trim() || 'Unnamed quote',
        sub: ['Open quote', a, q.forecast ? CALL[q.forecast] : null].filter(Boolean).join(' · '),
        also: a,
        href: to('deals', `quote=${q.id}`),
      };
    }),
    ...accounts.flatMap((a) => {
      const open = quotes.filter((q) => q.accountId === a.id);
      if (!open.length || !a.name.trim()) return [];
      return [{ key: `a:${a.id}`, label: a.name, sub: `Account · ${open.length} open`, href: to('deals', `quote=${open[0].id}`) }];
    }),
    ...deals
      .filter((d) => d.name.trim())
      .map((d) => {
        const a = d.account_id ? acctName.get(d.account_id) : undefined;
        return { key: `d:${d.id}`, label: d.name, sub: ['Closed Won', day(d.created_at), a].filter(Boolean).join(' · '), also: a, href: to('deals', `deal=${d.id}`) };
      }),
    ...lostDeals
      .filter((d) => d.name.trim())
      .map((d) => ({ key: `l:${d.id}`, label: d.name, sub: ['Closed lost', reasonName(d.reason)].filter(Boolean).join(' · '), href: to('deals', `quote=${d.id}`) })),
  ];

  // The count on the menu: decisions going cold; in the last week of the
  // period, with none cold, the days left.
  const cold = unitHealth(paying, ptd, quotes, accounts, calendar.today).filter((h) => h.flags.length > 0).length;
  const badges = cold > 0
    ? { pipeline: { text: String(cold), tone: 'red' as const, label: `${cold} going cold` } }
    : calendar.daysLeft <= 7
      ? { pipeline: { text: `${calendar.daysLeft}d`, tone: 'sun' as const, label: `${calendar.daysLeft} ${calendar.daysLeft === 1 ? 'day' : 'days'} left` } }
      : {};

  let content: React.ReactNode;
  if (view === 'deals') {
    const editRow = open.deal ? (deals.find((d) => d.id === open.deal) ?? null) : null;
    content = (
      <DealStage
        // A new address (a quote, a deal, New deal again) starts the desk over.
        key={`${open.quote ?? ''}|${open.deal ?? ''}|${open.fresh ?? ''}`}
        plan={paying}
        ptd={ptd}
        qtd={qtd}
        demo={false}
        variant="app"
        lastPtd={lastPtd}
        booked={deals}
        onSave={onSave}
        onUpdateDeal={onUpdateDeal}
        calendar={calendar}
        targets={targets}
        usual={usual}
        stats={stats}
        quotes={quotes}
        onSaveQuote={onSaveQuote}
        onDeleteQuote={onDeleteQuote}
        onLoseQuotes={onLoseQuotes}
        onUnbookDeal={onUnbookDeal}
        accounts={accounts}
        onUpdateAccount={onUpdateAccount}
        onAssignAccount={onAssignAccount}
        initialQuoteId={open.quote ?? null}
        initialEdit={editRow}
        bookedHref={to('closed')}
        addBookedHref={to('closed', 'add=1')}
        onReopenQuotes={onReopenQuotes}
        lostQuote={lostQuote}
        quoteHref={(id) => to('deals', `quote=${id}`)}
      />
    );
  } else if (view === 'pipeline') {
    content = (
      <div className="as-view">
        <PipelineView
          plan={paying}
          ptd={ptd}
          qtd={qtd}
          quotes={quotes}
          accounts={accounts}
          deals={deals}
          lost={lost}
          calendar={calendar}
          targets={targets}
          usual={usual}
          stats={stats}
          onForecast={onForecast}
          onCloseDate={onCloseDate}
          onLose={onLoseQuotes}
          onReopen={onReopenQuotes}
          onMakeOffer={onMakeOffer}
          onWithdrawOffer={onWithdrawOffer}
          openHref={(id) => to('deals', `quote=${id}`)}
        />
        {!quotes.length && <p className="as-empty">No open quotes. Save a quote on the Deal Desk and it shows here to call.</p>}
      </div>
    );
  } else if (view === 'closed') {
    content = (
      <div className="as-view">
        <ClosedWon
          plan={paying}
          deals={deals}
          goals={history.goals}
          saved={history.saved}
          timeZone={history.timeZone}
          calendar={calendar}
          accounts={accounts}
          targets={targets}
          onTarget={onTarget}
          initialLens={open.lens === 'discounts' ? 'discounts' : 'attainment'}
          initialAdd={open.add === '1'}
          onDelete={onDeleteDeal}
          onEdit={(d) => router.push(to('deals', `deal=${d.id}`))}
          onUnbook={(d) => onUnbookDeal(d.id)}
          onAddBooked={(i) =>
            onSave(
              { oneTime: 0, subscription: i.arr, subMode: 'acv', units: 1, oneTimeDiscountPct: 0, subscriptionDiscountPct: 0 },
              { name: i.name, bookedOn: i.bookedOn, account: i.account, kind: i.kind },
            )
          }
        />
      </div>
    );
  } else {
    content = (
      <Overview
        plan={paying}
        basePlan={shown}
        ptd={ptd}
        qtd={qtd}
        opening={opening}
        deals={deals}
        onOpening={onOpening}
        onRate={onRate}
        calendar={calendar}
        targets={targets}
        quarter={quarterNow}
        lastCredit={lastCredit}
        quotes={quotes}
        accounts={accounts}
        deskHref={to('deals')}
        needs={
          <NeedsYou
            plan={paying}
            ptd={ptd}
            qtd={qtd}
            quotes={quotes}
            accounts={accounts}
            today={calendar.today}
            left={calendar.daysLeft}
            openHref={(id) => to('deals', `quote=${id}`)}
            pipelineHref={to('pipeline')}
            checkBacks={lostDeals.filter((d) => d.checkBackOn && d.checkBackOn <= calendar.today)}
            onReopen={onReopenQuotes}
            onDismiss={onDismissCheckBack}
          />
        }
      />
    );
  }

  return (
    <AppShell
      view={view}
      email={email}
      unit={plan.quota_basis === 'arr' && onUnit ? unit : undefined}
      onUnit={plan.quota_basis === 'arr' && onUnit ? pickUnit : undefined}
      href={href}
      pinned={navPinned}
      find={find}
      badges={badges}
    >
      {content}
    </AppShell>
  );
}
