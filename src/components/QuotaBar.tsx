import type { CSSProperties } from 'react';

/** What a stretch of the bar is: what's booked, the deal in question, or a
 *  call (Commit, Stretch) or no call yet on the open decisions. */
export type BarTone = 'booked' | 'deal' | 'commit' | 'stretch' | 'open' | 'ghost';

export type BarSeg = { from: number; to: number; tone: BarTone };

const pct = (f: number) => `${(f * 100).toFixed(3)}%`;
const vars = (o: Record<string, string>) => o as CSSProperties;

/**
 * Quota as a bar. 0 to `domain` (a fraction of quota: 1 is 100%), segments
 * laid end to end, a post at 100% and a faint tick at each accelerator step
 * above it. Plain HTML; the only inline styles are these geometry values. The
 * words for it are in `label`, so it reads aloud the same as it reads by eye.
 */
export default function QuotaBar({
  segs,
  domain,
  marks = [],
  label,
  size = 'md',
}: {
  segs: BarSeg[];
  domain: number;
  /** Accelerator steps above quota, as fractions of it. */
  marks?: number[];
  label: string;
  size?: 'sm' | 'md';
}) {
  return (
    <span className={`qb is-${size}`} role="img" aria-label={label}>
      <span className="qb-clip">
        {segs
          .filter((s) => s.to > s.from && s.from < domain)
          .map((s, i) => (
            <span
              key={`${s.tone}-${i}`}
              className={`qb-seg is-${s.tone}`}
              style={vars({ '--x': pct(s.from / domain), '--w': pct((Math.min(s.to, domain) - s.from) / domain) })}
            />
          ))}
      </span>
      {marks
        .filter((m) => m < domain)
        .map((m) => (
          <span key={m} className="qb-tick" style={vars({ '--x': pct(m / domain) })} />
        ))}
      <span className="qb-quota" style={vars({ '--x': pct(1 / domain) })} />
    </span>
  );
}
