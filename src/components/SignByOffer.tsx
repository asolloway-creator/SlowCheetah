'use client';

import { useState } from 'react';
import type { CompPlan, DealInput, Quote } from '@/lib/calc';
import { changedLines, LINE_WORDS, offerLine, type OfferSuggestion } from '@/lib/offers';
import type { Line } from '@/components/discounts';
import { fmtCredit, fmtMoney } from '@/lib/format';

/** 'YYYY-MM-DD' as "Sat, Oct 31". */
export function dayName(ymd: string): string {
  const [y, m, d] = ymd.split('-').map(Number);
  return new Date(y, m - 1, d).toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' });
}

const PCT: Record<Line, 'subscriptionDiscountPct' | 'oneTimeDiscountPct' | 'hardwareDiscountPct'> = {
  software: 'subscriptionDiscountPct',
  services: 'oneTimeDiscountPct',
  hardware: 'hardwareDiscountPct',
};
const pct0 = (n: number) => `${Math.round(n * 10) / 10}%`;

/**
 * A sign-by offer on a decision: the one IOI suggests (the cheapest line for
 * what the buyer saves, inside the rep's targets, never costing quota), or
 * the one already out with its date. When there's no price room, it says so:
 * the hold-up is probably attention, not price.
 */
export function OfferLine({
  plan,
  q,
  suggestion,
  lastDay,
  today,
  busy,
  onOffer,
}: {
  plan: CompPlan;
  q: Quote | null;
  suggestion: OfferSuggestion | null;
  lastDay: string;
  today: string;
  busy: boolean;
  onOffer: (q: Quote, deal: DealInput | null) => void;
}) {
  if (!q) return null;
  if (q.offer && q.offer.expires >= today) {
    const orig = q.offer.original;
    const changed = (Object.keys(PCT) as Line[]).filter((l) => Math.abs(Number(q.deal[PCT[l]] ?? 0) - Number(orig[PCT[l]] ?? 0)) > 0.01);
    return (
      <div className="co-offer is-out">
        <p>
          <b>Sign-by offer out</b>
          {changed.map((l) => ` · ${LINE_WORDS[l]} at ${pct0(Number(q.deal[PCT[l]] ?? 0))} off (was ${pct0(Number(orig[PCT[l]] ?? 0))})`).join('')} until{' '}
          {dayName(q.offer.expires)}. After that it goes back on its own.
        </p>
        <span className="co-offer-acts">
          <CopyLine text={offerLine(changedLines(orig, q.deal), q.offer.expires)} />
          <button type="button" className="btn-text" disabled={busy} onClick={() => onOffer(q, null)}>
            Withdraw it
          </button>
        </span>
      </div>
    );
  }
  if (!suggestion) return null;
  if (suggestion.kind === 'none') {
    return (
      <div className="co-offer is-none">
        <p>
          {suggestion.reason === 'breaks-quota'
            ? 'The only room inside your targets is on what counts toward quota, and you are too close to the line to give it. Hold the price: if it has gone quiet, the hold-up is likely attention.'
            : 'No price room inside your targets and your company’s limits. If it has gone quiet, the hold-up is likely attention, not price: a short call to sign it together may do more.'}
        </p>
      </div>
    );
  }
  const o = suggestion.offer;
  return (
    <div className="co-offer">
      <p>
        <b>Sign-by offer:</b> {LINE_WORDS[o.line]} from {pct0(o.fromPct)} to {pct0(o.toPct)} off if signed by {dayName(lastDay)}. They save{' '}
        {fmtMoney(o.buyerSaves)}. It costs you {fmtMoney(o.cost)}
        {o.creditChange < -0.5 ? ` and ${fmtCredit(plan, -o.creditChange)} of quota credit` : ', and your quota credit doesn’t move'}.
        {o.byTarget && ` Still inside your ${pct0(o.toPct)} target.`}
      </p>
      <span className="co-offer-acts">
        <CopyLine text={offerLine([{ line: o.line, saves: o.buyerSaves }], lastDay)} />
        <button type="button" className="btn btn-secondary co-offer-btn" disabled={busy} onClick={() => onOffer(q, o.deal)}>
          {busy ? 'Saving…' : 'Make the offer'}
        </button>
      </span>
    </div>
  );
}

/**
 * Copies the offer as one sentence, to drop into the rep's own words (a
 * call, a text, an email). If the browser won't let the page copy, the
 * sentence is shown selected instead.
 */
function CopyLine({ text }: { text: string }) {
  const [state, setState] = useState<'idle' | 'copied' | 'manual'>('idle');
  async function copy() {
    try {
      await navigator.clipboard.writeText(text);
      setState('copied');
      window.setTimeout(() => setState('idle'), 2500);
    } catch {
      setState('manual');
    }
  }
  if (state === 'manual') {
    return (
      <input
        className="co-offer-manual"
        readOnly
        value={text}
        aria-label="The offer line. Select it and copy."
        ref={(el) => {
          el?.focus();
          el?.select();
        }}
      />
    );
  }
  return (
    <button type="button" className="btn-text" onClick={() => void copy()}>
      {state === 'copied' ? 'Copied' : 'Copy offer line'}
    </button>
  );
}
