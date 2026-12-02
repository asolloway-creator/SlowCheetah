import type { CompPlan, PeriodToDate } from '@/lib/calc';
import { fmtCredit } from '@/lib/format';
import { barDomain, pctText, standing, stepMarks } from '@/lib/quota';
import QuotaBar from '@/components/QuotaBar';

/**
 * Where this deal sits against quota, on the card beside what it pays:
 * attainment before and after, the deal as its own stretch of the bar, and
 * what's still to go. Attainment is what the commission rides on, so the two
 * are read side by side, and a discount that shrinks the deal moves both.
 */
export default function QuotaStanding({ plan, ptd, credit, lastPeriod = false }: { plan: CompPlan; ptd: PeriodToDate; credit: number; lastPeriod?: boolean }) {
  if (!(plan.quota > 0)) return null;
  const s = standing(plan, ptd.creditBooked, credit);
  const marks = stepMarks(plan);
  const domain = barDomain(s.after, marks);
  const noun = plan.period === 'quarter' ? 'quarter' : 'month';

  const adds = fmtCredit(plan, credit);
  const note = s.crossesQuota ? (
    <>
      <b>Adds {adds} and takes you past quota.</b> {s.over > 0 ? `${fmtCredit(plan, s.over)} over it.` : 'Right on it.'}
    </>
  ) : s.wasPast ? (
    <>
      Already past quota. <b>Adds {adds}</b> on top.
    </>
  ) : (
    <>
      <b>
        Adds {adds}, {pctText(s.share)} of {lastPeriod ? `that ${noun}’s` : `your ${noun}’s`} quota.
      </b>{' '}
      {fmtCredit(plan, s.toGo)} to go after it.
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
    </div>
  );
}
