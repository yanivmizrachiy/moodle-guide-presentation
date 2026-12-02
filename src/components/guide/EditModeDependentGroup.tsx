import { ChevronLeft, ToggleRight } from 'lucide-react';
import { EDIT_MODE_DEPENDENCY_LABEL, EDIT_MODE_DEPENDENT_ACTIONS } from '@/data/guideDeck';

/**
 * The emphasized visual group of operations that work only while edit mode
 * is on (REQ-CONTENT-004). The list is derived from the published slides
 * flagged requiresEditMode, so the visible grouping is always in sync with
 * the machine signal (REQ-GUIDE-005) — it is never a hand-written copy.
 *
 * Each entry is a real button: pressing it opens that operation's own slide,
 * so the group works as the chapter's index instead of a static list. What a
 * row says is the action's own name, authored on that slide (`actionLabel`),
 * never a label assembled here out of the slide's question title.
 */
export function EditModeDependentGroup({ onSelect }: { onSelect: (slideId: string) => void }) {
  if (EDIT_MODE_DEPENDENT_ACTIONS.length === 0) return null;

  return (
    <section aria-label={`פעולות שאפשר לבצע ${EDIT_MODE_DEPENDENCY_LABEL}`} className="gb-dependent">
      <p className="gb-dependent-head">
        <ToggleRight aria-hidden="true" />
        {EDIT_MODE_DEPENDENCY_LABEL}
      </p>
      <ul className="gb-link-grid">
        {EDIT_MODE_DEPENDENT_ACTIONS.map((action) => (
          <li key={action.slideId}>
            <button type="button" onClick={() => onSelect(action.slideId)} className="gb-link-card">
              <span>{action.label}</span>
              <ChevronLeft aria-hidden="true" />
            </button>
          </li>
        ))}
      </ul>
    </section>
  );
}
