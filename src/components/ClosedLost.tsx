'use client';

import { useState } from 'react';
import { LOST_REASONS } from '@/lib/calc';
import type { LostDeal } from '@/lib/queries';
import { dayInZone } from '@/lib/rollover';

const fmtDay = (iso: string, timeZone: string) => {
  const [y, m, d] = dayInZone(iso, timeZone).split('-').map(Number);
  return new Date(y, m - 1, d).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
};

const reasonLabel = (key: string | null) => (key ? (LOST_REASONS.find((r) => r.key === key)?.label ?? key) : 'No reason given');

/**
 * Deals marked lost, newest first, with why. Marked by mistake, or the buyer
 * came back: Reopen puts the quote back on the open list. A deal lost as
 * Other can say what happened after the fact.
 */
export default function ClosedLost({
  deals,
  timeZone,
  onReopen,
  onNote,
}: {
  deals: LostDeal[];
  timeZone: string;
  onReopen?: (id: string) => Promise<{ error?: string }>;
  onNote?: (id: string, note: string) => Promise<{ error?: string }>;
}) {
  const [busy, setBusy] = useState<string | null>(null);
  const [editing, setEditing] = useState<string | null>(null);
  const [text, setText] = useState('');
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
    else setEditing(null);
  }

  return (
    <section className="cl" aria-labelledby="cl-h">
      <header className="cw-head">
        <h2 id="cl-h" className="cd-h">
          Closed lost
        </h2>
        <span className="cl-count">{deals.length === 1 ? '1 deal' : `${deals.length} deals`}</span>
      </header>
      {error && <p className="after is-error">{error}</p>}
      {deals.length === 0 ? (
        <p className="cl-empty">Deals you mark lost land here, with why, so you can find them again.</p>
      ) : (
        <ul className="cl-list">
          {deals.map((d) => (
            <li key={d.id} className="cl-row">
              <div className="cl-main">
                <span className="cl-name">{d.name || 'Unnamed quote'}</span>
                <span className="cl-meta">
                  {d.closedAt ? fmtDay(d.closedAt, timeZone) : ''} · {reasonLabel(d.reason)}
                </span>
                {editing === d.id ? (
                  <form
                    className="lose-other"
                    onSubmit={(e) => {
                      e.preventDefault();
                      if (onNote) void run(d.id, () => onNote(d.id, text));
                    }}
                  >
                    <input
                      className="lose-note"
                      maxLength={280}
                      autoFocus
                      value={text}
                      aria-label={`What happened with ${d.name || 'this quote'}`}
                      placeholder="What happened?"
                      onChange={(e) => setText(e.target.value)}
                      onKeyDown={(e) => e.key === 'Escape' && setEditing(null)}
                    />
                    <button type="submit" className="pipe-act" disabled={busy === d.id}>
                      Save
                    </button>
                    <button type="button" className="btn-text" onClick={() => setEditing(null)}>
                      Cancel
                    </button>
                  </form>
                ) : (
                  d.note && <span className="cl-note">{d.note}</span>
                )}
              </div>
              <span className="pipe-acts">
                {d.reason === 'other' && onNote && editing !== d.id && (
                  <button
                    type="button"
                    className="pipe-act"
                    onClick={() => {
                      setText(d.note ?? '');
                      setEditing(d.id);
                    }}
                  >
                    {d.note ? 'Edit note' : 'Add note'}
                  </button>
                )}
                {onReopen && (
                  <button type="button" className="pipe-act" disabled={busy === d.id} onClick={() => void run(d.id, () => onReopen(d.id))}>
                    Reopen
                  </button>
                )}
              </span>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
