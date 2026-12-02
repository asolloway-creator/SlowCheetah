import { LOST_REASONS, periodLabel, quarterlyKickerSummary, type CompPlan, type PeriodToDate, type QuarterToDate } from '@/lib/calc';
import { coverage, winRate, type UnitHealth } from '@/lib/health';
import { fmtCredit, fmtMoney, fmtRev, revWord } from '@/lib/format';

const times = (n: number) => `${n >= 10 ? Math.round(n) : Math.round(n * 10) / 10}×`;

/**
 * How healthy what's open is, in one row: whether it can feed the number
 * this period and this quarter, what's going cold and the commission on it,
 * and how often the rep wins what gets decided. Detail for each decision
 * lives in its row of the table (the flags), so this only says how many.
 */
export default function HealthLine({
  plan,
  ptd,
  qtd,
  units,
  deals,
  lost,
  calendar,
}: {
  plan: CompPlan;
  ptd: PeriodToDate;
  qtd: QuarterToDate | null;
  units: UnitHealth[];
  deals: { created_at: string; kind?: 'deal' | 'upsell' }[];
  lost: { closedAt: string; reason: string | null }[];
  calendar: { today: string; quarterDaysLeft: number };
}) {
  const wins = winRate(deals, lost, calendar.today);
  if (!units.length && wins.won + wins.lost === 0) return null;

  const name = periodLabel(plan.period).split(' ')[0];
  const thisPeriod = units.filter((u) => u.unit.forecast !== 'next');
  const openNow = thisPeriod.reduce((n, u) => n + u.credit, 0);
  const toGo = Math.max(0, plan.quota - ptd.creditBooked);
  const cover = coverage(openNow, toGo);
  const k = plan.quarterly_kicker && qtd ? quarterlyKickerSummary(plan, qtd) : null;
  const [ty, tm] = calendar.today.split('-').map(Number);
  const quarterEnd = new Date(Date.UTC(ty, Math.floor((tm - 1) / 3) * 3 + 3, 1)).toISOString().slice(0, 10);
  const openQuarter = units.filter((u) => !u.unit.closeDate || u.unit.closeDate < quarterEnd).reduce((n, u) => n + u.arr, 0);
  const coverQ = k && k.nextTier ? coverage(openQuarter, k.toNextTierArr) : null;
  const cold = units.filter((u) => u.flags.length > 0);
  const coldPay = cold.reduce((n, u) => n + u.pay, 0);
  const reason = wins.topReason ? LOST_REASONS.find((r) => r.key === wins.topReason)?.label.toLowerCase() : null;
  const tone = (c: number) => (c >= 3 ? ' is-green' : c < 1 ? ' is-red' : '');

  return (
    <dl className="hl" aria-label="Pipeline health">
      <div className="hl-item">
        <dt>Coverage, {name}</dt>
        <dd className={cover === null ? 'is-green' : tone(cover)}>{cover === null ? 'Quota reached' : times(cover)}</dd>
        <p>{cover === null ? `${fmtCredit(plan, openNow)} open, all of it past quota` : `${fmtCredit(plan, openNow)} open for ${fmtCredit(plan, toGo)} to go`}</p>
      </div>
      {k && (
        <div className="hl-item">
          <dt>Coverage, Quarterly Bonus</dt>
          <dd className={coverQ === null ? 'is-green' : tone(coverQ)}>{coverQ === null ? (k.tier ? 'Locked in' : 'Reached') : times(coverQ)}</dd>
          <p>
            {fmtRev(plan, openQuarter)} new {revWord(plan)} open
            {coverQ !== null && ` for ${fmtRev(plan, k.toNextTierArr)} to go`}
          </p>
        </div>
      )}
      <div className="hl-item">
        <dt>Going cold</dt>
        <dd className={cold.length ? 'is-red' : 'is-green'}>{cold.length ? `${cold.length} of ${units.length}` : 'None'}</dd>
        <p>{cold.length ? `${fmtMoney(coldPay)} in commission on ${cold.length === 1 ? 'it' : 'them'}` : 'Every decision has a date and a recent touch'}</p>
      </div>
      <div className="hl-item">
        <dt>Win rate, 90 days</dt>
        <dd className={wins.rate === null ? 'is-muted' : ''}>{wins.rate === null ? 'Too early' : `${Math.round(wins.rate * 100)}%`}</dd>
        <p>{wins.rate === null ? 'Shows once three are decided' : `${wins.won} won, ${wins.lost} lost${reason ? `, mostly ${reason}` : ''}`}</p>
      </div>
    </dl>
  );
}
