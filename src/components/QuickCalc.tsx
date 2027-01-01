'use client';

import Link from 'next/link';
import { useState } from 'react';
import type { CompPlan } from '@/lib/calc';
import { fmtMoney, fmtPctShort } from '@/lib/format';
import { EMPTY, outcome } from '@/components/opening';
import NumField from '@/components/NumField';
import DiscountSlider from '@/components/DiscountSlider';

/** Nothing booked yet: the calculator prices one deal on its own. */
const FRESH = { creditBooked: 0, commissionBooked: 0, earnedBooked: 0 };

/**
 * Four of the visitor's own numbers and what one deal pays them, before
 * asking for an email. The same engine as the product (lib/calc), on a flat
 * rate; it all happens in the page, and nothing typed here is saved or sent.
 */
export default function QuickCalc() {
  const [rate, setRate] = useState(10);
  const [quota, setQuota] = useState(60000);
  const [monthly, setMonthly] = useState(1500);
  const [discount, setDiscount] = useState(20);

  const plan: CompPlan = {
    role_name: '',
    period: 'month',
    quota_basis: 'arr',
    quota,
    commission_style: 'percent',
    base_rate: rate,
    accelerator_style: 'none',
    accelerator_threshold: 0,
    accelerator_rate: 0,
    one_time_weight: 0,
    quarterly_kicker: null,
    industry: null,
    company_size_band: null,
  };
  const { r, atStake } = outcome(plan, { ...EMPTY, subscription: monthly, subscriptionDiscountPct: discount }, FRESH);
  const ofMonth = (credit: number) => fmtPctShort(Math.round((credit / quota) * 100));

  return (
    <section className="qc" aria-labelledby="qc-h">
      <div className="container">
        <h2 id="qc-h">Try it with your own numbers</h2>
        <p className="qc-sub">No sign-up. Nothing you type here is saved or sent.</p>
        <div className="qc-grid">
          <div className="qc-in">
            <NumField id="qc-rate" label="Your commission rate" value={rate} suffix="%" max={100} onChange={setRate} />
            <NumField id="qc-quota" label="Monthly quota, in new ARR" value={quota} prefix="$" onChange={setQuota} />
            <NumField id="qc-deal" label="This deal’s subscription" value={monthly} prefix="$" suffix="per month" onChange={setMonthly} />
            <div className="field">
              <div className="qc-disc">
                <span className="field-label">Discount</span>
                <b>{fmtPctShort(discount)}</b>
              </div>
              <DiscountSlider size="sm" bare id="qc-off" label="Discount on the subscription" value={discount} onChange={setDiscount} valueText={`${discount}% off`} />
            </div>
          </div>
          <div className="qc-out" role="status">
            <p className="qc-k">This deal pays you</p>
            <p className="qc-v">{fmtMoney(r.commissionEffective)}</p>
            <p className="qc-k">{discount > 0 ? 'The discount costs you' : 'No discount, nothing lost'}</p>
            <p className={`qc-v is-cost${atStake > 0 ? '' : ' is-zero'}`}>{fmtMoney(atStake)}</p>
            {quota > 0 && monthly > 0 && (
              <p className="qc-month">
                It counts as {ofMonth(r.credit)} of your monthly quota
                {r.creditFull > r.credit ? `, not ${ofMonth(r.creditFull)}` : ''}.
              </p>
            )}
            <Link href="/signup" className="btn btn-sun">
              Add your accelerator and bonus
            </Link>
          </div>
        </div>
      </div>
    </section>
  );
}
