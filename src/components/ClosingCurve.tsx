'use client';

import type { CSSProperties } from 'react';
import type { CompPlan } from '@/lib/calc';
import { fmtCredit } from '@/lib/format';
import { curveOf, type PeriodBar } from '@/lib/history';
import { daysBetween } from '@/lib/rollover';

const vars = (o: Record<string, string>) => o as CSSProperties;

/** 'YYYY-MM-DD' as "Nov 20". */
function dayName(ymd: string): string {
  const [y, m, d] = ymd.split('-').map(Number);
  return new Date(y, m - 1, d).toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
}

/**
 * How the period was closed, day by day: cumulative booked against its goal,
 * a step up with each deal, and the period before it behind in gray, so pace
 * reads at a glance. The line and its goal are drawn; the words (goal, where
 * it ended, the dates) are HTML, so they stay readable at any width.
 */
export default function ClosingCurve({
  plan,
  bar,
  prev,
  timeZone,
  today,
}: {
  plan: CompPlan;
  bar: PeriodBar;
  /** The period before, for its pace. */
  prev: PeriodBar | null;
  timeZone: string;
  today: string;
}) {
  const cur = curveOf(bar, timeZone);
  const old = prev && prev.count > 0 ? curveOf(prev, timeZone) : null;
  const goal = bar.goal;
  const top = Math.max(goal, bar.credit, ...bar.marks.map((m) => m * goal), old ? old.points.at(-1)?.at ?? 0 : 0) * 1.12;
  const x = (day: number) => Math.min(100, (day / cur.days) * 100);
  const y = (v: number) => 100 - (v / top) * 100;
  // The current period's line stops at today; a finished one runs its length.
  const endDay = bar.current ? Math.min(cur.days, daysBetween(bar.start, today) + 1) : cur.days;

  const step = (points: { day: number; at: number }[], before: number, last: number, limit: number) => {
    let d = `M0,${y(before)}`;
    let at = before;
    for (const p of points) {
      if (p.day > limit) break;
      d += ` L${x(p.day)},${y(at)} L${x(p.day)},${y(p.at)}`;
      at = p.at;
    }
    return `${d} L${x(last)},${y(at)}`;
  };
  const line = step(cur.points, bar.before, endDay, cur.days);
  const ghost = old ? step(old.points, prev!.before, Math.min(old.days, cur.days), cur.days) : null;
  const short = Math.max(0, goal - bar.credit);
  const lastDay = new Date(Date.parse(bar.end) - 86400000).toISOString().slice(0, 10);

  const summary = cur.crossedOn ? `Crossed goal on ${dayName(cur.crossedOn)}` : bar.count === 0 && bar.before === 0 ? 'Nothing booked yet' : `${fmtCredit(plan, short)} short of goal`;
  const alt = `${bar.name}: ${summary}. ${bar.count} ${bar.count === 1 ? 'deal' : 'deals'}, ${fmtCredit(plan, bar.credit)} of a ${fmtCredit(plan, goal)} goal.`;

  return (
    <div className="cc">
      <div className="cc-head">
        <span className={`cc-sum${cur.crossedOn ? ' is-green' : ''}`}>{summary}</span>
        {old && <span className="cc-key"><i aria-hidden="true" />{prev!.name}&rsquo;s pace</span>}
      </div>
      <div className="cc-plot" role="img" aria-label={alt}>
        <svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true" focusable="false">
          <line x1="0" y1="100" x2="100" y2="100" className="cc-base" />
          {bar.marks.map((m) => (
            <line key={m} x1="0" x2="100" y1={y(m * goal)} y2={y(m * goal)} className="cc-markline" />
          ))}
          <line x1="0" x2="100" y1={y(goal)} y2={y(goal)} className="cc-goalline" />
          {ghost && <path d={ghost} className="cc-ghost" />}
          <path d={line} className="cc-line" />
        </svg>
        <span className="cc-goal" style={vars({ '--y': `${y(goal)}%` })}>Goal {fmtCredit(plan, goal)}</span>
        {cur.points.map((p) => (
          <span key={`${p.ymd}-${p.at}`} className="cc-dot" style={vars({ '--x': `${x(p.day)}%`, '--y': `${y(p.at)}%` })} title={`${p.name || 'Deal'} · ${dayName(p.ymd)} · ${fmtCredit(plan, p.credit)}`} />
        ))}
      </div>
      <div className="cc-axis">
        <span>{dayName(bar.start)}</span>
        <span>{dayName(lastDay)}</span>
      </div>
    </div>
  );
}
