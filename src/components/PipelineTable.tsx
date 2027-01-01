'use client';

import Link from 'next/link';
import { Fragment, useState } from 'react';
import { periodLabel, type CompPlan, type DealInput, type Forecast, type LostReason, type Quote } from '@/lib/calc';
import { FLAG_WORDS, FLAGS, type UnitHealth } from '@/lib/health';
import type { OfferSuggestion } from '@/lib/offers';
import { attainment, pctText, type LadderStep } from '@/lib/quota';
import { fmtCredit, fmtMoney } from '@/lib/format';
import QuotaBar, { type BarTone } from '@/components/QuotaBar';
import { OfferLine } from '@/components/SignByOffer';
import LostReasons from '@/components/LostReasons';

type Key = 'name' | 'size' | 'pay' | 'quota' | 'call' | 'closes' | 'age' | 'idle' | 'attention';

const CALLS: { key: Forecast; label: string }[] = [
  { key: 'commit', label: 'Commit' },
  { key: 'stretch', label: 'Stretch' },
  { key: 'next', label: 'Next' },
];
const LINE_WORD = { software: 'Subscription', services: 'Services', hardware: 'Equipment' } as const;
const CALL_ORDER: Record<string, number> = { commit: 0, stretch: 1, next: 2 };
const DESC_FIRST: Key[] = ['size', 'pay', 'quota', 'age', 'idle'];

/** One open decision as the table shows it, with everything the view worked out about it. */
export type PipelineRow = {
  h: UnitHealth;
  /** What closing it adds to the period, anything it unlocks included. */
  adds: number;
  /** How much of `adds` is the accelerator it unlocks on deals already closed. */
  unlocks: number;
  /** The period can't reach quota without it. */
  must: boolean;
  /** The period it was already open in, when it was carried in. */
  carriedFrom: string | null;
  /** What it was called last period, when it has no call yet. */
  was: string | null;
  /** Where it lands against quota, in the order of the calls. Absent when it's next period's. */
  step: LadderStep | undefined;
  /** Where it closes in the stack: 1 is first. Null when it isn't stacked (next period). */
  order: number | null;
  /** The discount on it that runs furthest past what the rep usually gives, and what those points cost. */
  habit: { line: 'software' | 'services' | 'hardware'; pct: number; usual: number; extra: number; abs: boolean } | null;
  /** What a sign-by offer on it could be. */
  suggestion: OfferSuggestion | null;
};

/**
 * Every open decision in one table, sortable, with the call, the close date,
 * a sign-by offer and Lost editable in the row. What each would do to quota
 * is in the row; the view above it says what they all do together. Defaults
 * to what needs a look first (in the first week of a period, what carried
 * over comes first).
 */
export default function PipelineTable({
  plan,
  rows,
  domain,
  marks,
  today,
  lastDay,
  early,
  offerBusy,
  onCall,
  onCloseDate,
  onLose,
  onOffer,
  openHref,
}: {
  plan: CompPlan;
  rows: PipelineRow[];
  domain: number;
  marks: number[];
  today: string;
  lastDay: string;
  early: boolean;
  offerBusy: string | null;
  onCall: (h: UnitHealth, f: Forecast) => void;
  onCloseDate: (h: UnitHealth, date: string | null) => void;
  onLose?: (h: UnitHealth, reason: LostReason | null, note?: string | null, checkBackOn?: string | null) => void;
  onOffer: (q: Quote, deal: DealInput | null) => void;
  openHref: (quoteId: string) => string;
}) {
  const [sort, setSort] = useState<{ key: Key; dir: 1 | -1 }>({ key: 'attention', dir: 1 });
  const [asking, setAsking] = useState<Set<string>>(new Set());
  const [losing, setLosing] = useState<string | null>(null);
  // On a phone a row shows what to act on; the rest is one tap away.
  const [full, setFull] = useState<string | null>(null);
  if (!rows.length) return null;

  const val = (r: PipelineRow, k: Key): number | string => {
    const h = r.h;
    switch (k) {
      case 'name':
        return (h.unit.label || 'Unnamed quote').toLowerCase();
      case 'size':
        return h.credit;
      case 'pay':
        return r.adds;
      case 'quota':
        return h.credit;
      case 'call':
        return h.unit.forecast ? CALL_ORDER[h.unit.forecast] : 3;
      // No date sorts after every date, either way round.
      case 'closes':
        return h.unit.closeDate ?? '9999-12-31';
      case 'age':
        return h.age;
      case 'idle':
        return h.idle;
      case 'attention':
        return h.flags.length ? FLAGS.indexOf(h.flags[0]) : 99;
    }
  };
  const sorted = [...rows].sort((a, b) => {
    if (early && sort.key === 'attention' && Boolean(a.carriedFrom) !== Boolean(b.carriedFrom)) return a.carriedFrom ? -1 : 1;
    const x = val(a, sort.key);
    const y = val(b, sort.key);
    const c = typeof x === 'string' && typeof y === 'string' ? x.localeCompare(y) : (x as number) - (y as number);
    // Ties: the bigger commission first, so the money leads.
    return c * sort.dir || b.adds - a.adds;
  });

  const by = (key: Key) => setSort((s) => (s.key === key ? { key, dir: (s.dir * -1) as 1 | -1 } : { key, dir: DESC_FIRST.includes(key) ? -1 : 1 }));
  const ariaSort = (k: Key) => (sort.key === k ? (sort.dir === 1 ? 'ascending' : 'descending') : 'none');
  const toggleAsk = (key: string) =>
    setAsking((s) => {
      const n = new Set(s);
      if (n.has(key)) n.delete(key);
      else n.add(key);
      return n;
    });

  const th = (k: Key, label: string, right = false) => (
    <th scope="col" aria-sort={ariaSort(k)} className={right ? 'pt-r' : undefined}>
      <button type="button" className={`pt-sort${sort.key === k ? ' is-on' : ''}`} onClick={() => by(k)}>
        {label}
        <span aria-hidden="true">{sort.key === k ? (sort.dir === 1 ? '↑' : '↓') : ''}</span>
      </button>
    </th>
  );
  const cols = onLose ? 9 : 8;
  const nameOf = (h: UnitHealth) => h.unit.label || 'this quote';

  return (
    <section className="pt" aria-labelledby="pt-h">
      <header className="pt-head">
        <h2 id="pt-h" className="cd-h">
          Open decisions
          <span className="app-count">{rows.length}</span>
        </h2>
        <p className="co-sub">
          Sorted by what needs a look first.<span className="pt-hint-wide"> Click a heading to sort.</span> Numbers show closing order: Commit, then Stretch, soonest date first.
        </p>
        {/* On a phone the headings are gone, so sorting is a menu. */}
        <label className="pt-sort-phone">
          <span>Sort by</span>
          <select
            value={sort.key}
            onChange={(e) => {
              const key = e.target.value as Key;
              setSort({ key, dir: DESC_FIRST.includes(key) ? -1 : 1 });
            }}
          >
            <option value="attention">Needs a look first</option>
            <option value="closes">Close date</option>
            <option value="pay">What it pays</option>
            <option value="quota">Share of quota</option>
            <option value="age">Open longest</option>
            <option value="idle">Quiet longest</option>
            <option value="call">Your call</option>
            <option value="name">Name</option>
          </select>
        </label>
      </header>
      <div className="cd-scroll">
        <table className="pt-table">
          <caption className="sr-only">Open decisions in {periodLabel(plan.period)}, with call, close date and what each does to quota</caption>
          <thead>
            <tr>
              {th('name', 'Deal')}
              {th('size', 'Size', true)}
              {th('pay', 'Pays', true)}
              {th('quota', 'Toward quota')}
              {th('call', 'Your call')}
              {th('closes', 'Closes')}
              {th('age', 'Open')}
              <th scope="col">Flags</th>
              {onLose && (
                <th scope="col">
                  <span className="sr-only">Mark lost or make an offer</span>
                </th>
              )}
            </tr>
          </thead>
          <tbody>
            {sorted.map((r) => {
              const { h } = r;
              const u = h.unit;
              const past = h.flags.includes('past-date');
              const single = u.quotes.length === 1 ? u.quotes[0] : null;
              const out = single?.offer && single.offer.expires >= today ? single : null;
              const asked = asking.has(u.key);
              const group = u.account?.oneDecision && u.quotes.length > 1;
              const st = r.step;
              const tone: BarTone = st ? st.tier : 'ghost';
              return (
                <Fragment key={u.key}>
                  <tr className={`pt-row${r.must ? ' is-must' : ''}${full === u.key ? ' is-full' : ''}`}>
                    <th scope="row" className="pt-name">
                      <Link href={openHref(u.quotes[0].id)} className="as-deal-link">
                        {u.label || 'Unnamed quote'}
                      </Link>
                      {r.must && <span className="co-must">Must close</span>}
                      {r.carriedFrom && <span className="co-carried">From {r.carriedFrom}</span>}
                      {r.habit && (
                        <span className="pt-sub pt-habit" title={r.habit.abs ? undefined : `Your usual ${LINE_WORD[r.habit.line]} discount is ${r.habit.usual}%`}>
                          {LINE_WORD[r.habit.line]} {Math.round(r.habit.pct)}% off: <b>{fmtMoney(Math.round(r.habit.extra))}</b> {r.habit.abs ? 'of commission' : 'more than usual'}
                        </span>
                      )}
                      {group && <span className="pt-sub">{u.quotes.length} deals, one decision</span>}
                      {u.mixed && <span className="pt-sub">its deals had different calls, the most cautious is used</span>}
                      {u.pushes > 0 && <span className="pt-sub">pushed {u.pushes === 1 ? 'once' : u.pushes === 2 ? 'twice' : `${u.pushes} times`}</span>}
                      {r.carriedFrom && r.was && u.forecast === null && <span className="pt-sub">you called it {r.was} in {r.carriedFrom}</span>}
                      <button type="button" className="pt-more" aria-expanded={full === u.key} onClick={() => setFull(full === u.key ? null : u.key)}>
                        {full === u.key ? 'Less' : 'Details'}
                      </button>
                    </th>
                    <td className="pt-r pt-extra" data-label="Size">
                      {fmtCredit(plan, h.credit)}
                    </td>
                    <td className="pt-r" data-label="Pays">
                      <div className="pt-cell">
                        {fmtMoney(r.adds)}
                        {r.unlocks >= 1 && <span className="pt-sub">{fmtMoney(r.unlocks)} of it unlocked</span>}
                      </div>
                    </td>
                    <td className="pt-q pt-extra" data-label="Toward quota">
                      <div className="pt-cell">
                        {st ? (
                          <>
                            {r.order !== null && (
                              <span className="pt-ord" title={`Closes number ${r.order} in the stack`}>
                                {r.order}
                              </span>
                            )}
                            <span className="pt-qv">+{pctText(st.share)}</span>
                            <span className="pt-qs">→ {pctText(st.after)}</span>
                            <QuotaBar
                              size="sm"
                              domain={domain}
                              marks={marks}
                              segs={[
                                { from: 0, to: st.before, tone: 'ghost' },
                                { from: st.before, to: st.after, tone },
                              ]}
                              label={`Takes you from ${pctText(st.before)} of quota to ${pctText(st.after)}`}
                            />
                            {st.crossesQuota && <span className="pt-q-cross">Takes you past quota</span>}
                          </>
                        ) : (
                          <>
                            <span className="pt-qv">+{pctText(attainment(plan, h.credit))}</span>
                            <span className="pt-qs">next {plan.period}</span>
                          </>
                        )}
                      </div>
                    </td>
                    <td data-label="Your call">
                      <div className="co-calls pt-calls" role="group" aria-label={`Your call on ${nameOf(h)}`}>
                        {CALLS.map((c) => (
                          <button key={c.key} type="button" aria-pressed={u.forecast === c.key} className={`co-call is-${c.key}`} onClick={() => onCall(h, c.key)}>
                            {c.label}
                          </button>
                        ))}
                      </div>
                    </td>
                    <td data-label="Closes">
                      <label className={`co-date pt-date${past ? ' is-past' : ''}`}>
                        <span className="sr-only">Expected close date for {nameOf(h)}</span>
                        <input type="date" value={u.closeDate ?? ''} onChange={(e) => onCloseDate(h, e.target.value || null)} />
                      </label>
                    </td>
                    <td className="pt-extra" data-label="Open">
                      <div className="pt-cell">
                        {h.age}d
                        <span className="pt-sub">{h.idle === 0 ? 'touched today' : `touched ${h.idle}d ago`}</span>
                      </div>
                    </td>
                    <td data-label="Flags">
                      <span className="pt-flags">
                        {h.flags.length === 0 ? (
                          <span className="pt-ok">On track</span>
                        ) : (
                          h.flags.map((f) => (
                            <span key={f} className={`ph-flag is-${f}`}>
                              {FLAG_WORDS[f]}
                            </span>
                          ))
                        )}
                      </span>
                    </td>
                    {onLose && (
                      <td className="pt-lose-cell">
                        {(r.suggestion || out) && (
                          <button type="button" className="btn-text pt-offer-btn" aria-expanded={asked || Boolean(out)} onClick={() => toggleAsk(u.key)}>
                            {out ? 'Offer out' : asked ? 'Hide offer' : 'Sign-by offer'}
                          </button>
                        )}
                        <button type="button" className="pipe-act pt-lose" aria-expanded={losing === u.key} aria-label={`Mark ${nameOf(h)} lost`} onClick={() => setLosing(losing === u.key ? null : u.key)}>
                          Lost
                        </button>
                      </td>
                    )}
                  </tr>
                  {losing === u.key && (
                    <tr className="pt-offer-row">
                      <td colSpan={cols}>
                        <LostReasons
                          onCancel={() => setLosing(null)}
                          onPick={(reason, note, back) => {
                            setLosing(null);
                            onLose?.(h, reason, note, back);
                          }}
                        />
                      </td>
                    </tr>
                  )}
                  {single && (out || asked) && (
                    <tr className="pt-offer-row">
                      <td colSpan={cols}>
                        <OfferLine plan={plan} q={single} suggestion={r.suggestion} lastDay={lastDay} today={today} busy={offerBusy === single.id} onOffer={onOffer} />
                      </td>
                    </tr>
                  )}
                </Fragment>
              );
            })}
          </tbody>
        </table>
      </div>
    </section>
  );
}
