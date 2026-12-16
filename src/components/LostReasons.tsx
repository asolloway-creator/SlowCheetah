'use client';

import { useState } from 'react';
import { LOST_REASONS, type LostReason } from '@/lib/calc';

/**
 * "Lost. Why?": the five reasons, and for Other a line to say what it was.
 * The note is optional; Other without one is still a reason.
 */
export default function LostReasons({
  busy = false,
  onPick,
  onCancel,
}: {
  busy?: boolean;
  onPick: (reason: LostReason | null, note: string | null) => void;
  onCancel: () => void;
}) {
  const [other, setOther] = useState(false);
  const [note, setNote] = useState('');
  if (other) {
    return (
      <form
        className="lose-other"
        onSubmit={(e) => {
          e.preventDefault();
          onPick('other', note.trim() || null);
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
          onClick={() => (l.key === 'other' ? setOther(true) : onPick(l.key, null))}
        >
          {l.label}
        </button>
      ))}
      <button type="button" className="pipe-act is-quiet" disabled={busy} onClick={() => onPick(null, null)}>
        No reason
      </button>
      <button type="button" className="btn-text" onClick={onCancel}>
        Cancel
      </button>
    </div>
  );
}
