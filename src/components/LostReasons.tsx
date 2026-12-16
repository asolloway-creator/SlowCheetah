'use client';

import { useState } from 'react';
import { LOST_REASONS, type LostReason } from '@/lib/calc';

const WHEN_REASONS: LostReason[] = ['timing', 'no_decision'];
const plusDays = (n: number) => {
  const d = new Date();
  d.setDate(d.getDate() + n);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};

/**
 * "Lost. Why?": the five reasons. Other asks what it was (optional). Timing
 * and No decision ask when to look at it again, since those are about when,
 * not whether; the deal comes back to Needs you that day.
 */
export default function LostReasons({
  busy = false,
  onPick,
  onCancel,
}: {
  busy?: boolean;
  onPick: (reason: LostReason | null, note: string | null, checkBackOn: string | null) => void;
  onCancel: () => void;
}) {
  const [other, setOther] = useState(false);
  const [when, setWhen] = useState<LostReason | null>(null);
  const [date, setDate] = useState('');
  const [note, setNote] = useState('');
  if (when) {
    const pick = (d: string | null) => onPick(when, null, d);
    return (
      <div className="lose-acts">
        <span className="lose-q">Check back on?</span>
        {[30, 60, 90].map((n) => (
          <button key={n} type="button" className="pipe-act" disabled={busy} onClick={() => pick(plusDays(n))}>
            {n} days
          </button>
        ))}
        <input className="lose-note lose-date" type="date" aria-label="Check back on" min={plusDays(1)} value={date} onChange={(e) => setDate(e.target.value)} />
        <button type="button" className="pipe-act" disabled={busy || !date} onClick={() => pick(date)}>
          Set
        </button>
        <button type="button" className="pipe-act is-quiet" disabled={busy} onClick={() => pick(null)}>
          No reminder
        </button>
        <button type="button" className="btn-text" onClick={() => setWhen(null)}>
          Back
        </button>
      </div>
    );
  }
  if (other) {
    return (
      <form
        className="lose-other"
        onSubmit={(e) => {
          e.preventDefault();
          onPick('other', note.trim() || null, null);
        }}
      >
        <label className="lose-q" htmlFor="lost-note">
          What happened?
        </label>
        <input
          id="lost-note"
          className="lose-note"
          maxLength={280}
          autoFocus
          value={note}
          placeholder="Optional, like went with their current vendor"
          onChange={(e) => setNote(e.target.value)}
          onKeyDown={(e) => e.key === 'Escape' && setOther(false)}
        />
        <button type="submit" className="pipe-act" disabled={busy}>
          Mark lost
        </button>
        <button type="button" className="btn-text" onClick={() => setOther(false)}>
          Back
        </button>
      </form>
    );
  }
  return (
    <div className="lose-acts">
      <span className="lose-q">Lost. Why?</span>
      {LOST_REASONS.map((l) => (
        <button
          key={l.key}
          type="button"
          className="pipe-act"
          disabled={busy}
          onClick={() => (l.key === 'other' ? setOther(true) : WHEN_REASONS.includes(l.key) ? setWhen(l.key) : onPick(l.key, null, null))}
        >
          {l.label}
        </button>
      ))}
      <button type="button" className="pipe-act is-quiet" disabled={busy} onClick={() => onPick(null, null, null)}>
        No reason
      </button>
      <button type="button" className="btn-text" onClick={onCancel}>
        Cancel
      </button>
    </div>
  );
}
