'use client';

import { useState } from 'react';
import { calc, LOST_REASONS, pipeline, type CompPlan, type DealAccount, type DealInput, type LostReason, type PeriodToDate, type QuarterToDate, type Quote } from '@/lib/calc';
import { fmt, fmtCredit, fmtMoney, fmtRev, periodNoun, revUnit, revWord } from '@/lib/format';
import { attainment, pctText } from '@/lib/quota';
import { tierName } from '@/components/opening';

/** A quote's own label, or what it is when it has none: "$2,084/mo · 2 units". */
export function quoteLabel(q: { name: string; deal: DealInput }): string {
  if (q.name.trim()) return q.name.trim();
  const mrr = q.deal.subMode === 'acv' ? q.deal.subscription / 12 : q.deal.subscription;
  return `${fmt(mrr)}/mo${q.deal.units > 1 ? ` · ${q.deal.units} units` : ''}`;
}

/** What the customer pays on a quote, after its discounts: "$7,590 a year ·
 *  $250 one-time · $0 equipment" (or "$632 a month" when the rep reads MRR).
 *  Never the list price, which beside a discount reads as the price. */
function sizeOf(d: DealInput, plan: CompPlan): string {
  const year = (d.subMode === 'acv' ? d.subscription : d.subscription * 12) * (1 - d.subscriptionDiscountPct / 100);
  const parts = [revUnit(plan) === 'mrr' ? `${fmt(year / 12)} a month` : `${fmt(year)} a year`];
  if (d.units > 1) parts.push(`${d.units} units`);
  if (d.oneTime > 0) parts.push(`${fmt(d.oneTime * (1 - d.oneTimeDiscountPct / 100))} one-time`);
  if ((d.hardware ?? 0) > 0) parts.push(`${fmt((d.hardware as number) * (1 - (d.hardwareDiscountPct ?? 0) / 100))} equipment`);
  return parts.join(' · ');
}

/**
 * Your pipeline, on the left of the home page: "New deal", then each open
 * quote with what it would pay if it closed today (the card's own headline
 * figure; anything it would unlock on deals already closed is in the total),
 * the one on the card marked, and what they all add up to if they close as
 * quoted (calc.ts pipeline, oldest first).
 */
export default function QuotesRail({
  plan,
  ptd,
  qtd,
  quotes,
  activeId,
  onOpen,
  onNew,
  compact = false,
  onWon,
  onLost,
  onRemove,
  accounts = [],
  onAccountWon,
  onAccountLost,
  onAccountRemove,
  busy = false,
}: {
  plan: CompPlan;
  ptd: PeriodToDate;
  qtd: QuarterToDate | null;
  quotes: Quote[];
  activeId: string | null;
  onOpen: (q: Quote) => void;
  onNew: () => void;
  /** In the product: a quiet list label, with "New deal" up in the page head. */
  compact?: boolean;
  /** Close a quote straight from the list: book it today, or mark it lost
   *  (kept, with a reason, for a win rate later). */
  onWon?: (q: Quote) => void;
  onLost?: (q: Quote, reason: LostReason | null) => void;
  /** Take out a quote that was never real (a duplicate, a mistake). Counts nowhere. */
  onRemove?: (q: Quote) => void;
  /** Accounts with more than one open quote show as one group. */
  accounts?: DealAccount[];
  /** An account that decides as one closes from its group: all won, or all lost. */
  onAccountWon?: (qs: Quote[]) => void;
  onAccountLost?: (qs: Quote[], reason: LostReason | null) => void;
  onAccountRemove?: (qs: Quote[]) => void;
  busy?: boolean;
}) {
  const noun = periodNoun(plan);
  // Where the list sits above the form (a narrow window, a phone) it folds
  // away behind its heading; beside the form it's always open (the fold button
  // only shows when it's stacked: see .pipe-fold).
  const [open, setOpen] = useState(false);
  const head = compact ? (
    <div className="pipe-head">
      <h2 id="pipe-h" className="app-label">
        Open quotes{quotes.length > 0 && <span className="app-count">{quotes.length}</span>}
      </h2>
      {quotes.length > 0 && (
        <button type="button" className="pipe-fold btn-text" aria-expanded={open} aria-controls="pipe-body" onClick={() => setOpen((v) => !v)}>
          {open ? 'Hide' : 'Show'}
        </button>
      )}
    </div>
  ) : (
    <div className="pipe-head">
      <h2 id="pipe-h" className="pipe-h">
        Your pipeline
      </h2>
      <button type="button" className="btn btn-primary pipe-new" onClick={onNew}>
        + New deal
      </button>
    </div>
  );
  if (!quotes.length) {
    return (
      <section className="pipe" aria-labelledby="pipe-h">
        {head}
        <p className="pipe-empty">
          {compact
            ? 'None yet. Price a deal and save it as a quote to keep it here until it closes.'
            : 'No open quotes yet. Price a deal, then save it as a quote to keep it here until it closes.'}
        </p>
      </section>
    );
  }
  const p = pipeline(
    plan,
    ptd,
    qtd,
    [...quotes].sort((a, b) => a.createdAt.localeCompare(b.createdAt)).map((q) => q.deal),
  );
  const hasAccel = plan.accelerator_style !== 'none';
  const kicker = plan.quarterly_kicker;
  const tierNum = (attainmentPct: number) =>
    kicker ? [...kicker.tiers].sort((a, b) => a.attainmentPct - b.attainmentPct).findIndex((t) => t.attainmentPct === attainmentPct) + 1 : 1;

  const lead = p.count === 1 ? 'If it closes' : p.count === 2 ? 'If both close' : `If all ${p.count} close`;
  let sum = `${lead} as quoted: ${fmtMoney(p.commission - p.unlocked)} in commission${
    p.unlocked > 0 ? `, plus ${fmtMoney(p.unlocked)} unlocked on deals you’ve already closed` : ''
  }. The ${noun} lands at ${fmtCredit(plan, p.creditAfter)}`;
  if (hasAccel) {
    // Past a step they weren't before, or short of the next one up.
    const which = p.accelerated ? 'next accelerator step' : 'accelerator';
    sum += p.crossesAccelerator
      ? ', past your accelerator'
      : p.next
        ? `, ${fmtCredit(plan, Math.max(0, p.next.threshold - p.creditAfter))} short of your ${which}`
        : '';
  }
  sum += '.';
  if (p.kicker) {
    if (p.kicker.tier) sum += ` ${tierName(tierNum(p.kicker.tier.attainmentPct))}: ${fmtMoney(p.kicker.bumpValue)}.`;
    else if (p.kicker.nextTier) sum += ` ${fmtRev(plan, p.kicker.toNextTierArr)} more new ${revWord(plan)} unlocks your Quarterly Bonus.`;
  }

  // Picking a quote closes the fold, so the form it opens is what you see.
  const pick = (q: Quote) => {
    setOpen(false);
    onOpen(q);
  };
  return (
    <section className={`pipe${open ? ' is-open' : ''}`} aria-labelledby="pipe-h">
      {head}
      <div id="pipe-body" className="pipe-body">
      <ul className="pipe-list">
        {groupByAccount(quotes, accounts).map((g) =>
          g.account ? (
            <AccountGroup
              key={g.account.id}
              account={g.account}
              quotes={g.quotes}
              plan={plan}
              ptd={ptd}
              activeId={activeId}
              onOpen={pick}
              onWon={onWon}
              onLost={onLost}
              onRemove={onRemove}
              onAccountWon={onAccountWon}
              onAccountLost={onAccountLost}
              onAccountRemove={onAccountRemove}
              busy={busy}
            />
          ) : (
            <QuoteRow
              key={g.quotes[0].id}
              q={g.quotes[0]}
              plan={plan}
              pay={calc(plan, g.quotes[0].deal, ptd)}
              active={g.quotes[0].id === activeId}
              onOpen={pick}
              onWon={onWon}
              onLost={onLost}
              onRemove={onRemove}
              busy={busy}
            />
          ),
        )}
      </ul>
      {!compact && <p className="pipe-sum">{sum}</p>}
      </div>
    </section>
  );
}

/** The list in its own order, with an account's open quotes (two or more)
 *  gathered where its first one falls. */
function groupByAccount(quotes: Quote[], accounts: DealAccount[]): { account: DealAccount | null; quotes: Quote[] }[] {
  const byId = new Map(accounts.map((a) => [a.id, a]));
  const counts = new Map<string, number>();
  for (const q of quotes) if (q.accountId) counts.set(q.accountId, (counts.get(q.accountId) ?? 0) + 1);
  const out: { account: DealAccount | null; quotes: Quote[] }[] = [];
  const seen = new Map<string, { account: DealAccount | null; quotes: Quote[] }>();
  for (const q of quotes) {
    const a = q.accountId && (counts.get(q.accountId) ?? 0) > 1 ? byId.get(q.accountId) : undefined;
    if (!a) {
      out.push({ account: null, quotes: [q] });
      continue;
    }
    const g = seen.get(a.id);
    if (g) g.quotes.push(q);
    else {
      const ng = { account: a, quotes: [q] };
      seen.set(a.id, ng);
      out.push(ng);
    }
  }
  return out;
}

/** An account's open quotes. Deciding as one, it closes from here, all at
 *  once; deciding separately, each quote keeps its own Won and Lost. */
function AccountGroup({
  account,
  quotes,
  plan,
  ptd,
  activeId,
  onOpen,
  onWon,
  onLost,
  onRemove,
  onAccountWon,
  onAccountLost,
  onAccountRemove,
  busy,
}: {
  account: DealAccount;
  quotes: Quote[];
  plan: CompPlan;
  ptd: PeriodToDate;
  activeId: string | null;
  onOpen: (q: Quote) => void;
  onWon?: (q: Quote) => void;
  onLost?: (q: Quote, reason: LostReason | null) => void;
  onRemove?: (q: Quote) => void;
  onAccountWon?: (qs: Quote[]) => void;
  onAccountLost?: (qs: Quote[], reason: LostReason | null) => void;
  onAccountRemove?: (qs: Quote[]) => void;
  busy: boolean;
}) {
  const one = account.oneDecision;
  const total = quotes.reduce((n, q) => n + calc(plan, q.deal, ptd).commissionEffective, 0);
  return (
    <li className={`pipe-group${one ? ' is-one' : ''}`}>
      <div className="pipe-group-head">
        <span className="pipe-row-main">
          <span className="pipe-row-name">{account.name || 'Unnamed account'}</span>
          <span className="pipe-row-size">
            {quotes.length} deals · {one ? 'one decision' : 'separate decisions'}
          </span>
        </span>
        <span className="pipe-row-pay">{fmtMoney(total)}</span>
      </div>
      <ul className="pipe-group-list">
        {quotes.map((q) => (
          <QuoteRow
            key={q.id}
            q={q}
            plan={plan}
            pay={calc(plan, q.deal, ptd)}
            active={q.id === activeId}
            onOpen={onOpen}
            onWon={one ? undefined : onWon}
            onLost={one ? undefined : onLost}
            onRemove={one ? undefined : onRemove}
            busy={busy}
          />
        ))}
      </ul>
      {one && (onAccountWon || onAccountLost) && (
        <CloseActs
          note="Closes together"
          count={quotes.length}
          wonLabel="Won all"
          onWon={onAccountWon ? () => onAccountWon(quotes) : undefined}
          onLost={onAccountLost ? (r) => onAccountLost(quotes, r) : undefined}
          onRemove={onAccountRemove ? () => onAccountRemove(quotes) : undefined}
          busy={busy}
        />
      )}
    </li>
  );
}

/** "today", "1 day", "15 days": how long a quote has been open. */
function openFor(iso: string): string {
  const days = Math.max(0, Math.floor((Date.now() - new Date(iso).getTime()) / 86400000));
  return days === 0 ? 'Saved today' : `Open ${days} ${days === 1 ? 'day' : 'days'}`;
}

/** One open quote: open it in the card, or close it right here. */
function QuoteRow({
  q,
  plan,
  pay,
  active,
  onOpen,
  onWon,
  onLost,
  onRemove,
  busy,
}: {
  q: Quote;
  plan: CompPlan;
  pay: ReturnType<typeof calc>;
  active: boolean;
  onOpen: (q: Quote) => void;
  onWon?: (q: Quote) => void;
  onLost?: (q: Quote, reason: LostReason | null) => void;
  onRemove?: (q: Quote) => void;
  busy: boolean;
}) {
  return (
    <li className={`pipe-item${active ? ' is-active' : ''}`}>
      <button type="button" className="pipe-row" aria-pressed={active} onClick={() => onOpen(q)}>
        <span className="pipe-row-main">
          <span className="pipe-row-name">{quoteLabel(q)}</span>
          <span className="pipe-row-size">
            {sizeOf(q.deal, plan)}
            {plan.quota > 0 ? ` · ${pctText(attainment(plan, pay.credit))} of quota` : ''}
            {pay.crossesAccelerator ? ' · crosses your accelerator' : ''}
          </span>
        </span>
        {/* The same figure the card leads with: what this deal earns. */}
        <span className="pipe-row-pay">{fmtMoney(pay.commissionEffective)}</span>
      </button>
      {(onWon || onLost) && (
        <CloseActs
          note={openFor(q.createdAt)}
          count={1}
          wonLabel="Won"
          onWon={onWon ? () => onWon(q) : undefined}
          onLost={onLost ? (r) => onLost(q, r) : undefined}
          onRemove={onRemove ? () => onRemove(q) : undefined}
          busy={busy}
        />
      )}
    </li>
  );
}

/**
 * Closing a quote (or an account's quotes) from the list. Won books it.
 * Lost keeps it, off the open list, and asks why in one tap (or not).
 * Remove, behind "More", is for ones that were never real, and counts
 * nowhere, so a win rate is never skewed by cleanup.
 */
function CloseActs({
  note,
  count,
  wonLabel,
  onWon,
  onLost,
  onRemove,
  busy,
}: {
  note: string;
  count: number;
  wonLabel: string;
  onWon?: () => void;
  onLost?: (reason: LostReason | null) => void;
  onRemove?: () => void;
  busy: boolean;
}) {
  const [mode, setMode] = useState<'idle' | 'lost' | 'remove'>('idle');
  const it = count === 1 ? 'it' : `all ${count}`;
  if (mode === 'lost' && onLost) {
    return (
      <div className="pipe-close">
        <p className="pipe-close-q">Lost. Why?</p>
        <div className="pipe-close-acts">
          {LOST_REASONS.map((r) => (
            <button key={r.key} type="button" className="pipe-act" disabled={busy} onClick={() => onLost(r.key)}>
              {r.label}
            </button>
          ))}
          <button type="button" className="pipe-act is-quiet" disabled={busy} onClick={() => onLost(null)}>
            Skip
          </button>
          <button type="button" className="btn-text pipe-close-cancel" onClick={() => setMode('idle')}>
            Cancel
          </button>
        </div>
      </div>
    );
  }
  if (mode === 'remove' && onRemove) {
    return (
      <div className="pipe-close">
        <p className="pipe-close-q">
          Remove {it}? Only for a duplicate or a deal that was never real. A deal that didn&rsquo;t close is Lost.
        </p>
        <div className="pipe-close-acts">
          <button type="button" className="pipe-act" disabled={busy} onClick={onRemove}>
            Remove {it}
          </button>
          <button type="button" className="btn-text pipe-close-cancel" onClick={() => setMode('idle')}>
            Keep
          </button>
        </div>
      </div>
    );
  }
  return (
    <div className="pipe-row-foot">
      <span className="pipe-age">{note}</span>
      <span className="pipe-acts">
        {onWon && (
          <button type="button" className="pipe-act is-won" disabled={busy} onClick={onWon}>
            {wonLabel}
          </button>
        )}
        {onLost && (
          <button type="button" className="pipe-act" disabled={busy} onClick={() => setMode('lost')}>
            Lost
          </button>
        )}
        {onRemove && (
          <button type="button" className="pipe-more" aria-label={count === 1 ? 'More: remove this quote' : 'More: remove these quotes'} onClick={() => setMode('remove')}>
            &hellip;
          </button>
        )}
      </span>
    </div>
  );
}
