import { useState } from 'react';
import { EDIT_MODE_TOGGLE_COPY } from '@/data/guideDeck';

/**
 * The interactive guide-side edit-mode teaching control (REQ-CONTENT-004,
 * REQ-GUIDE-005). It really toggles, is keyboard- and screen-reader
 * accessible, and is deliberately styled as a guide widget — a dashed
 * practice frame, nothing like the screenshot cards — so it can never be
 * mistaken for a real Moodle screen. The real Moodle evidence stays in the
 * captures beside it. The caption wording is owner-locked in
 * EDIT_MODE_TOGGLE_COPY and pinned by the invariant tests.
 */
export function EditModeToggle() {
  const [on, setOn] = useState(false);

  return (
    <section aria-label="רכיב אינטראקטיבי של המדריך לתרגול מתג העריכה" className="gb-practice">
      <span className="gb-practice-tag">רכיב אינטראקטיבי של המדריך</span>

      <div className="gb-practice-row">
        <button
          type="button"
          role="switch"
          aria-checked={on}
          aria-label="מתג עריכה לתרגול"
          onClick={() => setOn((value) => !value)}
          className="gb-switch"
          data-on={on ? 'true' : 'false'}
        >
          <span className="gb-switch-label">עריכה</span>
          <span aria-hidden="true" className="gb-switch-track">
            <span className="gb-switch-thumb" />
          </span>
        </button>

        <p aria-live="polite" className="gb-practice-copy">
          {on ? EDIT_MODE_TOGGLE_COPY.on : EDIT_MODE_TOGGLE_COPY.off}
        </p>
      </div>
    </section>
  );
}
