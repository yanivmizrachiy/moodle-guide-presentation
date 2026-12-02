import type { ReactNode } from 'react';
import { ChevronsDown } from 'lucide-react';
import type { GuideFlowStep } from '@/data/guideDeck';
import { ScreenshotCard, type LightboxState } from '@/components/guide/screenshots';
import { cn } from '@/lib/utils';

/**
 * One numbered action row — the shared visual for a step, used by both the
 * plain steps list and the vertical flow (and, through the flow, by branch
 * paths). One canonical implementation keeps every procedure looking alike
 * (REQ-GUIDE-001/003).
 */
export function NumberedStepRow({
  index,
  children,
  centered = false,
  showNumber = true,
}: {
  index: number;
  children: ReactNode;
  /** Center the badge+text under the flow's down-arrows (REQ-GUIDE-003). */
  centered?: boolean;
  /** A single-step lane is not a sequence, so it carries no „1” badge. */
  showNumber?: boolean;
}) {
  return (
    <div className={cn('gb-step', centered && 'gb-step--centered')}>
      {showNumber && <span className="gb-step-number">{index + 1}</span>}
      <span className="gb-step-text">{children}</span>
    </div>
  );
}

/**
 * The vertical click-by-click procedure: numbered action, its real screen
 * below it, and the double down-arrow to the next action (REQ-GUIDE-003).
 * Pure data in, so a two-path branch can render one FlowSteps per path.
 */
export function FlowSteps({
  idPrefix,
  slideTitle,
  flow,
  onOpenScreenshot,
  afterFirstStep,
  numbered = true,
}: {
  idPrefix: string;
  slideTitle: string;
  flow: readonly GuideFlowStep[];
  onOpenScreenshot: (state: LightboxState) => void;
  /** Rendered right after step 1 — the slide's link row lives there today. */
  afterFirstStep?: ReactNode;
  /** A lane with a single action is not a numbered sequence. */
  numbered?: boolean;
}) {
  return (
    <ol className="gb-flow">
      {flow.map((step, index) => (
        <li key={`${idPrefix}-flow-${index}`} className="gb-flow-item">
          {index > 0 && <ChevronsDown aria-hidden="true" className="gb-flow-arrow" strokeWidth={2.6} />}
          {/* Every step of a flow sits centred under the same down-arrow, so the
              numbered sentences line up with it whether or not the step also
              shows a screenshot below. */}
          <NumberedStepRow index={index} centered showNumber={numbered}>
            {step.text}
            {step.link && (
              <>
                {' '}
                <a
                  href={step.link.href}
                  target="_blank"
                  rel="noopener noreferrer"
                  // This link lives INSIDE the step sentence, so it must stay text.
                  // The glass CTA styling is for standalone action buttons; applied
                  // here it turned the phrase into a pill that shattered into two
                  // half-pills as soon as the sentence wrapped on a phone.
                  data-inline-link="true"
                  className="gb-inline-link"
                >
                  {step.link.label}
                </a>
              </>
            )}
          </NumberedStepRow>
          {index === 0 && afterFirstStep}
          {step.screenshot && (
            <ScreenshotCard
              screenshot={step.screenshot}
              slideTitle={slideTitle}
              onOpen={onOpenScreenshot}
              zoomable
              hideCaption
            />
          )}
        </li>
      ))}
    </ol>
  );
}
