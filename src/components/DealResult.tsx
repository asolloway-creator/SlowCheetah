'use client';

import type { ReactNode } from 'react';
import type { CompPlan, DealInput, PeriodToDate } from '@/lib/calc';
import { sellsEquipment } from '@/lib/calc';
import { fmt, fmtMoney, fmtRatePct, revWord, toRev } from '@/lib/format';
import TweenedMoney from '@/components/TweenedMoney';
import KickerOutcome from '@/components/KickerOutcome';
import QuotaStanding from '@/components/QuotaStanding';
import { costOf, type KickerOutcomeCopy, type Outcome, type OutcomeCopy } from '@/components/opening';

/**
 * The deal's result in the workspace, built the same way as the month's
 * "Commission this month": what this deal pays and what its discounts give
 * away, side by side at the same weight. Under them, only when a line is in
 * play, one sentence on the accelerator (and the Quarterly Bonus card when
 * that's at stake); then the deal against quota (what it adds, where that
 * takes the month); then the discount slider, with what the customer saves.
 * Each fact is said once. The landing page's stage card is a different
 * component on purpose.
 */
export default function DealResult({
  plan,
  deal,
  ptd,
  o,
  copy,
  kicker,
  slider,
  lastPeriod = false,
  change = null,
}: {
  plan: CompPlan;
  deal: DealInput;
  ptd: PeriodToDate;
  o: Outcome;
  copy: OutcomeCopy;
  kicker: KickerOutcomeCopy | null;
  slider?: ReactNode;
  /** Booked back into the period just ended. */
  lastPeriod?: boolean;
  /** The last discount moved: held under the figures so the effect stays readable. */
  change?: { label: string; from: number; to: number; delta: number; was: number } | null;
}) {
  const { r } = o;
  const lost = Math.max(0, o.atStake);
  // What each line's discount costs on its own, for the line under the lost
  // figure. Measured the same way as the field notes in the form.
  const parts = [
    { label: 'Subscription', cost: costOf(plan, deal, ptd, 'subscriptionDiscountPct') },
    { label: 'Services', cost: costOf(plan, deal, ptd, 'oneTimeDiscountPct') },
    ...(sellsEquipment(plan) ? [{ label: 'Equipment', cost: costOf(plan, deal, ptd, 'hardwareDiscountPct') }] : []),
  ].filter((p) => p.cost >= 0.005);
  // Two discounts on one deal interact a little (together they can cost
  // more than each alone); scaled so the parts add up to the figure above.
  const partsSum = parts.reduce((n, p) => n + p.cost, 0);
  const scaled = partsSum > 0 ? parts.map((p) => ({ ...p, cost: (p.cost * lost) / partsSum })) : parts;
  // "On $21,152 at 11%": the base and the rate it's paid at, plainly.
  const rateNow = r.commissionable > 0 ? ((r.commissionEffective - r.hardwareCommission) / r.commissionable) * 100 : 0;
  const earnedNote =
    plan.commission_style === 'percent' && r.commissionable > 0
      ? `On ${fmt(r.commissionable)} at ${fmtRatePct(Math.round(rateNow * 100) / 100)}${r.hardwareCommission > 0 ? `, plus ${fmtMoney(r.hardwareCommission)} on hardware` : ''}`
      : copy.caption;

  // The one line about the accelerator, when this deal moves it.
  const sec = copy.secondary;
  let stake: { tone: 'good' | 'bad' | 'plain'; text: ReactNode } | null = null;
  if (o.state === 'crossed') {
    stake = {
      tone: 'good',
      text:
        sec && sec.tone === 'green' ? (
          <>
            <b>Crosses your accelerator:</b> +{fmtMoney(sec.value)} on deals you&rsquo;ve already closed.
            {sec.caption && <> {sec.caption.charAt(0).toUpperCase() + sec.caption.slice(1)}.</>}
          </>
        ) : (
          copy.sentence
        ),
    };
  } else if (o.state === 'blocked') {
    stake = { tone: 'bad', text: copy.sentence };
  }

  return (
    <div className="dr">
      <h2 id="outcome-h" className="app-label">
        Commission on this deal
      </h2>
      <div className="dr-two">
        <div className="dr-fig">
          <span className="dr-k">Earned</span>
          <span id="outcome-figure" className="dr-v is-earned">
            <TweenedMoney value={r.commissionEffective} duration={0} />
          </span>
          {earnedNote && <span className="dr-c">{earnedNote}</span>}
        </div>
        <div className="dr-fig">
          <span className="dr-k">Left on the table</span>
          <span className={`dr-v ${lost >= 0.005 ? 'is-lost' : 'is-zero'}`}>
            <TweenedMoney value={lost} duration={0} />
          </span>
          <span className="dr-c">
            {lost < 0.005
              ? 'Full price'
              : scaled.length > 1
                ? scaled.map((p) => `${p.label} ${fmtMoney(p.cost)}`).join(' · ')
                : scaled.length === 1
                  ? `All on ${scaled[0].label.toLowerCase()}`
                  : 'Where this discount leaves the accelerator'}
          </span>
        </div>
      </div>

      {change ? (
        <p className={`dr-change is-${change.delta < 0 ? 'down' : 'up'}`} aria-live="polite">
          <span>
            {change.label} {fmtRatePct(change.from)} to {fmtRatePct(change.to)}
          </span>
          <b>
            {change.delta < 0 ? '−' : '+'}
            {fmtMoney(Math.abs(change.delta))}
          </b>
          <span className="dr-change-was">Earned was {fmtMoney(change.was)}</span>
        </p>
      ) : (
        // Its room is always held, so the page doesn't jump when a discount moves.
        <p className="dr-change is-idle">Change a discount to see what it moves.</p>
      )}

      {stake && <p className={`dr-stake is-${stake.tone}`}>{stake.text}</p>}
      {kicker && (
        <div className="dr-kicker">
          <KickerOutcome copy={kicker} />
        </div>
      )}

      <QuotaStanding
        plan={plan}
        ptd={ptd}
        credit={r.credit}
        atList={r.creditFull}
        lastPeriod={lastPeriod}
        extra={
          // A plan whose quota isn't in revenue still shows the new revenue.
          plan.quota_basis !== 'arr' && plan.commission_style === 'months_of_mrr' ? (
            <>
              New {revWord(plan)} {fmtMoney(toRev(plan, r.subAnnual))}
              {r.subAnnualList !== r.subAnnual && ` · ${fmtMoney(toRev(plan, r.subAnnualList))} at list`}
            </>
          ) : null
        }
      />

      {slider && <div className="dr-slider">{slider}</div>}
      <p className="dr-saves">
        {r.customerSavesAnnual > 0 && (
          <>
            The customer saves <b>{fmtMoney(r.customerSavesAnnual)}</b> a year, across every line.
          </>
        )}
      </p>
    </div>
  );
}
