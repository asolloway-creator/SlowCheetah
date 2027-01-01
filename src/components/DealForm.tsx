'use client';

import { useState, type ReactNode } from 'react';
import Link from 'next/link';
import { periodLabel, sellsEquipment, type CompPlan, type DealInput, type PeriodToDate } from '@/lib/calc';
import { fmtMoney, fmtRatePct, planSentence } from '@/lib/format';
import NumField from '@/components/NumField';
import DiscountField, { type DiscountMode } from '@/components/DiscountField';
import Segmented from '@/components/Segmented';
import DiscountSlider from '@/components/DiscountSlider';
import { costOf, hardwareCopy, oneTimeCopy } from '@/components/opening';
import { costPerDollar, isReflex, type Line, type LineStats, type Targets, type Usual } from '@/components/discounts';

type Setter = <K extends keyof DealInput>(k: K, v: DealInput[K]) => void;

/** The deal builder: the plan it's measured against, then the inputs. A plan
 *  that pays hardware its own rate gets a hardware line of its own, beside
 *  setup and services. */
export default function DealForm({
  plan,
  ptd,
  deal,
  set,
  footer,
  compact = false,
  targets,
  usual,
  stats,
  name,
  onName,
  nameFoot,
  subSlider,
}: {
  plan: CompPlan;
  ptd: PeriodToDate;
  deal: DealInput;
  set: Setter;
  footer?: ReactNode;
  /** In the product: a working label and the plan in one quiet line. */
  compact?: boolean;
  /** The rep's own discount targets: shown on each Discount field, and
   *  flagged, with what the extra points cost, when a discount goes past. */
  targets?: Targets;
  /** What the rep usually gives on each line (their last 90 days), the
   *  yardstick when a discount isn't past a target or limit of theirs. */
  usual?: Usual;
  /** What each line's discounts added up to over the last 90 days. */
  stats?: LineStats;
  /** The deal's name, typed first (the workspace). */
  name?: string;
  onName?: (v: string) => void;
  /** Under the name: the account it belongs to. */
  nameFoot?: ReactNode;
  /** The workspace's subscription slider, which sits under its own field. */
  subSlider?: ReactNode;
}) {
  // How each line's discount is typed: a percent, or the price quoted.
  const [modes, setModes] = useState<Record<Line, DiscountMode>>({ software: 'pct', services: 'pct', hardware: 'pct' });
  // On a phone the one-time lines stay folded until the deal has them.
  const [added, setAdded] = useState<{ ot?: boolean; hw?: boolean }>({});
  const add = (id: 'ot' | 'hw') => {
    setAdded((a) => ({ ...a, [id]: true }));
    requestAnimationFrame(() => document.getElementById(id)?.focus());
  };
  const d = deal.subscriptionDiscountPct;
  const acv = deal.subMode === 'acv';
  const listAnnual = acv ? deal.subscription : deal.subscription * 12;
  const listMonthly = acv ? deal.subscription / 12 : deal.subscription;
  const derived =
    deal.subscription > 0
      ? acv
        ? `${fmtMoney(listMonthly)} a month at list${d > 0 ? ` · ${fmtMoney(listMonthly * (1 - d / 100))} after ${fmtRatePct(d)} off` : ''}`
        : `${fmtMoney(listAnnual)} a year at list${d > 0 ? ` · ${fmtMoney(listAnnual * (1 - d / 100))} after ${fmtRatePct(d)} off` : ''}`
      : 'Per month or per year, whichever your quote says.';

  const otCost = costOf(plan, deal, ptd, 'oneTimeDiscountPct');
  const costText = (pct: number, cost: number) =>
    `${fmtRatePct(pct)} off, ${cost > 0 ? `costs you ${fmtMoney(cost)}` : 'costs you nothing'}`;
  const hw = sellsEquipment(plan);
  const hwAmount = deal.hardware ?? 0;
  const hwOff = deal.hardwareDiscountPct ?? 0;
  const hwCost = hw ? costOf(plan, deal, ptd, 'hardwareDiscountPct') : 0;
  // The one-time lines: Services (onboarding, setup, implementation,
  // training) and, when the rep sells it, Equipment (hardware, devices).
  // Without an Equipment line, every one-time charge goes in Services.
  const otName = 'Services';

  // A discount past the rep's own target: by how much, and what those
  // extra points cost them on this deal.
  type Key = 'subscriptionDiscountPct' | 'oneTimeDiscountPct' | 'hardwareDiscountPct';
  const over = (key: Key, line: Line) => {
    const v = deal[key] ?? 0;
    // The company's limit comes first: past it, the deal needs approval.
    const lim = plan.limits?.[line];
    const t = lim !== undefined && v > lim + 1e-9 ? lim : targets?.[line];
    const kind: 'limit' | 'target' = lim !== undefined && v > lim + 1e-9 ? 'limit' : 'target';
    if (t !== undefined && v > t + 1e-9) {
      const extra = Math.max(0, costOf(plan, deal, ptd, key) - costOf(plan, { ...deal, [key]: t }, ptd, key));
      return { kind, t, pts: Math.round((v - t) * 10) / 10, extra };
    }
    // Inside every ceiling of their own (or without one): against their habit.
    const u = usual?.[line];
    // A line given away as a reflex has its own read: its average is the ceiling.
    if (u === undefined || v <= 0 || isReflex(stats?.[line])) return null;
    const pts = Math.round((v - u) * 10) / 10;
    if (Math.abs(pts) < 1) return null;
    return { kind: 'usual' as const, t: u, pts, extra: costOf(plan, deal, ptd, key) - costOf(plan, { ...deal, [key]: u }, ptd, key) };
  };
  const targetHead = (line: Line) => {
    const t = targets?.[line];
    const lim = plan.limits?.[line];
    if (t === undefined && lim === undefined) {
      const u = usual?.[line];
      return u === undefined ? undefined : <span className="field-target">Your usual {fmtRatePct(u)}</span>;
    }
    // One label: whichever binds first. A limit at or under the target is
    // the real ceiling; above it, the target is.
    const showLimit = lim !== undefined && (t === undefined || lim <= t);
    return (
      <span className="field-target">
        {showLimit ? (lim === 0 ? 'No discount allowed' : `Limit ${fmtRatePct(lim as number)}`) : `Target ${fmtRatePct(t as number)}`}
      </span>
    );
  };
  type Over = { kind: 'limit' | 'target' | 'usual'; t: number; pts: number; extra: number };
  const overNote = (o: Over | null) => {
    if (!o) return null;
    if (o.kind === 'limit') {
      return (
        <span className="deal-over">
          {o.t === 0 ? 'Your company doesn’t allow a discount here' : `Past your company’s ${fmtRatePct(o.t)} limit`}: this one needs approval.
        </span>
      );
    }
    const pts = parseFloat(Math.abs(o.pts).toFixed(1));
    if (o.kind === 'usual' && o.pts < 0) {
      return (
        <span className="deal-under">
          {pts} {pts === 1 ? 'point' : 'points'} under your usual {fmtRatePct(o.t)}
          {o.extra <= -0.005 && (
            <>
              : you keep <span className="is-green">{fmtMoney(-o.extra)}</span> more than you usually do
            </>
          )}
          .
        </span>
      );
    }
    return (
      <span className="deal-over">
        {pts} {pts === 1 ? 'point' : 'points'} over your {o.kind === 'usual' ? `usual ${fmtRatePct(o.t)}` : `${fmtRatePct(o.t)} target`}
        {o.extra >= 0.005 && (
          <>
            : those points cost you <span className="is-red">{fmtMoney(o.extra)}</span>
          </>
        )}
        .
      </span>
    );
  };
  // A line the rep gives away as a habit: not "over your usual" (the usual is
  // free) but what it has added up to, what it costs, and what it buys.
  const REFLEX_THING: Record<Line, string> = { software: 'subscription', services: 'services', hardware: 'equipment' };
  const dollarsBought = (line: Line) => {
    const c = costPerDollar(plan, line);
    return c > 0 ? Math.round(1 / c) : null;
  };
  const reflexNote = (line: Line, key: Key, list: number) => {
    const st = stats?.[line];
    if (!isReflex(st) || !(list > 0)) return null;
    const v = deal[key] ?? 0;
    const free = costOf(plan, { ...deal, [key]: 100 }, ptd, key);
    if (v < 85) {
      const keep = free - costOf(plan, deal, ptd, key);
      if (keep < 1) return null;
      return (
        <span className="deal-under">
          This one keeps you <span className="is-green">{fmtMoney(Math.round(keep))}</span> compared with giving it away. {st.full} of your last {st.n} deals went free.
        </span>
      );
    }
    const buys = dollarsBought(line);
    const subBuys = dollarsBought('software');
    return (
      <>
        <span className="deal-stat">
          {st.full} of your last {st.n} deals gave {REFLEX_THING[line]} away: <span className="is-red">{fmtMoney(Math.round(st.cost))}</span> of commission in 90 days.
        </span>
        {line !== 'software' && buys && subBuys && buys > subBuys * 1.5 && (
          <span className="deal-fact">
            Your cheapest give: $1 of your commission buys the customer ${buys} of {REFLEX_THING[line]}, against ${subBuys} of subscription.
          </span>
        )}
      </>
    );
  };
  // What each setting costs, side by side, tap to set it: the whole curve, not the point.
  // Four stops at most, and the ones that are theirs (target, usual) always make it.
  const scale = (key: Key, line: Line, label: string, stops: number[] = [0, 50, 100], usualAt?: number) => {
    const targetAt = targets?.[line];
    const marks = [targetAt, usualAt].filter((x): x is number => x !== undefined);
    const plain = stops.filter((x) => !marks.some((m) => m !== x && Math.abs(m - x) < 2.5));
    const all = [...new Set([...plain, ...marks])].sort((x, y) => x - y);
    while (all.length > 4) {
      const drop = [...all].reverse().find((x) => x !== 0 && !marks.includes(x));
      if (drop === undefined) break;
      all.splice(all.indexOf(drop), 1);
    }
    const money = (c: number) => (c < 0.005 ? '$0' : c < 0.5 ? `−${fmtMoney(c)}` : `−${fmtMoney(Math.round(c))}`);
    return (
      <div className="cs" role="group" aria-label={`What ${label} costs at each discount`} style={{ '--n': all.length } as React.CSSProperties}>
        {all.map((pct) => {
          const c = costOf(plan, { ...deal, [key]: pct }, ptd, key);
          const on = Math.round(deal[key] ?? 0) === pct;
          const tag = pct === targetAt ? 'target' : pct === usualAt ? 'usual' : null;
          return (
            <button key={pct} type="button" className="cs-stop" aria-pressed={on} onClick={() => set(key, pct)}>
              <span>
                {pct}%{tag && <em>{tag}</em>}
              </span>
              <b className={on && c >= 0.005 ? 'is-red' : undefined}>{money(c)}</b>
            </button>
          );
        })}
      </div>
    );
  };
  // A thin track under the chips: the same discount, dragged rather than tapped.
  const lineSlider = (id: string, label: string, key: Key, value: number, cost: number) => (
    <DiscountSlider size="sm" bare id={id} label={label} value={value} onChange={(v) => set(key, v)} costsYou={cost} valueText={costText(value, cost)} />
  );
  const subOver = over('subscriptionDiscountPct', 'software');
  const otOver = over('oneTimeDiscountPct', 'services');
  const hwOver = over('hardwareDiscountPct', 'hardware');
  const subReflex = reflexNote('software', 'subscriptionDiscountPct', listAnnual);
  const otReflex = reflexNote('services', 'oneTimeDiscountPct', deal.oneTime);
  const hwReflex = reflexNote('hardware', 'hardwareDiscountPct', hwAmount);

  const units = (
    <div className="deal-units">
      <NumField id="units" label="Units" value={deal.units} min={1} integer stepper onChange={(n) => set('units', n)} />
    </div>
  );

  const head = compact ? (
    <div className="deal-top">
      <h2 id="deal-h" className="app-label">
        Deal
      </h2>
      <p className="deal-plan-line">
        {planSentence(plan)} ·{' '}
        <Link className="btn-text" href="/pay">
          How you’re paid
        </Link>
      </p>
    </div>
  ) : null;

  return (
    <section className={`deal${compact ? ' is-compact' : ''}`} aria-labelledby="deal-h">
      {head ?? (
      <>
      <p className="eyebrow">
        <span className="mark-dot" aria-hidden="true" />
        The deal builder
      </p>
      <h2 id="deal-h" className="deal-h">
        Edit the deal
      </h2>
      <p className="deal-plan">
        <b>
          {plan.role_name || 'Rep'} · {periodLabel(plan.period)}.
        </b>{' '}
        Change any input and the result card moves with it.
      </p>
      <ul className="chips" aria-label="How you’re paid">
        {planSentence(plan)
          .split(' · ')
          .map((part) => (
            <li key={part}>{part}</li>
          ))}
      </ul>
      </>
      )}

      {compact ? (
        // The workspace: each line is its amount and its discount, typed,
        // side by side. The card's slider follows whatever's typed here, and
        // dragging it fills these in, so there's one number either way.
        <div className="deal-rows">
          {onName && (
            <div className="deal-name">
              <label className="field-label" htmlFor="dealName">
                Deal name
              </label>
              <div className="field-box">
                <input
                  id="dealName"
                  className="field-input"
                  maxLength={80}
                  placeholder="Who is this for? Optional"
                  value={name ?? ''}
                  onChange={(e) => onName(e.target.value)}
                />
              </div>
              {nameFoot}
            </div>
          )}
          <div className={`deal-row${subOver && !(subOver.kind === 'usual' && subOver.pts < 0) ? ' is-over' : ''}`}>
            <NumField
              id="sub"
              label="Subscription"
              prefix="$"
              blankZero
              placeholder="0"
              suffix={acv ? 'per year' : 'per month'}
              value={deal.subscription}
              onChange={(n) => set('subscription', n)}
              head={
                <Segmented
                  label="Subscription is quoted"
                  value={deal.subMode}
                  options={[
                    ['mrr', 'per month'],
                    ['acv', 'per year'],
                  ]}
                  onChange={(v) => set('subMode', v)}
                />
              }
            />
            <DiscountField
              id="subPct"
              list={deal.subscription}
              pct={deal.subscriptionDiscountPct}
              onPct={(n) => set('subscriptionDiscountPct', n)}
              mode={modes.software}
              onMode={(m) => setModes((x) => ({ ...x, software: m }))}
              target={targetHead('software')}
            />
            {deal.subscription > 0 && scale('subscriptionDiscountPct', 'software', 'subscription', [0, 10, 20, 30], isReflex(stats?.software) ? undefined : usual?.software)}
            {deal.subscription > 0 && subSlider}
            {deal.subscription > 0 && (
              <div className="deal-slot is-sm">
              {subOver && <p className="field-note deal-row-note">{overNote(subOver)}</p>}
              {subReflex && <p className="field-note deal-row-note">{subReflex}</p>}
              </div>
            )}
          </div>
          <div className={`deal-row${otOver && !(otOver.kind === 'usual' && otOver.pts < 0) ? ' is-over' : ''}${!deal.oneTime && !added.ot ? ' is-tucked' : ''}`}>
            <NumField
              id="ot"
              label={otName}
              prefix="$"
              value={deal.oneTime}
              blankZero
              placeholder="0"
              onChange={(n) => set('oneTime', n)}
              head={<span className="field-hint">{hw ? 'One-time: onboarding, setup, implementation, training' : 'One-time charges: onboarding, setup, equipment'}</span>}
            />
            <DiscountField
              id="otPct"
              list={deal.oneTime}
              pct={deal.oneTimeDiscountPct}
              onPct={(n) => set('oneTimeDiscountPct', n)}
              mode={modes.services}
              onMode={(m) => setModes((x) => ({ ...x, services: m }))}
              target={targetHead('services')}
            />
            {deal.oneTime > 0 && scale('oneTimeDiscountPct', 'services', 'services')}
            {deal.oneTime > 0 && lineSlider('otD', 'Discount on services', 'oneTimeDiscountPct', deal.oneTimeDiscountPct, otCost)}
            {deal.oneTime > 0 && (
              <div className="deal-slot is-sm">
              {otOver && <p className="field-note deal-row-note">{overNote(otOver)}</p>}
              {otReflex && <p className="field-note deal-row-note">{otReflex}</p>}
              </div>
            )}
          </div>
          {hw && (
            <div className={`deal-row${hwOver && !(hwOver.kind === 'usual' && hwOver.pts < 0) ? ' is-over' : ''}${!hwAmount && !added.hw ? ' is-tucked' : ''}`}>
              <NumField
                id="hw"
                label="Equipment"
                prefix="$"
                value={hwAmount}
                blankZero
                placeholder="0"
                onChange={(n) => set('hardware', n)}
                head={<span className="field-hint">One-time: hardware, devices</span>}
              />
              <DiscountField
                id="hwPct"
                list={hwAmount}
                pct={hwOff}
                onPct={(n) => set('hardwareDiscountPct', n)}
                mode={modes.hardware}
                onMode={(m) => setModes((x) => ({ ...x, hardware: m }))}
                target={targetHead('hardware')}
              />
              {hwAmount > 0 && scale('hardwareDiscountPct', 'hardware', 'equipment')}
              {hwAmount > 0 && lineSlider('hwD', 'Discount on equipment', 'hardwareDiscountPct', hwOff, hwCost)}
              {hwAmount > 0 && (
                <div className="deal-slot is-lg">
                {hwOver && <p className="field-note deal-row-note">{overNote(hwOver)}</p>}
                {hwReflex && <p className="field-note deal-row-note">{hwReflex}</p>}
                </div>
              )}
            </div>
          )}
          {((!deal.oneTime && !added.ot) || (hw && !hwAmount && !added.hw)) && (
            <p className="deal-adds">
              {!deal.oneTime && !added.ot && (
                <button type="button" className="btn btn-secondary" onClick={() => add('ot')}>
                  + Add services
                </button>
              )}
              {hw && !hwAmount && !added.hw && (
                <button type="button" className="btn btn-secondary" onClick={() => add('hw')}>
                  + Add equipment
                </button>
              )}
            </p>
          )}
          {/* Units only change anything on a plan whose quota is units. */}
          {plan.quota_basis === 'units' && <div className="deal-row deal-row-units">{units}</div>}
        </div>
      ) : (
      <div className="deal-fields">
        <div className="deal-sub">
          <NumField
            id="sub"
            label="Subscription"
            prefix="$"
            blankZero
            placeholder="0"
            suffix={acv ? 'per year' : 'per month'}
            value={deal.subscription}
            onChange={(n) => set('subscription', n)}
            head={
              <Segmented
                label="Subscription is quoted"
                value={deal.subMode}
                options={[
                  ['mrr', 'per month'],
                  ['acv', 'per year'],
                ]}
                onChange={(v) => set('subMode', v)}
              />
            }
          />
          <p className="field-note">{derived}</p>
        </div>

        {hw ? (
          <div className="deal-col">
            {units}
            <div className="deal-hw">
              <NumField id="hw" label="Equipment" prefix="$" value={hwAmount} blankZero placeholder="0" onChange={(n) => set('hardware', n)} />
              <DiscountSlider
                size="sm"
                id="hwD"
                label="Discount on hardware"
                value={hwOff}
                onChange={(v) => set('hardwareDiscountPct', v)}
                costsYou={hwCost}
                valueText={costText(hwOff, hwCost)}
                disabled={hwAmount <= 0}
              />
              <p className="field-note">
                {hwCost > 0 ? (
                  <>
                    {fmtRatePct(hwOff)} off hardware costs you <span className="is-red">{fmtMoney(hwCost)}</span>.
                  </>
                ) : (
                  hardwareCopy(plan, deal, hwCost)
                )}
              </p>
            </div>
          </div>
        ) : (
          units
        )}

        <div className="deal-ot">
          <NumField id="ot" label={otName} prefix="$" value={deal.oneTime} blankZero placeholder="0" onChange={(n) => set('oneTime', n)} />
          <DiscountSlider
            size="sm"
            id="otD"
            label="Discount on services"
            value={deal.oneTimeDiscountPct}
            onChange={(v) => set('oneTimeDiscountPct', v)}
            costsYou={otCost}
            valueText={costText(deal.oneTimeDiscountPct, otCost)}
            disabled={deal.oneTime <= 0}
          />
          <p className="field-note">
            {otCost > 0 ? (
              <>
                {fmtRatePct(deal.oneTimeDiscountPct)} off services costs you{' '}
                <span className="is-red">{fmtMoney(otCost)}</span>.
              </>
            ) : (
              oneTimeCopy(plan, deal, otCost)
            )}
          </p>
        </div>
      </div>
      )}
      {footer}
    </section>
  );
}
