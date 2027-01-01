'use client';

import { useId, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import { sellsEquipment, type CompPlan, type DealAccount, type Opening } from '@/lib/calc';
import type { DealRow } from '@/lib/queries';
import { fmtCredit, fmtDate, fmtMoney, revWord } from '@/lib/format';
import { buildPeriods, buildQuarters, type GoalRow, type PeriodBar, quarterBonusIn } from '@/lib/history';
import { dayInZone } from '@/lib/rollover';
import { offByLine, periodTotals, LINES, lostNow, earnedNow, type Line, type Targets } from '@/components/discounts';
import AddBooked, { type BookedInput } from '@/components/AddBooked';
import DiscountReport from '@/components/DiscountReport';
import MonthsChart, { type Lens } from '@/components/MonthsChart';

const fmtDay = (iso: string, timeZone: string) => {
  const [y, m, d] = dayInZone(iso, timeZone).split('-').map(Number);
  return new Date(y, m - 1, d).toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
};

/**
 * What the rep closed, period by period, against the goal each had. The
 * months in one chart (every one in view), the period picked below it as a
 * its numbers and deals, and a lens switch for the same months read as
 * discounts: what they left on the table, by line, against the rep's targets.
 * Deals can still be changed, unbooked or deleted from their rows, and
 * revenue booked without a quote added.
 */
export default function ClosedWon({
  plan,
  deals,
  goals,
  saved,
  timeZone,
  calendar,
  accounts = [],
  targets = {},
  onTarget,
  initialLens = 'attainment',
  initialAdd = false,
  onDelete,
  onEdit,
  onUnbook,
  onAddBooked,
}: {
  plan: CompPlan;
  deals: DealRow[];
  /** The goal each period was set against. */
  goals: GoalRow[];
  /** The rep's saved starting point, whichever period it was entered for. */
  saved: Opening | null;
  timeZone: string;
  calendar: { today: string; periodStart: string; lastStart: string };
  accounts?: DealAccount[];
  targets?: Targets;
  onTarget?: (line: Line, pct: number | null) => Promise<{ error?: string }>;
  initialLens?: Lens;
  /** Open the add-booked form on arrival (the link from the deal desk). */
  initialAdd?: boolean;
  onDelete: (id: string) => Promise<{ error?: string }>;
  onEdit?: (d: DealRow) => void;
  onUnbook?: (d: DealRow) => Promise<{ error?: string }>;
  onAddBooked?: (i: BookedInput) => Promise<{ error?: string }>;
}) {
  const periods = buildPeriods(plan, deals, goals, saved, timeZone, calendar.today);
  const now = periods.find((p) => p.current) ?? periods[periods.length - 1];
  // The current period once it has a deal. Before then, in its first week (or
  // while it has nothing at all), the last one with deals to read instead.
  const early = Date.parse(calendar.today) - Date.parse(calendar.periodStart) < 7 * 86400000;
  const closed = [...periods].reverse().find((p) => p.count > 0);
  const opening =
    now.count > 0 || (!early && now.before > 0) ? now : (closed ?? [...periods].reverse().find((p) => p.before > 0) ?? now);
  const [picked, setPicked] = useState<string | null>(null);
  const [lens, setLens] = useState<Lens>(initialLens);
  const [adding, setAdding] = useState(initialAdd);
  const key = picked && periods.some((p) => p.key === picked) ? picked : opening.key;
  const at = periods.findIndex((p) => p.key === key);
  const bar = periods[at];
  const prev = at > 0 ? periods[at - 1] : null;
  const noun = plan.period === 'quarter' ? 'quarter' : 'month';
  const quarters = buildQuarters(plan, periods, saved);

  return (
    <section className="cw" aria-labelledby="cw-h">
      <header className="cw-head">
        <h2 id="cw-h" className="cd-h">
          {lens === 'attainment' ? `Booked against your goal, by ${noun}` : `What your discounts left on the table, by ${noun}`}
        </h2>
        {onAddBooked && (
          <button type="button" className="btn btn-secondary cw-add" aria-expanded={adding} onClick={() => setAdding((a) => !a)}>
            Add booked {revWord(plan)}
          </button>
        )}
        <span className="seg" role="group" aria-label="Read the months as">
          <button type="button" aria-pressed={lens === 'attainment'} onClick={() => setLens('attainment')}>
            Attainment
          </button>
          <button type="button" aria-pressed={lens === 'discounts'} onClick={() => setLens('discounts')}>
            Discounts
          </button>
        </span>
      </header>
      {onAddBooked && <AddBooked plan={plan} accounts={accounts} calendar={calendar} onAdd={onAddBooked} open={adding} onOpenChange={setAdding} />}
      <div className="cw-body" style={{ '--n': String(periods.length) } as CSSProperties}>
        <div className="cw-chart">
          <MonthsChart plan={plan} periods={periods} selected={key} onSelect={setPicked} lens={lens} quarters={quarters} />
        </div>
        <div className="cw-detail">
          <Stats plan={plan} bar={bar} lens={lens} bonus={quarterBonusIn(quarters, periods, at)} />
          {lens === 'discounts' && bar.count > 0 && (
            <DiscountReport
              plan={plan}
              deals={bar.rows}
              noun={noun}
              targets={targets}
              onTarget={onTarget}
              lift={bar.lift}
              last={prev && prev.count > 0 ? { label: prev.name.split(' ')[0], totals: periodTotals(prev.plan, prev.rows, prev.lift) } : null}
            />
          )}
        </div>
      </div>
      <div className="cw-list">
        <DealRows plan={plan} bar={bar} timeZone={timeZone} targets={targets} onDelete={onDelete} onEdit={onEdit} onUnbook={onUnbook} />
      </div>
    </section>
  );
}

/** The period in four numbers: what was booked, against the goal, what it earned and what its discounts cost. (The Discounts lens has its own, in the report below it.) */
function Stats({ plan, bar, lens, bonus }: { plan: CompPlan; bar: PeriodBar; lens: Lens; bonus: { label: string; amount: number } | null }) {
  const empty = bar.count === 0 && bar.before === 0;
  const over = bar.credit - bar.goal;
  return (
    <div className="cw-stats">
      <h3 className="cw-name">
        {bar.name}
        <span className="app-count">{bar.count}</span>
        {bar.current && <span className="cw-now">in progress</span>}
      </h3>
      {lens === 'attainment' && (
      <dl className="cw-nums">
        <div className="is-lead">
          <dt>Booked</dt>
          <dd>{empty ? 'None yet' : fmtCredit(plan, bar.credit)}</dd>
          <p>{empty ? `Nothing closed this ${plan.period} yet` : `of a ${fmtCredit(plan, bar.goal)} goal`}</p>
        </div>
        <div>
          <dt>Of goal</dt>
          <dd className={bar.attainment >= 1 ? 'is-green' : undefined}>{empty ? '0%' : `${(bar.attainment * 100).toFixed(1)}%`}</dd>
          <p>{empty ? ' ' : over >= 0 ? `${fmtCredit(plan, over)} over` : `${fmtCredit(plan, -over)} short`}</p>
        </div>
        <div>
          <dt>Earned</dt>
          <dd className="is-green">{fmtMoney(bar.earned)}</dd>
          <p>{bar.lift > 1 ? 'Every deal at the accelerated rate' : 'At the rate it paid'}</p>
        </div>
        <div>
          <dt>Left on the table</dt>
          <dd className={bar.lost >= 0.005 ? 'is-red' : undefined}>{fmtMoney(bar.lost)}</dd>
          <p>{bar.avgOff > 0 ? `${bar.avgOff.toFixed(0)}% average discount` : 'Full price'}</p>
        </div>
      </dl>
      )}
      {lens === 'attainment' && bonus && (
        <dl className="cw-total">
          <div>
            <dt>{bonus.label} Quarterly Bonus</dt>
            <dd>{fmtMoney(bonus.amount)}</dd>
          </div>
          <div>
            <dt>Total with bonus</dt>
            <dd className="is-green">{fmtMoney(bar.earned + bonus.amount)}</dd>
          </div>
        </dl>
      )}
      {lens === 'attainment' && !empty && bar.accelGap !== null && bar.crossingWorth >= 1 && (
        <p className="cw-gap">
          <b>{bar.current ? `${fmtCredit(plan, bar.accelGap)} from your accelerator.` : `You finished ${fmtCredit(plan, bar.accelGap)} short of your accelerator.`}</b>{' '}
          {bar.current ? 'Crossing it would add' : 'Crossing it would have added'} about <b>{fmtMoney(bar.crossingWorth)}</b> on {bar.current ? 'what you’ve booked so far' : bar.name}.
        </p>
      )}
    </div>
  );
}

/**
 * The period's deals, each with its share of the goal as a bar: what it
 * booked, how deep it was discounted, what it earned and what the discount
 * cost. Also where a deal is changed, unbooked or deleted.
 */
function DealRows({
  plan,
  bar,
  timeZone,
  targets,
  onDelete,
  onEdit,
  onUnbook,
}: {
  plan: CompPlan;
  bar: PeriodBar;
  timeZone: string;
  targets: Targets;
  onDelete: (id: string) => Promise<{ error?: string }>;
  onEdit?: (d: DealRow) => void;
  onUnbook?: (d: DealRow) => Promise<{ error?: string }>;
}) {
  const [busy, setBusy] = useState<{ id: string; act: 'unbook' | 'delete' } | null>(null);
  const [error, setError] = useState<string | null>(null);
  if (bar.rows.length === 0) {
    return bar.before > 0 ? (
      <p className="cw-empty">{fmtCredit(plan, bar.before)} of this {plan.period} was booked before IOI, so there are no deals to list here.</p>
    ) : (
      <p className="cw-empty">
        Nothing closed in {bar.name} yet. Book a deal when it closes and it lands here.
      </p>
    );
  }
  const rows = [...bar.rows].sort((a, b) => b.created_at.localeCompare(a.created_at));
  const biggest = Math.max(...rows.map((d) => d.quota_credit), 1);

  async function run(id: string, act: 'unbook' | 'delete', go: () => Promise<{ error?: string }>) {
    setBusy({ id, act });
    setError(null);
    let res: { error?: string };
    try {
      res = await go();
    } catch {
      res = { error: 'Could not reach the server. Check your connection and try again.' };
    }
    setBusy(null);
    if (res.error) setError(res.error);
  }

  const lines: Line[] = ['software', 'services', ...(sellsEquipment(plan) ? (['hardware'] as Line[]) : [])];
  const word: Record<Line, string> = { software: 'Subscription', services: 'Services', hardware: 'Equipment' };
  const sum = periodTotals(bar.plan, bar.rows, bar.lift);
  const earnedTotal = rows.reduce((n, d) => n + earnedNow(bar.plan, d, bar.lift), 0);
  const lostTotal = sum.lost;
  const anyTarget = lines.some((l) => targets[l] !== undefined);

  return (
    <div className="cw-rows">
      <h3 className="cw-sub">Deals closed in {bar.name}</h3>
      <div className="cw-scroll">
        <table className="cw-table">
          <thead>
            <tr className="cw-grp">
              <th colSpan={2} scope="colgroup" aria-label="The deal" />
              <th colSpan={lines.length} scope="colgroup" className="cw-grp-h">
                Discount given · commission it cost
              </th>
              <th colSpan={3} scope="colgroup" aria-label="What it came to" />
            </tr>
            <tr>
              <th scope="col">Deal</th>
              <th scope="col">Booked</th>
              {lines.map((l) => (
                <th key={l} scope="col" className="cw-num">
                  {word[l]}
                </th>
              ))}
              <th scope="col" className="cw-num">
                Left on the table
              </th>
              <th scope="col" className="cw-num">
                Earned
              </th>
              <th scope="col">
                <span className="sr-only">Actions</span>
              </th>
            </tr>
          </thead>
          <tbody>
            {rows.map((d) => {
              const share = d.quota_credit / Math.max(bar.goal, 1);
              const name = d.name || `Deal from ${fmtDate(d.created_at)}`;
              const off = offByLine(plan, d);
              const lostBy = lostNow(bar.plan, d, bar.lift);
              const lost = LINES.reduce((n, l) => n + lostBy[l], 0);
              return (
                <tr key={d.id}>
                  <th scope="row" className="cw-r-name">
                    {d.name || <span className="is-dim">Unnamed</span>}
                    {d.kind === 'upsell' && <span className="t-kind">Upsell</span>}
                    <span className="cw-r-date">{fmtDay(d.created_at, timeZone)}</span>
                  </th>
                  <td data-label="Booked" className="cw-r-size">
                    <span className="cw-bar" aria-hidden="true">
                      <span style={{ width: `${Math.max(2, (d.quota_credit / biggest) * 100)}%` }} />
                    </span>
                    <span className="cw-r-num">
                      {fmtCredit(plan, d.quota_credit)} <em>{(share * 100).toFixed(1)}% of goal</em>
                    </span>
                  </td>
                  {d.kind === 'upsell' ? (
                    <td colSpan={lines.length} data-label="Discount" className="cw-none">
                      <span className="is-dim">No quote, so no discount to measure</span>
                    </td>
                  ) : (
                    lines.map((l) => {
                      const o = off[l];
                      if (!(o.list > 0)) {
                        return (
                          <td key={l} data-label={word[l]} className="cw-num cw-none">
                            <span className="is-dim">None sold</span>
                          </td>
                        );
                      }
                      const pct = (o.off / o.list) * 100;
                      const over = targets[l] !== undefined && pct > (targets[l] as number) + 0.05;
                      return (
                        <td key={l} data-label={word[l]} className="cw-num">
                          <span className={`cw-pct${over ? ' is-over' : ''}`} title={over ? `Over your ${targets[l]}% ceiling` : undefined}>
                            {Math.round(pct)}% off
                          </span>
                          <em className={lostBy[l] >= 0.005 ? 'is-red' : undefined}>{lostBy[l] >= 0.005 ? `−${fmtMoney(lostBy[l])}` : '$0'}</em>
                        </td>
                      );
                    })
                  )}
                  <td data-label="Left on the table" className="cw-num cw-lost">
                    <b className={lost >= 0.005 ? 'is-red' : undefined}>{lost >= 0.005 ? `−${fmtMoney(lost)}` : '$0'}</b>
                  </td>
                  <td data-label="Earned" className="cw-num cw-r-earned">
                    {fmtMoney(earnedNow(bar.plan, d, bar.lift))}
                  </td>
                  <td className="cw-act">
                    <RowMenu name={name}>
                      {onEdit && (
                        <button type="button" className="cw-item" aria-label={`Change ${name}`} onClick={() => onEdit(d)}>
                          Edit
                        </button>
                      )}
                      {onUnbook && (
                        <button
                          type="button"
                          className="cw-item"
                          aria-label={`Unbook ${name}: back to your open quotes`}
                          disabled={busy?.id === d.id}
                          onClick={() => void run(d.id, 'unbook', () => onUnbook(d))}
                        >
                          {busy?.id === d.id && busy.act === 'unbook' ? 'Unbooking…' : 'Unbook'}
                          <span>Back to your open quotes</span>
                        </button>
                      )}
                      <button type="button" className="cw-item is-delete" aria-label={`Delete ${name}`} disabled={busy?.id === d.id} onClick={() => void run(d.id, 'delete', () => onDelete(d.id))}>
                        {busy?.id === d.id && busy.act === 'delete' ? 'Deleting…' : 'Delete'}
                        <span>Removes it for good</span>
                      </button>
                    </RowMenu>
                  </td>
                </tr>
              );
            })}
          </tbody>
          <tfoot>
            <tr>
              <th scope="row">{bar.name} total</th>
              <td data-label="Booked" className="cw-r-size">
                <span className="cw-r-num">{fmtCredit(plan, rows.reduce((n, d) => n + d.quota_credit, 0))}</span>
              </td>
              {lines.map((l) => {
                const t = sum.lines[l];
                return (
                  <td key={l} data-label={word[l]} className="cw-num">
                    {t ? (
                      <>
                        <span className="cw-pct">{Math.round(t.avg)}% avg</span>
                        <em className={t.cost >= 0.005 ? 'is-red' : undefined}>{t.cost >= 0.005 ? `−${fmtMoney(t.cost)}` : '$0'}</em>
                      </>
                    ) : (
                      <span className="is-dim">None sold</span>
                    )}
                  </td>
                );
              })}
              <td data-label="Left on the table" className="cw-num cw-lost">
                <b className={lostTotal >= 0.005 ? 'is-red' : undefined}>{lostTotal >= 0.005 ? `−${fmtMoney(lostTotal)}` : '$0'}</b>
              </td>
              <td data-label="Earned" className="cw-num cw-r-earned">
                {fmtMoney(earnedTotal)}
              </td>
              <td />
            </tr>
          </tfoot>
        </table>
      </div>
      {!anyTarget && lostTotal >= 0.005 && (
        <p className="cw-hint">Set a discount ceiling for each line under the Discounts view and any deal that breaks it is flagged here.</p>
      )}
      {error && (
        <p className="history-error" role="alert">
          {error}
        </p>
      )}
    </div>
  );
}

/** A booked deal's actions, behind one button. A native popover, so Escape and
 *  a click elsewhere close it, and the scrolling table can't clip it. */
function RowMenu({ name, children }: { name: string; children: ReactNode }) {
  const id = useId();
  const button = useRef<HTMLButtonElement>(null);
  return (
    <>
      <button ref={button} type="button" className="cw-more" popoverTarget={id} aria-label={`Actions for ${name}`}>
        <span aria-hidden="true">&middot;&middot;&middot;</span>
      </button>
      <div
        id={id}
        popover="auto"
        className="cw-menu"
        onBeforeToggle={(e) => {
          const at = button.current?.getBoundingClientRect();
          if (e.newState !== 'open' || !at) return;
          const menu = e.currentTarget;
          // Under the button, or over it near the bottom of the screen.
          const up = window.innerHeight - at.bottom < 190;
          menu.style.right = `${Math.max(8, window.innerWidth - at.right)}px`;
          menu.style.top = up ? 'auto' : `${at.bottom + 6}px`;
          menu.style.bottom = up ? `${window.innerHeight - at.top + 6}px` : 'auto';
        }}
      >
        {children}
      </div>
    </>
  );
}
