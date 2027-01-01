import type { ReactNode } from 'react';
import type { CompPlan, PeriodToDate } from '@/lib/calc';
import { fmtCredit } from '@/lib/format';
import { barDomain, pctText, standing, stepMarks } from '@/lib/quota';
import QuotaBar from '@/components/QuotaBar';

/**
 * The deal against quota, in one block on the card: what it adds (after the
 * discount, with list beside it when they differ), where that takes the
 * month's attainment, and what's still to go. Attainment is what the
 * commission rides on, so it sits beside what the deal pays, and a discount
 * that shrinks the deal moves both.
 */
export default function QuotaStanding({
  plan,
  ptd,
  credit,
  atList,
  lastPeriod = false,
  toGoSaid = false,
  extra,
}: {
  plan: CompPlan;
  ptd: PeriodToDate;
  credit: number;
  /** The same credit at full price, shown beside it when a discount moves it. */
  atList?: number;
  lastPeriod?: boolean;
  /** What's still to go is already said beside this block. */
  toGoSaid?: boolean;
  /** One more muted line (new ARR, on a plan whose quota isn't in revenue). */
  extra?: ReactNode;
}) {
  if (!(plan.quota > 0)) return null;
  const s = standing(plan, ptd.creditBooked, credit);
  const marks = stepMarks(plan);
  const domain = barDomain(s.after, marks);
  const noun = plan.period === 'quarter' ? 'quarter' : 'month';

  const adds = fmtCredit(plan, credit);
  const list = atList !== undefined && atList - credit >= 0.5 ? fmtCredit(plan, atList) : null;
  const rest = s.crossesQuota
    ? `Takes you past quota${s.over > 0 ? `, ${fmtCredit(plan, s.over)} over it` : ''}.`
    : s.wasPast
      ? `Already past quota${lastPeriod ? ` that ${noun}` : ''}.`
      : toGoSaid
        ? ''
        : `${fmtCredit(plan, s.toGo)} to go after it.`;
  const note = (
    <>
      <b>Adds {adds}</b>
      {list && <span className="qa-list"> · {list} at list</span>}. {rest}
    </>
  );

  return (
    <div className="qa">
      <div className="qa-head">
        <h3 className="qa-k">Toward quota</h3>
        <span className="qa-v" aria-label={`${pctText(s.before)} before this deal, ${pctText(s.after)} after`}>
          <span className="qa-from">{pctText(s.before)}</span>
          <span className="qa-arrow" aria-hidden="true">
            →
          </span>
          <span className={`qa-to${s.after >= 1 ? ' is-past' : ''}`}>{pctText(s.after)}</span>
        </span>
      </div>
      <QuotaBar
        domain={domain}
        marks={marks}
        segs={[
          { from: 0, to: s.before, tone: 'booked' },
          { from: s.before, to: s.after, tone: 'deal' },
        ]}
        label={`${pctText(s.before)} of quota before this deal, ${pctText(s.after)} after`}
      />
      <p className="qa-note">{note}</p>
      {extra && <p className="qa-extra">{extra}</p>}
    </div>
  );
}
