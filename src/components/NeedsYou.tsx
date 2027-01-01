import Link from 'next/link';
import type { CompPlan, DealAccount, PeriodToDate, QuarterToDate, Quote } from '@/lib/calc';
import { needsYou, NEED_WORDS } from '@/lib/needs';
import { fmtMoney } from '@/lib/format';
import type { LostDeal } from '@/lib/queries';
import CheckBacks from '@/components/CheckBacks';

/** How many moves Home shows; the rest are one click away on Pipeline. */
const SHOWN = 3;

/**
 * Home's list of what to do first: the top few decisions that need the rep,
 * why, and what's on them, each linking to where they act. Not a report:
 * every line is a move.
 */
export default function NeedsYou({
  plan,
  ptd,
  qtd,
  quotes,
  accounts,
  today,
  left,
  openHref,
  pipelineHref,
  checkBacks = [],
  onReopen,
  onDismiss,
}: {
  plan: CompPlan;
  ptd: PeriodToDate;
  qtd: QuarterToDate | null;
  quotes: Quote[];
  accounts: DealAccount[];
  today: string;
  left: number;
  /** A quote on the deal desk. */
  openHref: (quoteId: string) => string;
  pipelineHref: string;
  /** Lost deals whose check-back day has come. */
  checkBacks?: LostDeal[];
  onReopen?: (ids: string[]) => Promise<{ error?: string }>;
  onDismiss?: (id: string) => Promise<{ error?: string }>;
}) {
  const needs = needsYou(plan, ptd, qtd, quotes, accounts, today, left);
  const top = needs.slice(0, SHOWN);
  // Nothing to act on: no box at all.
  if (!top.length && !checkBacks.length) return null;
  return (
    <section className="ny" aria-labelledby="ny-h">
      <header className="ny-head">
        <h2 id="ny-h" className="cd-h">
          Needs you
        </h2>
        {needs.length > SHOWN && (
          <Link href={pipelineHref} className="btn-text">
            {needs.length - SHOWN} more on Pipeline
          </Link>
        )}
      </header>
      <ul className="ny-list">
        <CheckBacks deals={checkBacks} onReopen={onReopen} onDismiss={onDismiss} />
        {top.map((n) => (
          <li key={n.key} className={`ny-row is-${n.kind}`}>
            <div className="ny-main">
              <p className="ny-name">
                <Link href={openHref(n.quoteId)} className="as-deal-link">
                  {n.label}
                </Link>
                <span className={`ph-flag is-${n.kind === 'must' ? 'must' : n.kind}`}>{NEED_WORDS[n.kind]}</span>
              </p>
              <p className="ny-why">{n.why}</p>
            </div>
            <p className="ny-pay">
              <b>{fmtMoney(n.pay)}</b>
              <span>in commission</span>
            </p>
          </li>
        ))}
      </ul>
    </section>
  );
}
