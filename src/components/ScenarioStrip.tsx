import type { ReactNode } from 'react';
import type { CompPlan } from '@/lib/calc';
import type { CloseLine } from '@/lib/closeout';
import { fmtCredit, fmtMoney } from '@/lib/format';
import { barDomain, pctText, stepMarks, type Ladder } from '@/lib/quota';
import QuotaBar from '@/components/QuotaBar';

export type Scenario = {
  key: 'booked' | 'commit' | 'stretch' | 'all';
  label: string;
  note: string;
  /** Attainment as a fraction of quota. */
  at: number;
  commission: number;
  credit: number;
};

/**
 * Where the period lands, as one card: quota as a bar (what's booked, then
 * Commit, then Stretch, then what has no call), and under it the four
 * stopping points side by side, each with attainment and what the period
 * pays there. Attainment is what gets the commission paid, so the two are
 * read together; the read-out sentence and discount cost sit under them.
 */
export default function ScenarioStrip({
  plan,
  ladder,
  scenarios,
  all,
  read,
}: {
  plan: CompPlan;
  ladder: Ladder;
  scenarios: [Scenario, Scenario, Scenario, Scenario];
  /** The Everything line, for the discount cost under the columns. */
  all: CloseLine;
  /** The sentence that reads the page: what the period can't do without, or what it falls short by. */
  read: ReactNode;
}) {
  const marks = stepMarks(plan);
  const domain = barDomain(ladder.withOpen, marks);
  const tone = ['booked', 'commit', 'stretch', 'open'] as const;
  return (
    <div className="sc">
      <QuotaBar
        domain={domain}
        marks={marks}
        segs={[
          { from: 0, to: ladder.booked, tone: 'booked' },
          { from: ladder.booked, to: ladder.withCommit, tone: 'commit' },
          { from: ladder.withCommit, to: ladder.withStretch, tone: 'stretch' },
          { from: ladder.withStretch, to: ladder.withOpen, tone: 'open' },
        ]}
        label={scenarios.map((s) => `${s.label} ${pctText(s.at)} of quota`).join(', ')}
      />
      <div className="sc-cols">
        {scenarios.map((s, i) => {
          const over = s.credit - plan.quota;
          return (
            <div key={s.key} className="sc-col">
              <p className="sc-k">
                <span className={`pl-dot is-${tone[i]}`} aria-hidden="true" />
                {s.label}
              </p>
              <p className={`sc-v${s.at >= 1 ? ' is-past' : ''}`}>{pctText(s.at)}</p>
              <p className="sc-pay">{fmtMoney(s.commission)}</p>
              <p className={`sc-q${over >= 0 ? ' is-green' : ''}`}>
                {over >= 0 ? `Quota reached, ${fmtCredit(plan, over)} over` : `${fmtCredit(plan, -over)} to go`}
              </p>
              <p className="sc-n">{s.note}</p>
            </div>
          );
        })}
      </div>
      <p className="sc-read" aria-live="polite">
        {read}
      </p>
      {all.lost >= 0.005 && (
        <p className="sc-cost">
          Discounts on what&rsquo;s open cost you <span className="is-red">{fmtMoney(all.lost)}</span>
          {all.givenAway >= 1 && <> if it all closes · prospects save {fmtMoney(all.givenAway)} the first year</>}.
        </p>
      )}
    </div>
  );
}
