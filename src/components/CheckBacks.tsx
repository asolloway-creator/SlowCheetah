'use client';

import { useState } from 'react';
import { LOST_REASONS } from '@/lib/calc';
import type { LostDeal } from '@/lib/queries';

const day = (iso: string) => {
  const [y, m, d] = iso.slice(0, 10).split('-').map(Number);
  return new Date(y, m - 1, d).toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
};

/**
 * Deals lost to timing or no decision whose check-back day has come. Each is
 * a move: bring it back to the open list, or let it stay lost.
 */
export default function CheckBacks({
  deals,
  onReopen,
  onDismiss,
}: {
  deals: LostDeal[];
  onReopen?: (ids: string[]) => Promise<{ error?: string }>;
  onDismiss?: (id: string) => Promise<{ error?: string }>;
}) {
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  async function run(id: string, act: () => Promise<{ error?: string }>) {
    setBusy(id);
    setError(null);
    let res: { error?: string };
    try {
      res = await act();
    } catch {
      res = { error: 'Could not reach the server. Check your connection and try again.' };
    }
    setBusy(null);
    if (res.error) setError(res.error);
  }
  if (!deals.length) return null;
  return (
    <>
      {deals.map((d) => (
        <li key={`cb:${d.id}`} className="ny-row is-checkback">
          <div className="ny-main">
            <p className="ny-name">
              {d.name.trim() || 'Unnamed quote'}
              <span className="ph-flag is-checkback">Check back</span>
            </p>
            <p className="ny-why">
              Lost to {LOST_REASONS.find((r) => r.key === d.reason)?.label.toLowerCase() ?? 'timing'} on {day(d.closedAt)}. You said to look again today.
            </p>
            {error && <p className="ny-why is-error">{error}</p>}
          </div>
          <span className="pipe-acts">
            {onReopen && (
              <button type="button" className="pipe-act is-won" disabled={busy === d.id} onClick={() => void run(d.id, () => onReopen([d.id]))}>
                Reopen
              </button>
            )}
            {onDismiss && (
              <button type="button" className="pipe-act is-quiet" disabled={busy === d.id} onClick={() => void run(d.id, () => onDismiss(d.id))}>
                Not now
              </button>
            )}
          </span>
        </li>
      ))}
    </>
  );
}
