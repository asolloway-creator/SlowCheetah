'use client';

import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import Link from 'next/link';
import LostReasons from '@/components/LostReasons';
import { useRouter, useSearchParams } from 'next/navigation';
import {
  calc,
  LOST_REASONS,
  saasBaseOf,
  saasPaid,
  type LostReason,
  periodLabel,
  type CompPlan,
  type DealAccount,
  type DealInput,
  type PeriodToDate,
  type QuarterToDate,
  type Quote,
} from '@/lib/calc';
import { fmt, fmtCredit, fmtMoney, fmtRatePct, periodNoun, revUnit, revWord, toRev } from '@/lib/format';
import QuotaLine from '@/components/QuotaLine';
import { closeWith } from '@/lib/closeout';
import { rebookedAt, withoutDeal } from '@/lib/rollover';
import DealForm from '@/components/DealForm';
import Outcome from '@/components/Outcome';
import DiscountSlider from '@/components/DiscountSlider';
import Ledger, { type LedgerRow } from '@/components/Ledger';
import PinnedOutcome from '@/components/PinnedOutcome';
import TweenedMoney from '@/components/TweenedMoney';
import KickerOutcome from '@/components/KickerOutcome';
import DealResult from '@/components/DealResult';
import QuotesRail, { quoteLabel } from '@/components/QuotesRail';
import AccountPicker, { type AccountChoice } from '@/components/AccountPicker';
import { track, trackOnce, type TrackContext } from '@/lib/track';
import type { DealRow, LostQuote } from '@/lib/queries';
import { isReflex, type LineStats, type Targets, type Usual } from '@/components/discounts';
import {
  EMPTY,
  SAMPLE,
  costOf,
  crossEffect,
  holdLinePct,
  kickerCrossDiscountPct,
  kickerGroundingDetail,
  kickerOutcomeCopy,
  isEmpty,
  outcome,
  outcomeCopy,
  sliderCaption,
  appSliderCaption,
} from '@/components/opening';
import { showcaseScript, type ShowcaseScript } from '@/components/showcase';
import { useShowcase, type Beat } from '@/components/useShowcase';

/** Splits "This deal triggers your accelerator. Every deal after..." into a bold lead and the rest. */
function leadSentence(s: string): [string, string] {
  const i = s.indexOf('. ');
  return i > 0 ? [s.slice(0, i + 1), s.slice(i + 2)] : [s, ''];
}

/**
 * The landing card's narration, one line per beat of its story: the ask,
 * the loss the moment the bonus line is crossed, IOI pointing at where to
 * stop, then both outcomes side by side. Every figure comes from the script.
 */
function Narration({ beat, crossed, s }: { beat: Beat; crossed: boolean; s: ShowcaseScript }) {
  let line: ReactNode;
  if (beat === 'ready') line = 'A prospect wants a discount.';
  else if (beat === 'ask')
    line = crossed ? <>Past {fmtRatePct(s.line)}, your Quarterly&nbsp;Bonus is gone.</> : <>Prospect asks for {fmtRatePct(s.ask)} off.</>;
  else if (beat === 'hold') line = 'IOI shows you where to stop.';
  else {
    line = (
      <>
        At {fmtRatePct(s.ask)}, you lose a <span className="is-red">{fmt(s.lost)}</span> Quarterly&nbsp;Bonus. At{' '}
        {fmtRatePct(s.hold)}, you keep it.
      </>
    );
  }
  const key = beat === 'ask' && crossed ? 'lost' : beat === 'free' ? 'done' : beat;
  return (
    <div className="dc-narration">
      <p key={key} className="dc-narration-line fade-up">
        {line}
      </p>
    </div>
  );
}

/** The other side of the story's last point, under the slider once it holds. */
const customerSide = (s: ShowcaseScript) =>
  `${s.ask - s.hold === 1 ? 'That last point is' : 'The difference is'} worth ${fmt(s.customerYear)} a year to your prospect.`;

/**
 * The deal page. Left: the intro (a title, or the landing hero), then the
 * deal builder on a panel that rises under the result. Right: the result
 * card on a sunflower block, then where the period stands. Works against
 * the browser store (demo) and the server actions (signed in) alike.
 *
 * On the landing page, before a visitor has a plan of their own, it's the
 * showcase instead: the hero and the card alone, the card playing its story
 * (useShowcase). The builder comes with their own plan.
 */
/** The account a deal belongs to, as the card holds it until it's saved:
 *  `id` null for one being made now, `from` the deal or quote it started
 *  from (which joins it when this one is saved). */
type DiscKey = 'subscriptionDiscountPct' | 'oneTimeDiscountPct' | 'hardwareDiscountPct';
const DISC_LABEL: Record<DiscKey, string> = { subscriptionDiscountPct: 'Subscription', oneTimeDiscountPct: 'Services', hardwareDiscountPct: 'Equipment' };

type AccountDraft = { id: string | null; name: string; oneDecision: boolean; from?: { kind: 'quote' | 'deal'; id: string } | null };
type BookMeta = { name?: string; bookedOn?: string; account?: AccountDraft | { id: string } | null };

/** One empty list, so leaving `booked` out never reads as a change. */
const NO_DEALS: DealRow[] = [];

/** A booked deal's lines, as the card holds them. */
function dealFromRow(row: DealRow): DealInput {
  return {
    oneTime: row.one_time_amount,
    subscription: row.subscription_amount,
    subMode: row.subscription_mode,
    units: Math.max(1, row.units),
    oneTimeDiscountPct: row.one_time_discount_pct,
    subscriptionDiscountPct: row.subscription_discount_pct,
    hardware: row.hardware_amount ?? 0,
    hardwareDiscountPct: row.hardware_discount_pct ?? 0,
  };
}

/** 'YYYY-MM-DD' of a stored moment, in this browser's zone. */
function localDay(iso: string): string {
  const d = new Date(iso);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

/** The period a day falls in, named the way the rep reads it: "November", or "Q3" for a quarter. */
function periodName(period: 'month' | 'quarter', ymd: string): string {
  const [y, m] = ymd.split('-').map(Number);
  return period === 'quarter' ? `Q${Math.floor((m - 1) / 3) + 1}` : new Date(y, m - 1, 1).toLocaleDateString('en-US', { month: 'long' });
}
const quarterOf = (ymd: string) => `${ymd.slice(0, 4)}-${Math.floor((Number(ymd.slice(5, 7)) - 1) / 3)}`;

export default function DealStage({
  plan,
  ptd: ptdIn,
  qtd: qtdIn,
  demo,
  onSave,
  initialDeal,
  intro,
  variant = 'stage',
  top,
  after,
  onUpdateDeal,
  calendar,
  lastPtd = null,
  booked = NO_DEALS,
  targets,
  usual,
  stats,
  quotes = [],
  onSaveQuote,
  onDeleteQuote,
  onLoseQuotes,
  onReopenQuotes,
  lostQuote = null,
  quoteHref,
  addBookedHref,
  onUnbookDeal,
  initialQuoteId = null,
  initialEdit = null,
  bookedHref,
  accounts = [],
  onUpdateAccount,
  onAssignAccount,
}: {
  plan: CompPlan;
  ptd: PeriodToDate;
  /** Only needed (and only fetched by callers) when plan.quarterly_kicker
   *  is set — the calendar-quarter aggregate the bonus card measures against. */
  qtd?: QuarterToDate | null;
  demo: boolean;
  /** Books the deal; in the workspace, with its name and the day it was booked. */
  onSave: (deal: DealInput, meta?: BookMeta) => Promise<{ error?: string }>;
  /** Saves changes to a booked deal reopened from the booked list. */
  onUpdateDeal?: (id: string, deal: DealInput, meta?: BookMeta) => Promise<{ error?: string }>;
  /** Today, the period's first day and the one before it, in the rep's zone
   *  ('YYYY-MM-DD'): the range a booked day can be picked from. */
  calendar?: { today: string; periodStart: string; lastStart: string };
  /** Where the period just ended stands, for a deal booked into it late. */
  lastPtd?: PeriodToDate | null;
  /** The rep's booked deals: where one being changed falls among them decides its rate. */
  booked?: DealRow[];
  /** The rep's own discount targets, shown where each discount is typed. */
  targets?: Targets;
  /** What the rep usually gives per line, from their booked deals. */
  usual?: Usual;
  /** What each line's discounts added up to over the last 90 days. */
  stats?: LineStats;
  initialDeal?: DealInput;
  /** Top-left content beside the result card. Defaults to a page title. */
  intro?: ReactNode;
  /** 'app' is the signed-in workspace: no stage dressing (the sunflower
   *  block, the rising panel, page titles), the open quotes in a column of
   *  their own beside the fields and the card, everything at working size. */
  variant?: 'stage' | 'app';
  /** Above the workspace (the home page's numbers), given "New deal". */
  top?: (p: { onNew: () => void }) => ReactNode;
  /** Under the deal fields (the home page's booked deals), given a way to
   *  reopen a booked deal in the card. */
  after?:
    | ReactNode
    | ((api: {
        editDeal: (row: DealRow) => void;
        addDealToAccount: (row: DealRow) => void;
        unbookDeal: (row: DealRow) => Promise<{ error?: string }>;
        editingId: string | null;
      }) => ReactNode);
  /** The rep's open quotes, most recently worked first. */
  quotes?: Quote[];
  onSaveQuote?: (q: { id?: string | null; name: string; deal: DealInput; account?: AccountDraft | null }) => Promise<{ error?: string; id?: string }>;
  onDeleteQuote?: (id: string) => Promise<{ error?: string }>;
  /** Closed lost: keeps the quote, with its reason, out of the open list. */
  onLoseQuotes?: (ids: string[], reason: LostReason | null, note?: string | null, checkBackOn?: string | null) => Promise<{ error?: string }>;
  /** Lost quotes back on the open list. */
  onReopenQuotes?: (ids: string[]) => Promise<{ error?: string }>;
  /** A lost quote opened from search: its deal is on the card, with why it was lost. */
  lostQuote?: LostQuote | null;
  /** Where a quote opens on the desk. */
  quoteHref?: (id: string) => string;
  /** The Closed page with its add-booked form open: revenue booked without a quote. */
  addBookedHref?: string;
  /** A booked deal back in the pipeline as an open quote. */
  onUnbookDeal?: (id: string) => Promise<{ error?: string; id?: string }>;
  /** The quote the page opens on (signed in: the most recent one). */
  initialQuoteId?: string | null;
  /** A booked deal the page opens on, to change it (Closed's Edit). */
  initialEdit?: DealRow | null;
  /** Where booked deals are listed (Closed Won), for the line after booking. */
  bookedHref?: string;
  /** The rep's accounts: buyers with several deals. */
  accounts?: DealAccount[];
  /** Renames an account, or changes whether its deals close as one. */
  onUpdateAccount?: (id: string, patch: { name?: string; oneDecision?: boolean }) => Promise<{ error?: string }>;
  /** Puts a saved quote or booked deal in an account, or takes it out. */
  onAssignAccount?: (
    target: { kind: 'quote' | 'deal'; id: string },
    account: AccountDraft | null,
  ) => Promise<{ error?: string; accountId?: string | null }>;
}) {
  const startQuote = initialQuoteId ? (quotes.find((q) => q.id === initialQuoteId) ?? null) : null;
  const [deal, setDeal] = useState<DealInput>(
    initialEdit ? dealFromRow(initialEdit) : (startQuote?.deal ?? lostQuote?.deal ?? initialDeal ?? (demo ? SAMPLE : EMPTY)),
  );
  // The open quote on the card, if the deal on it is one. Quotes are deals the
  // rep is still working: saved to come back to, booked when they close.
  const [activeQuote, setActiveQuote] = useState<string | null>(initialEdit ? null : (startQuote?.id ?? null));
  const [naming, setNaming] = useState(false);
  const [quoteName, setQuoteName] = useState('');
  const [quoteBusy, setQuoteBusy] = useState(false);
  const [quoteError, setQuoteError] = useState<string | null>(null);
  const [removing, setRemoving] = useState(false);
  const [losing, setLosing] = useState(false);
  const [lostName, setLostName] = useState<{ id: string; name: string } | null>(null);
  const [dirty, setDirty] = useState(false);
  // The last discount the rep moved, held on the card: where it started and what Earned was then.
  const [change, setChange] = useState<{ ctx: string; key: DiscKey; from: number; earned: number; at: number } | null>(null);
  const [pending, setPending] = useState(false);
  const [msg, setMsg] = useState<{ booked?: boolean; updated?: boolean; quoted?: boolean; error?: string }>({});
  // A booked deal reopened to change it, and what's typed in for booking.
  const [editing, setEditing] = useState<{ id: string; deal: DealInput; row: DealRow } | null>(
    initialEdit ? { id: initialEdit.id, deal: dealFromRow(initialEdit), row: initialEdit } : null,
  );
  const [bookedOn, setBookedOn] = useState(initialEdit ? localDay(initialEdit.created_at) : (calendar?.today ?? ''));
  // A deal closed in the period just ended and found after it is priced there:
  // against what that period had booked, at the rate it paid.
  const late = Boolean(calendar && lastPtd && bookedOn && bookedOn < calendar.periodStart);
  // A booked deal in the card is priced against the period without itself,
  // or it would count twice (only when it is in the period being priced).
  const ptdBooked = useMemo<PeriodToDate>(() => {
    const base = late && lastPtd ? lastPtd : ptdIn;
    if (!editing || !calendar) return base;
    const zone = Intl.DateTimeFormat().resolvedOptions().timeZone;
    const when = rebookedAt(editing.row, bookedOn || localDay(editing.row.created_at), calendar.today, zone);
    const period = late ? { start: calendar.lastStart, end: calendar.periodStart } : { start: calendar.periodStart };
    return withoutDeal(plan, base, editing.row, booked, when, period, zone);
  }, [plan, ptdIn, lastPtd, late, editing, calendar, booked, bookedOn]);
  const qtdBooked = useMemo<QuarterToDate | null | undefined>(() => {
    if (!editing || !qtdIn) return qtdIn;
    // On a retro plan the deal takes its bumped share out, and the whole
    // period's bump with it if the line isn't reached without it.
    const own = calendar && lastPtd && localDay(editing.row.created_at) < calendar.periodStart ? lastPtd : ptdIn;
    const r = editing.row;
    const rest = {
      ...own,
      creditBooked: own.creditBooked - r.quota_credit,
      saasBooked: Math.max(0, (own.saasBooked ?? 0) - saasBaseOf(r)),
    };
    const share = (saasPaid(plan, own) ?? r.saas_commission) - (saasPaid(plan, rest) ?? 0);
    return {
      saasArrBooked: Math.max(0, qtdIn.saasArrBooked - r.arr),
      saasCommissionBooked: Math.max(0, qtdIn.saasCommissionBooked - share),
    };
  }, [plan, qtdIn, ptdIn, lastPtd, calendar, editing]);
  const [bookName, setBookName] = useState(initialEdit?.name ?? startQuote?.name ?? '');
  // "Booked" says its piece and goes, so it never sits on the next deal.
  useEffect(() => {
    if (!msg.booked && !msg.updated && !msg.quoted) return;
    const t = window.setTimeout(() => setMsg((m) => (m.booked || m.updated || m.quoted ? {} : m)), 6000);
    return () => window.clearTimeout(t);
  }, [msg.booked, msg.updated, msg.quoted]);

  // The landing page's card: the stock sample, before the visitor has a plan
  // of their own. No deal builder and no booking. The card plays its one
  // story by itself (useShowcase), then hands the slider over. The builder
  // arrives with their own plan, where its numbers mean something.
  const showcase = demo;
  const script = useMemo(() => (showcase ? showcaseScript(plan, SAMPLE, ptdBooked, qtdBooked ?? null) : null), [showcase, plan, ptdBooked, qtdBooked]);
  // The story's own moves are never the visitor's input: never dirty, so
  // they can't count as a drag or a bonus-line crossing.
  const setDiscount = useCallback((pct: number) => {
    setDeal((d) => ({ ...d, subscriptionDiscountPct: pct }));
    setDirty(false);
  }, []);
  const show = useShowcase({
    enabled: showcase,
    ask: script?.ask ?? null,
    hold: script?.hold ?? null,
    setDiscount,
    targetId: 'deal-card',
  });

  const quotesOn = !showcase && Boolean(onSaveQuote);
  const active = quotes.find((q) => q.id === activeQuote) ?? null;

  // The account of the deal on the card: as saved, unless the rep has
  // changed it here (undefined: as saved; null: taken out of its account).
  const [acctDraft, setAcctDraft] = useState<AccountDraft | null | undefined>(undefined);
  const savedAccountId = active?.accountId ?? editing?.row.account_id ?? null;
  const savedAccount = savedAccountId ? (accounts.find((a) => a.id === savedAccountId) ?? null) : null;
  // The deals of the account this quote decides with: booked together.
  const siblingsOf = savedAccount?.oneDecision ? quotes.filter((q) => q.accountId === savedAccount.id) : [];
  const acct: AccountDraft | null =
    acctDraft !== undefined ? acctDraft : savedAccount ? { id: savedAccount.id, name: savedAccount.name, oneDecision: savedAccount.oneDecision } : null;

  // What the card prices the deal against: the month the rep actually
  // expects. What's booked, plus the quotes they've called Commit, plus the
  // rest of this deal's account when it decides as one (they close
  // together). A deal called for next period is priced as next period, from
  // zero, with the rest of its account. "Booked only" is the narrow view.
  const [basisMode, setBasisMode] = useState<'expected' | 'booked'>('expected');
  const basis = useMemo(() => {
    if (variant !== 'app' || demo) return null;
    // Closed in the period just ended: priced there, on what it had booked.
    // Its quarter is today's unless that period was in the quarter before.
    if (late && calendar) {
      const sameQuarter = quarterOf(calendar.lastStart) === quarterOf(calendar.periodStart);
      return { kind: 'booked' as const, ptd: ptdBooked, qtd: sameQuarter ? (qtdBooked ?? null) : null, commits: [] as Quote[], siblings: [] as Quote[], account: null, ids: new Set<string>() };
    }
    const ownAccount = savedAccount?.oneDecision ? savedAccount : null;
    const siblings = ownAccount ? quotes.filter((q) => q.accountId === ownAccount.id && q.id !== activeQuote) : [];
    const sibIds = new Set(siblings.map((q) => q.id));
    const commits = quotes.filter((q) => q.forecast === 'commit' && q.id !== activeQuote && !sibIds.has(q.id));
    const ids = new Set([...siblings, ...commits].map((q) => q.id));
    if (active?.forecast === 'next') {
      const zero: PeriodToDate = { creditBooked: 0, commissionBooked: 0, earnedBooked: 0, hardwareBooked: 0 };
      // The quarter carries on: this period's booked deals and commits stay in it.
      const quarter = closeWith(plan, ptdBooked, qtdBooked ?? null, commits.map((q) => q.deal)).quarter;
      const run = closeWith(plan, zero, quarter, siblings.map((q) => q.deal));
      return { kind: 'next' as const, ptd: run.after, qtd: run.quarter, commits: [], siblings, account: ownAccount, ids };
    }
    if (basisMode === 'booked' || (!commits.length && !siblings.length)) {
      return { kind: 'booked' as const, ptd: ptdBooked, qtd: qtdBooked ?? null, commits, siblings, account: ownAccount, ids: new Set<string>() };
    }
    const run = closeWith(plan, ptdBooked, qtdBooked ?? null, [...commits, ...siblings].map((q) => q.deal));
    return { kind: 'expected' as const, ptd: run.after, qtd: run.quarter, commits, siblings, account: ownAccount, ids };
  }, [variant, demo, late, calendar, savedAccount, quotes, activeQuote, active, plan, ptdBooked, qtdBooked, basisMode]);
  const ptd = basis?.ptd ?? ptdBooked;
  const qtd = basis ? basis.qtd : qtdBooked;

  // Old "?plan=1" links (the plan dialog this page used to open) now go to
  // creating an account, where a plan is put in.
  const router = useRouter();
  const searchParams = useSearchParams();
  useEffect(() => {
    if (demo && searchParams.get('plan') === '1') router.replace('/signup');
  }, [demo, searchParams, router]);


  const o = useMemo(() => outcome(plan, deal, ptd), [plan, deal, ptd]);
  // The open quotes besides the one on the card, priced where the period
  // stands: what crossing the accelerator would add to them.
  const pipelineAtStake = useMemo(() => {
    // Open quotes not already in what the card counts, and not called for
    // next period.
    const others = quotes.filter((q) => q.id !== activeQuote && !basis?.ids.has(q.id) && q.forecast !== 'next');
    let base = 0;
    let commissionable = 0;
    for (const q of others) {
      const rq = calc(plan, q.deal, ptd);
      base += rq.commissionBase;
      commissionable += rq.commissionable;
    }
    return { count: others.length, base, commissionable };
  }, [quotes, activeQuote, plan, ptd, basis]);
  const copy = useMemo(() => outcomeCopy(plan, deal, o, ptd, pipelineAtStake, late), [plan, deal, o, ptd, pipelineAtStake, late]);
  // Independent of the accelerator's own outcome above — this deal can cross
  // the accelerator and cost a quarterly kicker tier at the same time. null
  // whenever the plan has no quarterly_kicker or qtd wasn't fetched.
  const xEffect = useMemo(() => (qtd ? crossEffect(plan, o, qtd) : null), [plan, o, qtd]);
  const xCopy = useMemo(() => kickerOutcomeCopy(plan, xEffect, qtd ?? null), [plan, xEffect, qtd]);
  // Where the tier is lost, not whether it currently is — positions the
  // slider's line. xEffect.costsATier at the live discount is still the only
  // thing that decides red vs. not.
  const kickerCrossPct = useMemo(() => kickerCrossDiscountPct(plan, o, qtd ?? null), [plan, o, qtd]);
  // Past a line, the most the discount can be and still keep what it's costing.
  const holdAt = useMemo(() => holdLinePct(plan, deal, ptd, qtd ?? null), [plan, deal, ptd, qtd]);
  // No bonus at stake but the deal crosses the accelerator at full price:
  // mark the most it can be discounted and still cross, the same way.
  const accelLinePct = !showcase && kickerCrossPct === null ? o.safeDiscountPct : null;
  const lineKind: 'bonus' | 'accelerator' = kickerCrossPct === null && accelLinePct !== null ? 'accelerator' : 'bonus';
  const groundingDetail = kickerGroundingDetail(plan, qtd ?? null);
  const label = periodLabel(plan.period);
  const noun = periodNoun(plan);
  const empty = isEmpty(deal);
  const subCost = costOf(plan, deal, ptd, 'subscriptionDiscountPct');
  // Against the rep's habit, as they drag: the number to beat is their own.
  // Anything red on screen — money left on the table without crossing, the
  // accelerator blocked, or a kicker tier lost. The book nudge reads as "go
  // ahead, click this", exactly wrong while the page says this costs you.
  const isCostly = copy.secondary?.tone === 'red' || xCopy?.tone === 'red';

  const ctx: TrackContext = demo ? 'sample' : 'account';
  // The signature moment: a discount the rep chose just cost them a bonus
  // tier. Only counted when their own edit caused it (dirty), never a deal
  // that loads already past the line.
  const crossed = Boolean(xEffect?.costsATier);
  const wasCrossed = useRef(crossed);
  useEffect(() => {
    if (crossed && !wasCrossed.current && dirty) trackOnce('bonus_line_crossed', ctx);
    wasCrossed.current = crossed;
  }, [crossed, dirty, ctx]);

  const set = <K extends keyof DealInput>(k: K, v: DealInput[K]) => {
    if (k in DISC_LABEL) {
      const key = k as unknown as DiscKey;
      const ctx = activeQuote ?? editing?.id ?? 'new';
      const now = Date.now();
      const earned = o.r.commissionEffective;
      const from = deal[key] ?? 0;
      // Keystrokes of one edit (1, 10, 100) are one change: it keeps its start.
      setChange((c) => (c && c.key === key && c.ctx === ctx && now - c.at < 5000 ? { ...c, at: now } : { ctx, key, from, earned, at: now }));
    } else {
      setChange(null);
    }
    setDeal((d) => ({ ...d, [k]: v }));
    setDirty(true);
    setMsg((m) => (m.booked || m.updated ? {} : m));
  };

  async function book() {
    setPending(true);
    setMsg({});
    // onSave is a server action call — a network failure or timeout rejects
    // rather than resolving to {error}, which would leave pending stuck.
    let res: { error?: string };
    // A new booking carries the card's account (an open quote's included);
    // a change to a booked deal sends it only if it was changed here.
    const account = editing ? acctDraft : (acct ?? undefined);
    const meta = app
      ? { name: bookName.trim() || active?.name || '', bookedOn: bookedOn || undefined, ...(account !== undefined ? { account } : {}) }
      : undefined;
    try {
      res = editing && onUpdateDeal ? await onUpdateDeal(editing.id, deal, meta) : await onSave(deal, meta);
    } catch {
      setPending(false);
      setMsg({ error: 'Could not reach the server. Check your connection and try again.' });
      return;
    }
    setPending(false);
    if (res.error) {
      setMsg({ error: res.error });
    } else if (editing) {
      setEditing(null);
      setAcctDraft(undefined);
      setMsg({ updated: true });
      setDeal(EMPTY);
      setDirty(false);
      setBookName('');
      setBookedOn(calendar?.today ?? '');
    } else {
      track('deal_booked', ctx);
      // A booked quote is a closed deal now: off the open list.
      if (activeQuote && onDeleteQuote) {
        try {
          await onDeleteQuote(activeQuote);
        } catch {}
      }
      setActiveQuote(null);
      setAcctDraft(undefined);
      setMsg({ booked: true });
      setDeal(EMPTY);
      setDirty(false);
      setBookName('');
      setBookedOn(calendar?.today ?? '');
    }
  }

  function openQuote(q: Quote) {
    setActiveQuote(q.id);
    setEditing(null);
    setAcctDraft(undefined);
    setBookName(q.name);
    setDeal(q.deal);
    setDirty(false);
    setMsg({});
    setNaming(false);
    setRemoving(false);
    setQuoteError(null);
  }

  // From the empty card to the first field of the builder.
  function startEntering() {
    const el = document.getElementById('sub');
    if (!el) return;
    const reduced = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    el.scrollIntoView({ behavior: reduced ? 'auto' : 'smooth', block: 'center' });
    el.focus({ preventScroll: true });
  }

  // A new deal starts empty: nothing on the card until the rep enters it.
  function newDeal() {
    setActiveQuote(null);
    setEditing(null);
    setAcctDraft(undefined);
    setBookName('');
    setBookedOn(calendar?.today ?? '');
    setDeal(EMPTY);
    setDirty(false);
    setMsg({});
    setNaming(false);
    setRemoving(false);
    setLosing(false);
    setLostName(null);
    setQuoteError(null);
  }

  async function saveQuote(asNew: boolean) {
    if (!onSaveQuote) return;
    setQuoteBusy(true);
    setQuoteError(null);
    let res: { error?: string; id?: string };
    try {
      // In the workspace the Deal name field names the quote too.
      const name = app ? bookName.trim() : asNew ? quoteName : (active?.name ?? '');
      // A new quote takes the card's account; a saved one sends it only if
      // it was changed here.
      const account = asNew ? (acct ?? undefined) : acctDraft;
      res = await onSaveQuote({ id: asNew ? null : activeQuote, name, deal, ...(account !== undefined ? { account } : {}) });
    } catch {
      res = { error: 'Could not reach the server. Check your connection and try again.' };
    }
    setQuoteBusy(false);
    if (res.error) return setQuoteError(res.error);
    if (asNew) track('quote_saved', ctx);
    if (res.id) setActiveQuote(res.id);
    setAcctDraft(undefined);
    setDirty(false);
    setNaming(false);
    setQuoteName('');
    setMsg(asNew && app ? { quoted: true } : {});
  }

  // An account that decides as one: books every one of its quotes, on the
  // day picked on the card.
  async function accountWon(qs: Quote[]) {
    setQuoteBusy(true);
    setMsg({});
    let error: string | undefined;
    for (const q of qs) {
      let res: { error?: string };
      try {
        res = await onSave(q.deal, { name: q.name, bookedOn: bookedOn || calendar?.today, ...(q.accountId ? { account: { id: q.accountId } } : {}) });
      } catch {
        res = { error: 'Could not reach the server. Check your connection and try again.' };
      }
      if (res.error) {
        error = res.error;
        break;
      }
      track('deal_booked', ctx);
      if (onDeleteQuote) {
        try {
          await onDeleteQuote(q.id);
        } catch {}
      }
    }
    setQuoteBusy(false);
    if (activeQuote && qs.some((q) => q.id === activeQuote)) {
      setActiveQuote(null);
      setAcctDraft(undefined);
      setDeal(EMPTY);
      setDirty(false);
      setBookName('');
    }
    setMsg(error ? { error } : { booked: true });
  }

  async function loseQuote(reason: LostReason | null, note: string | null, checkBackOn: string | null) {
    if (!activeQuote || !onLoseQuotes) return;
    const name = active ? quoteLabel(active) : 'The quote';
    setQuoteBusy(true);
    let res: { error?: string };
    try {
      res = await onLoseQuotes([activeQuote], reason, note, checkBackOn);
    } catch {
      res = { error: 'Could not reach the server. Check your connection and try again.' };
    }
    setQuoteBusy(false);
    if (res.error) return setQuoteError(res.error);
    const id = activeQuote;
    newDeal();
    setLostName({ id, name });
  }

  // Back on the open list, and opened on the desk.
  async function reopen(id: string) {
    if (!onReopenQuotes) return;
    setQuoteBusy(true);
    let res: { error?: string };
    try {
      res = await onReopenQuotes([id]);
    } catch {
      res = { error: 'Could not reach the server. Check your connection and try again.' };
    }
    setQuoteBusy(false);
    if (res.error) return setQuoteError(res.error);
    if (quoteHref) router.push(quoteHref(id));
    else router.refresh();
  }

  async function removeQuote() {
    if (!activeQuote || !onDeleteQuote) return;
    setQuoteBusy(true);
    let res: { error?: string };
    try {
      res = await onDeleteQuote(activeQuote);
    } catch {
      res = { error: 'Could not reach the server. Check your connection and try again.' };
    }
    setQuoteBusy(false);
    setRemoving(false);
    if (res.error) return setQuoteError(res.error);
    // The deal stays on the card, unsaved, to book or save again.
    setActiveQuote(null);
    setDirty(true);
  }

  // On the sample: put the whole sample back. On your own plan: an open quote
  // goes back to how it was saved, anything else to an empty deal. Your plan
  // and booked deals stay.
  function startOver() {
    setChange(null);
    setAcctDraft(undefined);
    if (editing) setDeal(editing.deal);
    else if (active) setDeal(active.deal);
    else setDeal(showcase ? SAMPLE : EMPTY);
    setDirty(false);
    setMsg({});
  }

  const { r } = o;
  const to = change ? (deal[change.key] ?? 0) : 0;
  const heldChange =
    change && !empty && change.ctx === (activeQuote ?? editing?.id ?? 'new') && Math.abs(to - change.from) >= 0.5 && Math.abs(r.commissionEffective - change.earned) >= 0.5
      ? { label: DISC_LABEL[change.key], from: change.from, to, delta: r.commissionEffective - change.earned, was: change.earned }
      : null;
  // What this deal adds, in the rep's own unit (MRR or ARR), after the
  // discount: the number that counts toward quota, with list beside it when
  // there is a discount. Not on a units plan, where a unit is the credit.
  const rows: LedgerRow[] = [
    ...(plan.quota_basis === 'arr' || plan.commission_style === 'months_of_mrr'
      ? [
          {
            label: `New ${revWord(plan)}`,
            value: <TweenedMoney value={toRev(plan, r.subAnnual)} duration={variant === 'app' ? 0 : undefined} />,
            suffix: r.subAnnualList !== r.subAnnual ? `· ${fmtMoney(toRev(plan, r.subAnnualList))} at list` : undefined,
          },
        ]
      : []),
    {
      label: `Lands the ${noun} at`,
      value: plan.quota_basis === 'units' ? fmtCredit(plan, r.creditAfter) : <TweenedMoney value={toRev(plan, r.creditAfter)} duration={variant === 'app' ? 0 : undefined} />,
      suffix: revUnit(plan) === 'mrr' ? 'MRR' : undefined,
    },
    ...(r.customerSavesAnnual > 0
      ? [{ label: 'Customer saves', value: <TweenedMoney value={r.customerSavesAnnual} duration={variant === 'app' ? 0 : undefined} />, suffix: 'a year' }]
      : []),
  ];

  const [lead, rest] = leadSentence(copy.sentence);
  const accelMoment = o.state === 'crossed' || o.state === 'past';

  const app = variant === 'app';
  // The card rides beside the fields and the booked deals. Taller than the
  // window, it scrolls until its bottom shows, then holds there (a sticky
  // top that's negative by the overhang); shorter, it holds under the bar.
  useEffect(() => {
    if (!app) return;
    const inner = document.querySelector<HTMLElement>('.ds.is-app .ds-aside-inner');
    if (!inner) return;
    const place = () => {
      inner.style.setProperty('--stick', `${Math.min(72, window.innerHeight - inner.offsetHeight - 16)}px`);
    };
    place();
    const ro = new ResizeObserver(place);
    ro.observe(inner);
    window.addEventListener('resize', place);
    return () => {
      ro.disconnect();
      window.removeEventListener('resize', place);
    };
  }, [app]);
  // In the workspace, a quote opened on a phone has its card below the list:
  // bring it into view (on a wide screen it's already beside it). A new deal
  // goes straight to its first field.
  function openFromRail(q: Quote) {
    openQuote(q);
    if (!app) return;
    requestAnimationFrame(() => {
      const reduced = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
      document.getElementById('deal-card')?.scrollIntoView({ behavior: reduced ? 'auto' : 'smooth', block: 'nearest' });
    });
  }
  // A booked deal back in the card, to change it.
  function editDeal(row: DealRow) {
    const d = dealFromRow(row);
    setActiveQuote(null);
    setAcctDraft(undefined);
    setEditing({ id: row.id, deal: d, row });
    setBookName(row.name);
    setBookedOn(localDay(row.created_at));
    setDeal(d);
    setDirty(false);
    setMsg({});
    setNaming(false);
    setRemoving(false);
    setQuoteError(null);
    requestAnimationFrame(() => {
      const reduced = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
      document.getElementById('deal-card')?.scrollIntoView({ behavior: reduced ? 'auto' : 'smooth', block: 'nearest' });
    });
  }
  // A closed deal's numbers as a new deal: the next location of the same
  // group, the same package to a new account. Name selected to retype.
  // Another deal for the same buyer: a new deal with these numbers, in the
  // same account (made now, named after this deal, if there isn't one).
  // The name is selected to type the new one over it.
  function addDealToAccount(src: { kind: 'quote' | 'deal'; id: string; name: string; deal: DealInput; account: AccountDraft | null }) {
    const draft: AccountDraft = src.account
      ? src.account.id
        ? src.account
        : { ...src.account, from: { kind: src.kind, id: src.id } }
      : { id: null, name: src.name.trim(), oneDecision: true, from: { kind: src.kind, id: src.id } };
    setActiveQuote(null);
    setEditing(null);
    setAcctDraft(draft);
    // Blank, so the new deal is never saved as a second copy of this one.
    setBookName('');
    setBookedOn(calendar?.today ?? '');
    setDeal(src.deal);
    setDirty(true);
    setMsg({});
    setNaming(false);
    setRemoving(false);
    setQuoteError(null);
    requestAnimationFrame(() => {
      const el = document.getElementById('dealName') as HTMLInputElement | null;
      el?.focus({ preventScroll: true });
      el?.select();
      const reduced = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
      el?.scrollIntoView({ behavior: reduced ? 'auto' : 'smooth', block: 'center' });
    });
  }
  // A booked deal back to an open quote. If it's the one open in the card,
  // the card stays on it, now as that quote.
  async function unbookDeal(row: DealRow): Promise<{ error?: string }> {
    if (!onUnbookDeal) return { error: 'That didn’t go through. Try again in a moment.' };
    const res = await onUnbookDeal(row.id);
    if (res.error) return res;
    if (editing?.id === row.id) {
      setEditing(null);
      setActiveQuote(res.id ?? null);
      setDirty(false);
      setMsg({});
    }
    return {};
  }
  function addFromRow(row: DealRow) {
    const a = row.account_id ? accounts.find((x) => x.id === row.account_id) : null;
    addDealToAccount({ kind: 'deal', id: row.id, name: row.name, deal: dealFromRow(row), account: a ? { id: a.id, name: a.name, oneDecision: a.oneDecision } : null });
  }
  // The deal or quote on the card, when it's a saved one.
  const cardSource = active
    ? { kind: 'quote' as const, id: active.id }
    : editing
      ? { kind: 'deal' as const, id: editing.id }
      : null;
  function addFromCard() {
    if (!cardSource) return;
    addDealToAccount({ ...cardSource, name: bookName, deal, account: acct });
  }
  // Changes to an account that exists save at once; a new one waits for the deal.
  async function changeAccount(patch: { name?: string; oneDecision?: boolean }, save: boolean) {
    if (!acct) return;
    setAcctDraft({ ...acct, ...patch });
    if (!acct.id) {
      setDirty(true);
      return;
    }
    if (save && onUpdateAccount) {
      try {
        const res = await onUpdateAccount(acct.id, patch);
        if (res.error) setQuoteError(res.error);
      } catch {
        setQuoteError('Could not reach the server. Check your connection and try again.');
      }
    }
  }
  // A saved quote or deal joins (or leaves) an account at once; a new deal
  // takes it with it when it's saved.
  const [acctBusy, setAcctBusy] = useState(false);
  async function assign(draft: AccountDraft | null) {
    setAcctDraft(draft);
    if (!cardSource || !onAssignAccount) {
      setDirty(true);
      return;
    }
    setAcctBusy(true);
    let res: { error?: string; accountId?: string | null };
    try {
      res = await onAssignAccount(cardSource, draft);
    } catch {
      res = { error: 'Could not reach the server. Check your connection and try again.' };
    }
    setAcctBusy(false);
    if (res.error) {
      setAcctDraft(undefined);
      return setQuoteError(res.error);
    }
    if (draft && res.accountId) setAcctDraft({ ...draft, id: res.accountId, from: null });
  }
  function pickAccount(c: AccountChoice) {
    void assign('account' in c ? { id: c.account.id, name: c.account.name, oneDecision: c.account.oneDecision } : { id: null, name: c.name, oneDecision: true });
  }
  function removeFromAccount() {
    void assign(null);
  }
  const openCount = quotes.reduce<Record<string, number>>((m, q) => {
    if (q.accountId) m[q.accountId] = (m[q.accountId] ?? 0) + 1;
    return m;
  }, {});
  function newFromHead() {
    newDeal();
    requestAnimationFrame(startEntering);
  }
  const rail = quotesOn ? (
    <QuotesRail
      plan={plan}
      ptd={ptdIn}
      qtd={qtdIn ?? null}
      quotes={quotes}
      activeId={active?.id ?? null}
      onOpen={openFromRail}
      onNew={newDeal}
      compact={app}
      accounts={accounts}
    />
  ) : null;

  const introBlock = intro ?? <div className="ds-title">{rail}</div>;
  const afterNode = typeof after === 'function' ? after({ editDeal, addDealToAccount: addFromRow, unbookDeal, editingId: editing?.id ?? null }) : after;
  // Nothing in the pipeline yet: the workspace drops its empty first column.
  const noRail = app && quotes.length === 0;

  // Under the deal name: the account it's part of, or a way to start one.
  const accountLine = acct ? (
    <div className="acct-line">
      <div className="acct-line-top">
        <label className="acct-line-k" htmlFor="acctName">
          Account
        </label>
        <input
          id="acctName"
          className="acct-line-name"
          maxLength={80}
          placeholder="Name the account"
          value={acct.name}
          disabled={acctBusy}
          onChange={(e) => setAcctDraft({ ...acct, name: e.target.value })}
          onBlur={(e) => void changeAccount({ name: e.target.value }, true)}
        />
        <span className="seg acct-line-mode" role="group" aria-label="How this account decides">
          <button type="button" aria-pressed={acct.oneDecision} onClick={() => void changeAccount({ oneDecision: true }, true)}>
            One decision
          </button>
          <button type="button" aria-pressed={!acct.oneDecision} onClick={() => void changeAccount({ oneDecision: false }, true)}>
            Separate decisions
          </button>
        </span>
      </div>
      <p className="acct-line-foot">
        {acct.oneDecision ? 'Its deals close together or not at all.' : 'Each of its deals is decided on its own.'}
        {cardSource && (
          <button type="button" className="btn-text" onClick={addFromCard}>
            New deal for this account
          </button>
        )}
        <button type="button" className="btn-text" disabled={acctBusy} onClick={removeFromAccount}>
          Remove from account
        </button>
      </p>
    </div>
  ) : (
    <div className="acct-line">
      <div className="acct-line-top">
        <label className="acct-line-k" htmlFor="acctName">
          Account
        </label>
        <AccountPicker accounts={accounts} openCount={openCount} onPick={pickAccount} busy={acctBusy} />
      </div>
      <p className="acct-line-foot">Optional. Deals for the same buyer go in one account.</p>
    </div>
  );

  // What the card counts, said on the card, every deal.
  const listOf = (xs: string[]) => (xs.length <= 2 ? xs.join(' and ') : `${xs.slice(0, -1).join(', ')} and ${xs[xs.length - 1]}`);
  const named = (qs: Quote[]) => listOf(qs.map((q) => q.name.trim() || 'an unnamed quote'));
  const basisLine = basis ? (
    <p className="dc-basis">
      {late && calendar ? (
        <>
          Priced as {periodName(plan.period, calendar.lastStart)}, the {noun} it closed in: what you&rsquo;d booked by then, at the rate it paid.
        </>
      ) : basis.kind === 'next' ? (
        <>
          Called for next {noun}, so priced from zero
          {basis.siblings.length > 0 && basis.account ? <>, with the rest of {basis.account.name}</> : null}.
        </>
      ) : basis.kind === 'expected' ? (
        <>
          Counting{' '}
          {listOf([
            'what you’ve booked',
            ...(basis.commits.length ? [`your ${basis.commits.length === 1 ? 'commit' : 'commits'}, ${named(basis.commits)}`] : []),
            ...(basis.siblings.length && basis.account ? [`the rest of ${basis.account.name}, which closes with it`] : []),
          ])}
          .{' '}
          <button type="button" className="btn-text" onClick={() => setBasisMode('booked')}>
            Booked only
          </button>
        </>
      ) : basis.commits.length || basis.siblings.length ? (
        <>
          Counting only what you&rsquo;ve booked.{' '}
          <button type="button" className="btn-text" onClick={() => setBasisMode('expected')}>
            {basis.commits.length ? `Add ${basis.commits.length === 1 ? 'your commit' : 'your commits'}` : `Add the rest of ${basis.account?.name ?? 'the account'}`}
          </button>
        </>
      ) : (
        <>Counting what you&rsquo;ve booked.</>
      )}
    </p>
  ) : null;

  // The discount to hold to on the subscription: the company's limit or the
  // rep's target, whichever binds, else what they usually give.
  const limit = plan.limits?.software;
  const target = targets?.software;
  const habit = isReflex(stats?.software) ? undefined : usual?.software;
  const anchor: { pct: number; words: string } | null =
    limit !== undefined && (target === undefined || limit <= target)
      ? { pct: limit, words: `your company’s ${fmtRatePct(limit)} limit` }
      : target !== undefined
        ? { pct: target, words: `your ${fmtRatePct(target)} target` }
        : habit !== undefined
          ? { pct: Math.round(habit), words: `your usual ${fmtRatePct(Math.round(habit))}` }
          : null;

  const slider = (
    <DiscountSlider
      size="lg"
      inline={app}
      resetKey={activeQuote ?? editing?.id ?? 'new'}
      id="subD"
      label={app ? 'Subscription discount' : 'Discount on the subscription'}
      value={deal.subscriptionDiscountPct}
      onChange={(v) => {
        if (showcase) show.takeOver();
        set('subscriptionDiscountPct', v);
        trackOnce('slider_drag', ctx);
      }}
      costsYou={subCost}
      valueText={`${fmtRatePct(deal.subscriptionDiscountPct)} off${subCost > 0 ? `, costs you ${fmtMoney(subCost)}` : ''}${xCopy?.tone === 'red' ? `. ${xCopy.label}` : ''}`}
      caption={
        !showcase || show.beat === 'free'
          ? app
            ? appSliderCaption(deal, r)
            : sliderCaption(deal, r)
          : show.beat === 'done' && script
            ? customerSide(script)
            : undefined
      }
      aside={
        // On the landing card the line is always there, just invisible at
        // $0, so the slider never jumps down when the first cost appears.
        // In the workspace, a loss already leads the card as "Commission left
        // on the table": the same figure here would only repeat it.
        // In the workspace, the card leads with what the discounts left on
        // the table: the slider doesn't repeat it.
        (o.atStake > 0 || showcase) && !empty && !app ? (
          <p className={`slider-cost${o.atStake > 0 ? '' : ' is-zero'}`} aria-hidden={o.atStake > 0 ? undefined : true}>
            {showcase ? 'Costs you' : 'This deal’s discounts cost you'}{' '}
            <b>
              <TweenedMoney value={o.atStake} />
            </b>
          </p>
        ) : null
      }
      disabled={empty || r.subMrrList <= 0}
      kickerBreakpointPct={kickerCrossPct ?? accelLinePct}
      costsATier={Boolean(xEffect?.costsATier) || (lineKind === 'accelerator' && o.state === 'blocked')}
      lineKind={lineKind}
      holdAt={holdAt}
      hint={showcase ? show.hint : ''}
      // On a deal that crosses either way, "Try 0%" argues with the line.
      zeroPrompt={!showcase && lineKind !== 'accelerator'}
      anchor={anchor}
    />
  );

  return (
    <>
      {top?.({ onNew: newFromHead })}
      <section className={`ds${demo ? ' is-demo' : ''}${showcase ? ' is-showcase' : ''}${app ? ' is-app' : ''}${noRail ? ' no-rail' : ''}${app && empty && !(msg.booked || msg.updated || msg.quoted || msg.error) ? ' is-empty' : ''}`} aria-label="Deal">
        <div className="ds-grid">
          {app ? (
            !noRail && <div className="ds-rail">{rail}</div>
          ) : (
            <>
              <div className="ds-intro">{introBlock}</div>
              <div className="ds-block" aria-hidden="true">
                <span className="ds-block-ring" />
                <span className="ds-block-ring is-two" />
              </div>
              {!showcase && <div className="ds-panel" aria-hidden="true" />}
            </>
          )}

          <div className="ds-aside">
            <div className="ds-aside-inner">
            <article className="deal-card" id="deal-card" aria-labelledby="outcome-h" aria-busy={show.playing || undefined}>
              {/* In the workspace the page head already says the period: the card
                  only names what's on it, an open quote or a booked deal. */}
              {(!app || active || editing || lostQuote) && (
              <header className="dc-head">
                {showcase && (
                  <p className="dc-note">
                    <b>Sample deal.</b> Real math on made-up numbers.
                  </p>
                )}
                {editing ? (
                  <p className="dc-note">
                    Changing <b>{bookName.trim() || 'a booked deal'}</b> ·{' '}
                    <button type="button" className="btn-text" onClick={newDeal}>
                      Cancel
                    </button>
                  </p>
                ) : lostQuote && !active ? (
                  <p className="dc-note">
                    <b>{lostQuote.name.trim() || 'Unnamed quote'}</b> · closed lost
                    {lostQuote.reason ? ` · ${LOST_REASONS.find((r) => r.key === lostQuote.reason)?.label ?? lostQuote.reason}` : ''}
                    {lostQuote.note ? ` · ${lostQuote.note}` : ''}
                    {onReopenQuotes && (
                      <>
                        {' '}·{' '}
                        <button type="button" className="btn-text" disabled={quoteBusy} onClick={() => void reopen(lostQuote.id)}>
                          Reopen
                        </button>
                      </>
                    )}
                  </p>
                ) : active ? (
                  <p className="dc-note">
                    <b>{quoteLabel(active)}</b> · open quote ·{' '}
                    {removing ? (
                      <>
                        Remove it?{' '}
                        <button type="button" className="btn-text" disabled={quoteBusy} onClick={removeQuote}>
                          Remove
                        </button>{' '}
                        <button type="button" className="btn-text" onClick={() => setRemoving(false)}>
                          Keep
                        </button>
                      </>
                    ) : (
                      <button type="button" className="btn-text" onClick={() => setRemoving(true)}>
                        Remove
                      </button>
                    )}
                  </p>
                ) : (
                  <>
                    {!demo && (
                      <p className="dc-note">
                        <b>{plan.role_name}</b> · {label}
                      </p>
                    )}
                  </>
                )}
                {showcase && (show.beat === 'done' || show.beat === 'free') ? (
                  <button type="button" className="dc-replay" onClick={() => void show.play()}>
                    <svg viewBox="0 0 20 20" fill="none" aria-hidden="true">
                      <path d="M4 10a6 6 0 1 0 1.8-4.3M4 4v3.5h3.5" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
                    </svg>
                    Replay
                  </button>
                ) : (
                  !app && (
                    <span className="live-pill">
                      <i aria-hidden="true" />
                      Live
                    </span>
                  )
                )}
              </header>
              )}

              <div className="dc-body">
                {showcase && script && (
                  <div className="dc-sec">
                    <Narration beat={show.beat} crossed={crossed} s={script} />
                  </div>
                )}

                {empty && !showcase && !app ? (
                  <div className="dc-sec dc-start">
                    <p className="dc-start-label">
                      <span className="sq sq-pays" aria-hidden="true" />
                      New deal
                    </p>
                    <h2 id="outcome-h" className="dc-start-h">
                      What are you about to quote?
                    </h2>
                    <p className="dc-start-p">
                      {app
                        ? 'Enter the subscription and any one-time services or equipment. This shows what the deal pays you and what each point of discount costs.'
                        : 'Put in the subscription and any one-time services or equipment. This card shows what the deal pays you, what each point of discount costs, and where your accelerator and bonus lines are.'}
                    </p>
                    <button type="button" className={`btn ${app ? 'btn-secondary' : 'btn-primary'}`} onClick={startEntering}>
                      {app ? 'Enter the subscription' : 'Start with the subscription'} <span aria-hidden="true">&darr;</span>
                    </button>
                  </div>
                ) : app ? (
                  <div className="dc-sec">
                    {basisLine}
                    <DealResult plan={plan} deal={deal} ptd={ptd} qtd={qtd} o={o} copy={copy} kicker={xCopy} lastPeriod={late} change={heldChange} />
                  </div>
                ) : (
                  <>
                    <div className="dc-sec">
                      {/* The landing card's story is the bonus line; the commission's
                          own arithmetic would only push the bonus below the fold. */}
                      <Outcome copy={showcase ? { ...copy, caption: null } : copy} state={o.state} />
                    </div>

                    <div className="dc-sec">
                      {slider}
                      {showcase && <KickerOutcome copy={xCopy} compact />}
                    </div>
                  </>
                )}

                {!showcase && !empty && !app && (
                  <div className="dc-sec">
                    <div className={`dc-sentence${accelMoment ? ' has-icon' : ''}`}>
                      {accelMoment && (
                        <span className="dc-icon" aria-hidden="true">
                          <svg viewBox="0 0 20 20" fill="none">
                            <path
                              d="M3 15.5h3.2v-4H9.4v-3.5h3.2V4.5H17"
                              stroke="currentColor"
                              strokeWidth="2.1"
                              strokeLinecap="round"
                              strokeLinejoin="round"
                            />
                          </svg>
                        </span>
                      )}
                      <p>
                        <b>{lead}</b>
                        {rest && ` ${rest}`}
                      </p>
                    </div>
                    <KickerOutcome copy={xCopy} />
                    {/* The workspace's numbers strip already says where the quarter stands. */}
                    {groundingDetail && !app && <p className="dc-quarter">{groundingDetail}</p>}
                  </div>
                )}

                {!showcase && (!empty || naming || Boolean(msg.booked || msg.updated || msg.quoted || msg.error || quoteError)) && (
                <div className="dc-sec">
                  {copy.detail && !app && <p className="dc-detail">{copy.detail}</p>}
                  {!empty && !app && <Ledger className="dc-ledger" rows={rows} />}
                  {naming ? (
                    <div className="quote-naming">
                      <label className="field-label" htmlFor="quote-name">
                        Name this quote
                      </label>
                      <div className="quote-naming-row">
                        <div className="field-box">
                          <input
                            id="quote-name"
                            className="field-input"
                            maxLength={80}
                            placeholder="Optional, like Q4 expansion"
                            value={quoteName}
                            autoFocus
                            onChange={(e) => setQuoteName(e.target.value)}
                            onKeyDown={(e) => {
                              if (e.key === 'Enter') void saveQuote(true);
                              if (e.key === 'Escape') setNaming(false);
                            }}
                          />
                        </div>
                        <button type="button" className="btn btn-primary" disabled={quoteBusy} onClick={() => void saveQuote(true)}>
                          {quoteBusy ? 'Saving…' : 'Save'}
                        </button>
                      </div>
                      <button type="button" className="btn-text quote-naming-cancel" onClick={() => setNaming(false)}>
                        Cancel
                      </button>
                    </div>
                  ) : (
                    !empty && (
                    <>
                    {app && (
                      <div className="book-meta">
                        <label className="field">
                          <span className="field-label">Date Closed Won</span>
                          <input
                            className="field-input"
                            type="date"
                            min={calendar?.lastStart}
                            max={calendar?.today}
                            value={bookedOn}
                            onChange={(e) => setBookedOn(e.target.value)}
                          />
                          {late && calendar && (
                            <span className="field-note book-late">Counts in {periodName(plan.period, calendar.lastStart)}, not this {noun}.</span>
                          )}
                        </label>
                      </div>
                    )}
                    {app && active && !dirty && siblingsOf.length > 1 && (
                      <button type="button" className="btn btn-secondary book-all" disabled={quoteBusy} onClick={() => void accountWon(siblingsOf)}>
                        {quoteBusy ? 'Booking…' : `Book all ${siblingsOf.length} ${savedAccount?.name ?? 'account'} deals`}
                      </button>
                    )}
                    <div className={`book-row${quotesOn && !editing ? ' has-quote' : ''}`}>
                      {/* Encouragement only when there's nothing to warn about. */}
                      {dirty && !pending && !msg.booked && !msg.error && !isCostly && (
                        <span className="nudge-ring book-nudge-ring" aria-hidden="true" />
                      )}
                      {app && quotesOn && !editing ? (
                        // The habit: price it, save the quote you send, book it
                        // when it closes. A new deal's main step is the quote; an
                        // open quote's is closing it.
                        active ? (
                          <>
                            <button
                              type="button"
                              className="btn btn-secondary"
                              disabled={quoteBusy || !dirty}
                              onClick={() => void saveQuote(false)}
                            >
                              {quoteBusy ? 'Saving…' : dirty ? 'Save changes' : 'Saved'}
                            </button>
                            <button type="button" className="btn btn-block btn-primary" disabled={pending || empty} onClick={book}>
                              {pending ? 'Booking…' : 'Closed won: book it'}
                            </button>
                          </>
                        ) : (
                          <>
                            <button type="button" className="btn btn-secondary" disabled={pending || empty} onClick={book}>
                              {pending ? 'Booking…' : 'Book as closed won'}
                            </button>
                            <button
                              type="button"
                              className="btn btn-block btn-primary"
                              disabled={quoteBusy || empty}
                              onClick={() => void saveQuote(true)}
                            >
                              {quoteBusy ? 'Saving…' : 'Save quote'}
                            </button>
                          </>
                        )
                      ) : (
                        <>
                          {quotesOn && !editing && (
                            <button
                              type="button"
                              className="btn btn-secondary"
                              disabled={quoteBusy || empty || (active !== null && !dirty)}
                              onClick={() => (active ? void saveQuote(false) : setNaming(true))}
                            >
                              {active ? (quoteBusy ? 'Saving…' : dirty ? 'Save changes' : 'Saved') : 'Save as a quote'}
                            </button>
                          )}
                          <button
                            type="button"
                            className={`btn btn-block ${showcase ? 'btn-secondary' : 'btn-primary'}`}
                            disabled={pending || empty}
                            onClick={book}
                          >
                            {editing ? (pending ? 'Saving…' : 'Save changes') : pending ? 'Booking…' : 'Book this deal'}
                          </button>
                        </>
                      )}
                    </div>
                    {app && active && !editing && onLoseQuotes && (
                      <div className="lose-row">
                        {losing ? (
                          <>
                            <LostReasons busy={quoteBusy} onCancel={() => setLosing(false)} onPick={(reason, note, back) => void loseQuote(reason, note, back)} />
                          </>
                        ) : (
                          <button type="button" className="btn btn-secondary lose-btn" disabled={quoteBusy} onClick={() => setLosing(true)}>
                            Closed lost
                          </button>
                        )}
                      </div>
                    )}
                    </>
                    )
                  )}

                  {quoteError && <p className="after is-error">{quoteError}</p>}
                  {msg.error && <p className="after is-error">{msg.error}</p>}
                  {msg.updated && <p className="after">Changes saved. Your numbers and booked deals include them.</p>}
                  {lostName && (
                    <p className="after">
                      {lostName.name} is marked lost and counts toward your win rate.{' '}
                      {onReopenQuotes && (
                        <button type="button" className="btn-text" disabled={quoteBusy} onClick={() => void reopen(lostName.id)}>
                          Undo
                        </button>
                      )}
                    </p>
                  )}
                  {msg.quoted && <p className="after">Saved to your open quotes. When it closes, book it from there in one tap.</p>}
                  {msg.booked && (
                    <>
                      <p className="after">
                        {bookedHref ? (
                          <>
                            Booked to {label}. It&rsquo;s in <Link href={bookedHref}>Closed Won</Link>, and your numbers include it.
                          </>
                        ) : (
                          <>Booked to {label}. Your numbers above and your booked deals below include it.</>
                        )}
                      </p>
                    </>
                  )}
                </div>
                )}
              </div>

              {/* After the story, never between a verdict and the control that acts on it. */}
              {showcase && (
                <footer className="dc-promo">
                  <p>Where’s your line? Tell IOI how you’re paid and see.</p>
                  <Link className="btn btn-sun" href="/signup">
                    See your own numbers
                  </Link>
                </footer>
              )}
            </article>

            {app && !editing && addBookedHref && (
              <p className="ab-line">
                <Link className="btn-text" href={addBookedHref}>
                  Add booked {revWord(plan)}
                </Link>
                <span>An upsell or anything already booked, without a quote.</span>
              </p>
            )}

            {/* Empty, it would only repeat the standing above it; in the
                workspace, "Lands the quarter at" and the strip cover it. */}
            {!showcase && !empty && !app && (
              <div className="period-card">
                <p className="period-card-h">{noun === 'quarter' ? 'Quarter' : 'Month'} to date</p>
                <QuotaLine mode="deal" plan={plan} ptd={ptd} r={r} empty={empty} />
              </div>
            )}
            </div>
          </div>

          {!showcase && (
            <div className="ds-main">
              <DealForm
                plan={plan}
                ptd={ptd}
                deal={deal}
                set={set}
                compact={app}
                targets={targets}
                usual={usual}
                subSlider={app ? slider : undefined}
                stats={stats}
                name={app ? bookName : undefined}
                nameFoot={app ? accountLine : undefined}
                onName={
                  app
                    ? (v) => {
                        setBookName(v);
                        setDirty(true);
                      }
                    : undefined
                }
                footer={
                  dirty || Boolean(msg.booked) ? (
                    <p className="deal-start-over">
                      <button type="button" className="btn btn-secondary deal-reset" onClick={startOver}>
                        <svg viewBox="0 0 20 20" fill="none" aria-hidden="true">
                          <path d="M4 10a6 6 0 1 0 1.8-4.3M4 4v3.5h3.5" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
                        </svg>
                        {active && dirty ? 'Undo changes' : 'Clear this deal'}
                      </button>
                    </p>
                  ) : null
                }
              />
              {!app && afterNode}
            </div>
          )}

          {!showcase && (
            <PinnedOutcome
              targetId="outcome-figure"
              name={copy.name}
              figureText={copy.figureText}
              tone={copy.figureTone}
              hidden={copy.figure === null}
              cost={app && o.atStake >= 0.005 ? fmtMoney(o.atStake) : null}
            />
          )}
          {app && afterNode && <div className="ds-after">{afterNode}</div>}
        </div>
      </section>
    </>
  );
}
