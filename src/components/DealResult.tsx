'use client';

import type { ReactNode } from 'react';
import {
  addToQuarter,
  isFixedTier,
  periodSummary,
  quarterlyKickerSummary,
  sellsEquipment,
  stepRatePct,
  type CompPlan,
  type DealInput,
  type PeriodToDate,
  type QuarterlyKickerTier,
  type QuarterToDate,
} from '@/lib/calc';
import { fmt, fmtCredit, fmtMoney, fmtPctShort, fmtRatePct, fmtRev, periodNoun, revWord, toRev } from '@/lib/format';
import TweenedMoney from '@/components/TweenedMoney';
import KickerOutcome from '@/components/KickerOutcome';
import QuotaStanding from '@/components/QuotaStanding';
import { costOf, isEmpty, tierName, type KickerOutcomeCopy, type Outcome, type OutcomeCopy } from '@/components/opening';

/**
 * The deal's result in the workspace, there before anything is typed: what
 * this deal pays and what its discounts give away, the two biggest figures
 * on the screen. Under them, one sentence on the accelerator when the deal
 * moves it (and the Quarterly Bonus card when that's at stake), otherwise how
 * far each still is; then the deal against quota (what it adds, where that
 * takes the month); then the discount slider, with what the customer saves.
 * Each fact is said once. The landing page's stage card is a different
 * component on purpose.
 */
export default function DealResult({
  plan,
  deal,
  ptd,
  qtd = null,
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
  qtd?: QuarterToDate | null;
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
  const empty = isEmpty(deal);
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

  // How far the next lines are, with this deal counted. A line the deal
  // itself decides is said above by its own sentence or card instead.
  const noun = periodNoun(plan);
  const lines: { key: string; label: string; value: string; note: string }[] = [];
  // An accelerator set at quota: one distance, said once.
  let quotaSaid = false;
  if (plan.accelerator_style !== 'none' && o.state !== 'crossed' && o.state !== 'blocked') {
    const s = periodSummary(plan, ptd);
    if (s.next) {
      quotaSaid = s.next.threshold === plan.quota;
      const unlock =
        plan.accelerator_style === 'retro_bump' && s.acceleratorValue > 0
          ? `Crossing it adds ${fmtMoney(s.acceleratorValue)} to deals already closed`
          : plan.commission_style === 'percent'
            ? `Past it, every deal pays ${fmtRatePct(stepRatePct(plan, s.next))}`
            : 'Past it, deals pay more';
      lines.push({
        key: 'accel',
        label: s.step ? 'To your next accelerator step' : 'To your accelerator',
        value: fmtCredit(plan, Math.max(0, s.toAccelerator - (empty ? 0 : r.credit))),
        note: `${empty ? '' : 'Left after this deal. '}${unlock}.`,
      });
    } else if (s.step) {
      lines.push({ key: 'accel', label: 'Your accelerator', value: 'Past it', note: `Every deal this ${noun} is paid at the higher rate.` });
    }
  }
  const bonus = qtd && (empty || !kicker) ? quarterlyKickerSummary(plan, qtd) : null;
  if (bonus && plan.quarterly_kicker && qtd) {
    const tiers = [...plan.quarterly_kicker.tiers].sort((a, b) => a.attainmentPct - b.attainmentPct);
    const name = (t: QuarterlyKickerTier) => tierName(tiers.findIndex((x) => x.attainmentPct === t.attainmentPct) + 1);
    const next = bonus.nextTier;
    if (next) {
      const after = empty ? bonus : quarterlyKickerSummary(plan, addToQuarter(qtd, r));
      const left = after?.nextTier?.attainmentPct === next.attainmentPct ? after.toNextTierArr : 0;
      lines.push({
        key: 'bonus',
        label: `To your ${name(next)}`,
        value: `${fmtRev(plan, left)} ${revWord(plan)}`,
        note: `${empty ? '' : 'Left after this deal. '}Worth ${isFixedTier(next) ? fmtMoney(next.amount as number) : `+${fmtPctShort(next.kickerPct)} on the quarter`}.`,
      });
    } else if (bonus.tier) {
      lines.push({ key: 'bonus', label: `Your ${name(bonus.tier)}`, value: 'Locked in', note: `Worth ${fmtMoney(bonus.bumpValue)} so far.` });
    }
  }

  return (
    <div className="dr">
      <h2 id="outcome-h" className="app-label">
        Commission on this deal
      </h2>
      <div className="dr-two">
        <div className="dr-fig">
          <span className="dr-k">Earned</span>
          <span id="outcome-figure" className={`dr-v ${empty ? 'is-zero' : 'is-earned'}`}>
            <TweenedMoney value={r.commissionEffective} duration={0} />
          </span>
          {empty ? <span className="dr-c">Type a subscription to see it</span> : earnedNote && <span className="dr-c">{earnedNote}</span>}
        </div>
        <div className="dr-fig">
          <span className="dr-k">Left on the table</span>
          <span className={`dr-v ${lost >= 0.005 ? 'is-lost' : 'is-zero'}`}>
            <TweenedMoney value={lost} duration={0} />
          </span>
          <span className="dr-c">
            {empty
              ? 'What your discounts would cost you'
              : lost < 0.005
              ? 'Full price'
              : scaled.length > 1
                ? scaled.map((p) => `${p.label} ${fmtMoney(p.cost)}`).join(' · ')
                : scaled.length === 1
                  ? `All on ${scaled[0].label.toLowerCase()}`
                  : 'Where this discount leaves the accelerator'}
          </span>
        </div>
      </div>

      {empty ? null : change ? (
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
      {!empty && kicker && (
        <div className="dr-kicker">
          <KickerOutcome copy={kicker} />
        </div>
      )}

      {lines.length > 0 && (
        <ul className="dr-lines">
          {lines.map((l) => (
            <li key={l.key}>
              <span className="dr-line-k">{l.label}</span>
              <b>{l.value}</b>
              <span className="dr-line-c">{l.note}</span>
            </li>
          ))}
        </ul>
      )}

      {!empty && <QuotaStanding
        plan={plan}
        ptd={ptd}
        credit={r.credit}
        atList={r.creditFull}
        lastPeriod={lastPeriod}
        toGoSaid={quotaSaid}
        extra={
          // A plan whose quota isn't in revenue still shows the new revenue.
          plan.quota_basis !== 'arr' && plan.commission_style === 'months_of_mrr' ? (
            <>
              New {revWord(plan)} {fmtMoney(toRev(plan, r.subAnnual))}
              {r.subAnnualList !== r.subAnnual && ` · ${fmtMoney(toRev(plan, r.subAnnualList))} at list`}
            </>
          ) : null
        }
      />}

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
