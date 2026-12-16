import { quarterlyKickerSummary, type CompPlan, type PeriodToDate, type QuarterToDate } from '@/lib/calc';
import { closeWith, dealsOf, type CloseLine, type CloseUnit } from '@/lib/closeout';
import { fmt, fmtCredit, fmtRev, revWord } from '@/lib/format';
import { coverage, type UnitHealth, type WinRate } from '@/lib/health';

/**
 * The words and numbers under the forecast: where to look and what to do,
 * each as a figure the rep can act on and one plain sentence. Pure; the
 * page only lays them out.
 */

/** At least what the period pays less if one of the decisions that carries quota is lost. */
export function costOfLosing(plan: CompPlan, ptd: PeriodToDate, qtd: QuarterToDate | null, line: CloseLine, must: CloseUnit[]): number {
  if (!must.length) return 0;
  return Math.min(
    ...must.map((u) => Math.max(0, line.commission - closeWith(plan, ptd, qtd, dealsOf(line.units.filter((x) => x !== u))).commission)),
  );
}

/** Whole dollars: the forecast is a read on the month, the cents are in the table. */
export const usd = (n: number) => fmt(Math.round(n));

export type Move = { key: string; tone: 'red' | 'green' | 'plain' | 'muted'; lead: string; text: string };

const list = (names: string[]) => (names.length <= 1 ? (names[0] ?? '') : `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`);

export function moves(c: {
  plan: CompPlan;
  name: string;
  early: boolean;
  toGo: number;
  perWeek: number;
  carriedCount: number;
  commit: CloseLine;
  stretch: CloseLine;
  all: CloseLine;
  must: CloseUnit[];
  cushion: number;
  loseCost: number;
  health: UnitHealth[];
  uncalled: number;
}): Move[] {
  const { plan, name } = c;
  const out: Move[] = [];

  // The direction: what the period needs, or what it can't do without.
  if (c.early) {
    out.push(
      c.toGo > 0
        ? {
            key: 'direction',
            tone: 'plain',
            lead: fmtCredit(plan, c.toGo),
            text: `to reach quota this ${plan.period}, about ${fmtCredit(plan, Math.round(c.perWeek))} a week. ${
              c.all.credit > plan.quota - c.toGo
                ? c.all.hits
                  ? `Everything you carry would get you there, ${fmtCredit(plan, c.all.credit - plan.quota)} over.`
                  : `Everything you carry adds ${fmtCredit(plan, c.all.credit - (plan.quota - c.toGo))} to it.`
                : 'You’re not carrying anything yet, so it all starts from new deals.'
            }`,
          }
        : { key: 'direction', tone: 'green', lead: 'Quota reached', text: `this ${plan.period}. What you close from here is upside.` },
    );
  } else if (c.all.hits) {
    const names = c.must.map((u) => u.label || 'an unnamed quote');
    out.push(
      c.must.length
        ? {
            key: 'direction',
            tone: 'plain',
            lead: list(names),
            text: `${c.must.length === 1 ? 'carries' : 'carry'} quota. Lose ${c.must.length === 1 ? 'it' : 'one'} and ${name} ${c.loseCost >= 1 ? `pays at least ${usd(c.loseCost)} less and ` : ''}misses quota. Everything else is cushion: ${fmtCredit(plan, c.cushion)} over if it all closes.`,
          }
        : { key: 'direction', tone: 'green', lead: 'No single deal makes or breaks quota', text: `If everything closes you finish ${fmtCredit(plan, c.cushion)} over.` },
    );
  } else {
    out.push({
      key: 'direction',
      tone: 'red',
      lead: `${fmtCredit(plan, c.all.gap)} short`,
      text: `of quota even if everything closes.${c.all.crossingWorth !== null && c.all.crossingWorth >= 1 ? ` Reaching it would add about ${usd(c.all.crossingWorth)} to ${name}.` : ''}`,
    });
  }

  // How far Stretch stops from the accelerator, when everything would clear it.
  if (!c.early && c.all.hits && !c.stretch.hits && c.stretch.crossingWorth !== null && c.stretch.crossingWorth >= 1) {
    out.push({
      key: 'crossing',
      tone: 'green',
      lead: usd(c.stretch.crossingWorth),
      text: `more for ${name} if you get past quota. With Stretch you’re ${fmtCredit(plan, c.stretch.gap)} short of it.`,
    });
  }

  const cold = c.health.filter((h) => h.flags.length > 0);
  if (cold.length) {
    out.push({
      key: 'cold',
      tone: 'red',
      lead: usd(cold.reduce((n, h) => n + h.pay, 0)),
      text: `of commission sits on ${cold.length === 1 ? '1 deal' : `${cold.length} of ${c.health.length} deals`} going cold. They’re flagged below.`,
    });
  }

  if (c.all.lost >= 0.005) {
    out.push({
      key: 'discounts',
      tone: 'red',
      lead: usd(c.all.lost),
      text: `of commission goes to discounts if everything open closes${c.all.givenAway >= 1 ? `. Prospects save ${usd(c.all.givenAway)} the first year` : ''}.`,
    });
  }

  if (c.uncalled > 0) {
    out.push({
      key: 'uncalled',
      tone: 'muted',
      lead: c.uncalled === 1 ? '1 deal' : `${c.uncalled} deals`,
      text: `with no call yet count only in Everything. Call ${c.uncalled === 1 ? 'it' : 'them'} Commit, Stretch or Next and the numbers above sharpen.`,
    });
  }
  return out;
}

/** What it takes for the open pipeline to reach quota, set against how the rep has been winning. */
export type Need =
  | { kind: 'reached' }
  | { kind: 'empty'; toGo: number }
  | { kind: 'short'; open: number; toGo: number }
  | { kind: 'share'; pct: number; open: number; toGo: number; rate: number | null; topReason: string | null };

export function pipeNeed(open: number, toGo: number, wins: WinRate): Need {
  if (!(toGo > 0)) return { kind: 'reached' };
  if (!(open > 0)) return { kind: 'empty', toGo };
  if (open < toGo) return { kind: 'short', open, toGo };
  return { kind: 'share', pct: Math.round((toGo / open) * 100), open, toGo, rate: wins.rate === null ? null : Math.round(wins.rate * 100), topReason: wins.lost > 0 ? wins.topReason : null };
}

/**
 * The Quarterly Bonus, said only as far as it matters: locked in, within
 * reach of the next tier on what's open, or a quiet line when it isn't.
 */
export function kickerLine(plan: CompPlan, qtd: QuarterToDate | null, units: UnitHealth[], today: string): { tone: 'green' | 'plain' | 'muted'; text: string } | null {
  if (!plan.quarterly_kicker || !qtd) return null;
  const k = quarterlyKickerSummary(plan, qtd);
  if (!k) return null;
  if (!k.nextTier) return { tone: 'green', text: k.tier ? 'Quarterly Bonus: top tier locked in.' : 'Quarterly Bonus: reached.' };
  const [ty, tm] = today.split('-').map(Number);
  const quarterEnd = new Date(Date.UTC(ty, Math.floor((tm - 1) / 3) * 3 + 3, 1)).toISOString().slice(0, 10);
  const open = units.filter((u) => !u.unit.closeDate || u.unit.closeDate < quarterEnd).reduce((n, u) => n + u.arr, 0);
  const cover = coverage(open, k.toNextTierArr);
  const need = `${fmtRev(plan, k.toNextTierArr)} more new ${revWord(plan)} reaches the next Quarterly Bonus tier`;
  if (cover === null) return { tone: 'green', text: k.tier ? 'Quarterly Bonus: next tier reached.' : 'Quarterly Bonus: reached.' };
  return cover >= 1
    ? { tone: 'plain', text: `${need}. You have ${fmtRev(plan, open)} open this quarter.` }
    : { tone: 'muted', text: `${need}. Only ${fmtRev(plan, open)} is open this quarter, so it’s out of reach on what you have now.` };
}
