import type { CompPlan } from '@/lib/calc';
import { LOST_REASONS } from '@/lib/calc';
import { fmtCredit } from '@/lib/format';
import { usd, type KickerLine, type Move, type Need } from '@/lib/forecast';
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

const TONES = ['booked', 'commit', 'stretch', 'open'] as const;

/** What each step adds over the one before it, or why it adds nothing. */
function stepLine(i: number, s: Scenario, prev: Scenario): string {
  if (i === 0) return 'Earned so far';
  const d = s.commission - prev.commission;
  if (d >= 0.5) return `+${usd(d)} ${i === 1 ? 'from Commit' : i === 2 ? 'from Stretch' : 'from the rest'}`;
  return i === 1 ? 'Nothing called Commit yet' : i === 2 ? 'Nothing called Stretch yet' : 'Nothing else open';
}

/** In commission: earned, what the calls pay, what everything pays. */
function Headline({ name, sc }: { name: string; sc: [Scenario, Scenario, Scenario, Scenario] }) {
  const [booked, commit, , all] = sc;
  const upside = all.commission - booked.commission >= 0.5;
  if (booked.at >= 1) {
    return (
      <>
        Quota reached. Earned <b>{usd(booked.commission)}</b> in {name}
        {upside ? <>, <b>{usd(all.commission)}</b> with what’s open</> : null}.
      </>
    );
  }
  const commitAdds = commit.commission - booked.commission >= 0.5;
  return (
    <>
      Earned <b>{usd(booked.commission)}</b>. {commitAdds ? <>Commit pays <b>{usd(commit.commission)}</b>.</> : <>Nothing called Commit yet.</>}
      {all.commission - Math.max(booked.commission, commit.commission) >= 0.5 && (
        <>
          {' '}
          Everything open pays <b>{usd(all.commission)}</b>.
        </>
      )}
    </>
  );
}

/**
 * The forecast as commission: one sentence of what the period pays, the
 * four stopping points with the dollars first and quota under them, then
 * what moves the number and whether what's open can carry it. Attainment is
 * what gets the commission paid, so it stays, but as the reason, not the
 * headline.
 */
export default function ForecastCard({
  plan,
  name,
  ladder,
  scenarios,
  moves,
  need,
  kicker,
}: {
  plan: CompPlan;
  name: string;
  ladder: Ladder;
  scenarios: [Scenario, Scenario, Scenario, Scenario];
  moves: Move[];
  need: Need;
  kicker: KickerLine | null;
}) {
  const marks = stepMarks(plan);
  const domain = barDomain(ladder.withOpen, marks);
  return (
    <div className="fc">
      <p className="fc-head" aria-live="polite">
        <Headline name={name} sc={scenarios} />
      </p>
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
      <div className="fc-cols">
        {scenarios.map((s, i) => {
          const over = s.credit - plan.quota;
          return (
            <div key={s.key} className="fc-col">
              <p className="sc-k">
                <span className={`pl-dot is-${TONES[i]}`} aria-hidden="true" />
                {s.label}
              </p>
              <p className="fc-v">{usd(s.commission)}</p>
              <p className="fc-d">{stepLine(i, s, scenarios[Math.max(0, i - 1)])}</p>
              <p className={`fc-q${over >= 0 ? ' is-green' : ''}`}>
                {pctText(s.at)} of quota · {over >= 0 ? `${fmtCredit(plan, over)} over` : `${fmtCredit(plan, -over)} to go`}
              </p>
            </div>
          );
        })}
      </div>

      <div className="fc-low">
        <section aria-labelledby="fc-moves-h">
          <h3 id="fc-moves-h" className="fc-h">
            What moves the number
          </h3>
          <ul className="fc-moves">
            {moves.map((m) => (
              <li key={m.key} className={`is-${m.tone}`}>
                <b>{m.lead}</b> {m.text}
                {m.sub && <span className="fc-move-sub">{m.sub}</span>}
              </li>
            ))}
          </ul>
        </section>
        <section aria-labelledby="fc-need-h">
          <h3 id="fc-need-h" className="fc-h">
            Is there enough open?
          </h3>
          <p className="fc-need">
            <NeedText plan={plan} name={name} need={need} />
          </p>
          {kicker && (
            <div className={`fc-kick is-${kicker.tone}`}>
              <p className="fc-kick-top">
                <span>Quarterly Bonus</span>
                <b className={`fc-kick-earn${kicker.earned === "$0" ? " is-zero" : ""}`}>{kicker.earned} earned</b>
              </p>
              {kicker.next && (
                <p className="fc-kick-next">
                  <span>{kicker.next.pays ? `Next tier pays ${kicker.next.pays}` : 'Next tier'}</span>
                  <b>{kicker.next.figures}</b>
                </p>
              )}
            </div>
          )}
        </section>
      </div>
    </div>
  );
}

function NeedText({ plan, name, need }: { plan: CompPlan; name: string; need: Need }) {
  switch (need.kind) {
    case 'reached':
      return <>Quota reached. What’s open is upside.</>;
    case 'empty':
      return (
        <>
          Nothing open. <b>{fmtCredit(plan, need.toGo)}</b> needed from new deals.
        </>
      );
    case 'short':
      return (
        <>
          <b>{fmtCredit(plan, need.open)}</b> open, <b>{fmtCredit(plan, need.toGo)}</b> needed. Even all of it falls short, so {name} needs new pipeline.
        </>
      );
    case 'share': {
      const reason = need.topReason ? LOST_REASONS.find((r) => r.key === need.topReason)?.label.toLowerCase() : null;
      return (
        <>
          <b>{need.pct}%</b> of what’s open has to close to hit quota.
          {need.rate !== null && (
            <>
              {' '}
              You’ve won <b>{need.rate}%</b> of decided deals in 90 days{reason ? `, losing mostly on ${reason}` : ''}. {need.pct > need.rate ? 'Add pipeline.' : 'Within your record.'}
            </>
          )}
        </>
      );
    }
  }
}
