'use client';

import type { CSSProperties } from 'react';
import type { CompPlan } from '@/lib/calc';
import { fmt, fmtCredit, fmtMoney, fmtRev, revWord, toRev } from '@/lib/format';
import { LINE_ORDER, type PeriodBar, type QuarterBar } from '@/lib/history';
import type { Line } from '@/components/discounts';

export type Lens = 'attainment' | 'discounts';

const LABEL: Record<Line, string> = { software: 'Subscription', services: 'Services', hardware: 'Equipment' };
const vars = (o: Record<string, string>) => o as CSSProperties;
const pct = (f: number) => `${(f * 100).toFixed(3)}%`;

/** A credit as the bar's own label: "$4,127" in MRR, "$49,522" in ARR, "6" in units. */
export const shortCredit = (plan: CompPlan, n: number) => (plan.quota_basis === 'units' ? String(Math.round(n)) : fmt(toRev(plan, n)));

/**
 * Every period at once, one column each, side by side: what was booked
 * against that period's goal (each deal a stretch of the bar, the goal a
 * dashed line) or, with the Discounts lens, what its discounts left on the
 * table by line. A column is a button: it picks the period shown below. Plain
 * HTML and CSS, so keyboard, focus and hover come with it; the only inline
 * styles are geometry. The deals below are the text alternative.
 */
export default function MonthsChart({
  plan,
  periods,
  selected,
  onSelect,
  lens,
  quarters = [],
}: {
  plan: CompPlan;
  periods: PeriodBar[];
  selected: string;
  onSelect: (key: string) => void;
  lens: Lens;
  /** The quarters the months add up to, bracketed under them (with a Quarterly Bonus). */
  quarters?: QuarterBar[];
}) {
  const attain = lens === 'attainment';
  // The tallest thing drawn, with room above for its label.
  const top = attain
    ? Math.max(...periods.map((p) => Math.max(p.credit, p.goal, ...p.marks.map((m) => m * p.goal))))
    : Math.max(100, ...periods.map((p) => p.lost));
  const domain = top * 1.08;
  const multiYear = new Set(periods.map((p) => p.year)).size > 1;
  const lines = LINE_ORDER.filter((l) => periods.some((p) => (p.lines[l]?.cost ?? 0) >= 0.005));

  return (
    <div className={`mc-wrap${periods.length > 6 ? ' is-wide' : ''}`}>
      <div className="mc" style={vars({ '--n': String(periods.length) })} role="group" aria-label={attain ? 'Booked by period, against the goal' : 'What discounts left on the table, by period'}>
        {periods.map((p, i) => {
          const sel = p.key === selected;
          const first = i === 0 || p.year !== periods[i - 1].year;
          const empty = attain ? p.credit <= 0 : p.lost < 0.005;
          const sorted = [...p.rows].sort((a, b) => a.created_at.localeCompare(b.created_at));
          const label = attain
            ? `${p.name}: ${fmtCredit(plan, p.credit)}, ${(p.attainment * 100).toFixed(1)} percent of a ${fmtCredit(plan, p.goal)} goal, ${p.count} ${p.count === 1 ? 'deal' : 'deals'}, earned ${fmtMoney(p.earned)}${p.current ? ', so far' : ''}`
            : `${p.name}: ${fmtMoney(p.lost)} left on the table, ${p.avgOff.toFixed(0)} percent average discount, ${p.count} ${p.count === 1 ? 'deal' : 'deals'}`;
          return (
            <button key={p.key} type="button" className={`mc-col${sel ? ' is-on' : ''}${p.current ? ' is-now' : ''}`} aria-pressed={sel} aria-label={label} onClick={() => onSelect(p.key)}>
              <span className={`mc-val${attain && p.attainment >= 1 ? ' is-past' : ''}${empty ? ' is-none' : ''}`}>
                {attain ? (empty ? 'None yet' : `${(p.attainment * 100).toFixed(1)}%`) : empty ? '$0' : fmtMoney(p.lost)}
              </span>
              <span className="mc-plot">
                {attain ? (
                  <>
                    <span className="mc-stack">
                      {p.before > 0 && <span className="mc-seg is-before" data-tip={`Booked before IOI · ${fmtCredit(plan, p.before)}`} style={vars({ '--h': pct(p.before / domain) })} />}
                      {sorted.map((d) => (
                        <span
                          key={d.id}
                          className="mc-seg"
                          data-tip={`${d.name || 'Unnamed deal'} · ${fmtCredit(plan, d.quota_credit)}${d.kind === 'upsell' ? ' · upsell' : ''}`}
                          style={vars({ '--h': pct(d.quota_credit / domain) })}
                        />
                      ))}
                    </span>
                    <span className="mc-goal" style={vars({ '--y': pct(p.goal / domain) })} />
                    {p.marks.map((m) => (
                      <span key={m} className="mc-mark" style={vars({ '--y': pct((m * p.goal) / domain) })} />
                    ))}
                  </>
                ) : (
                  <span className="mc-stack">
                    {LINE_ORDER.map((l) => {
                      const cost = p.lines[l]?.cost ?? 0;
                      return cost >= 0.005 ? (
                        <span key={l} className={`mc-seg is-${l}`} data-tip={`${LABEL[l]} · ${fmtMoney(cost)} left on the table`} style={vars({ '--h': pct(cost / domain) })} />
                      ) : null;
                    })}
                  </span>
                )}
              </span>
              <span className="mc-lab">{p.label}</span>
              <span className="mc-sub">
                {attain ? (empty ? '' : shortCredit(plan, p.credit)) : empty ? '' : `${p.avgOff.toFixed(0)}% off`}
                {p.current && <em> so far</em>}
              </span>
              {attain && !empty && (
                <span className="mc-earn">
                  {fmt(p.earned)}
                  <em> earned</em>
                </span>
              )}
              {(first && multiYear) || (multiYear && i === 0) ? <span className="mc-year">{p.year}</span> : null}
            </button>
          );
        })}
      </div>
      {attain && quarters.length > 0 && (
        <div className="mc-quarters" style={vars({ '--n': String(periods.length) })}>
          {quarters.map((q) => (
            <div key={q.key} className={`mcq${q.current ? ' is-now' : ''}`} style={{ gridColumn: `${q.from + 1} / span ${q.span}` }}>
              <span className="mcq-name">{q.label}{multiYear ? ` ${periods[q.from].year}` : ''}</span>
              <span className="mcq-pct">{Math.round(q.attainment * 100)}% of the bonus target</span>
              <span className="mcq-note">
                {q.partial
                  ? 'Only what’s in IOI counts here'
                  : q.tier
                    ? `${q.tier}: ${fmtMoney(q.bump)}`
                    : q.next
                      ? q.current
                        ? `${fmtRev(plan, q.next.toGo)} more new ${revWord(plan)} for the bonus`
                        : `Fell ${fmtRev(plan, q.next.toGo)} short of the bonus`
                      : ''}
              </span>
            </div>
          ))}
        </div>
      )}
      <div className="mc-legend">
        {attain ? (
          <>
            <span><i className="mc-key" aria-hidden="true" />Each stretch is a deal</span>
            <span><i className="mc-key is-goal" aria-hidden="true" />Goal</span>
            {periods.some((p) => p.before > 0) && <span><i className="mc-key is-before" aria-hidden="true" />Booked before IOI</span>}
          </>
        ) : (
          lines.map((l) => (
            <span key={l}>
              <i className={`mc-key is-${l}`} aria-hidden="true" />
              {LABEL[l]}
            </span>
          ))
        )}
      </div>
    </div>
  );
}
