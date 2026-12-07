import type { GuideChoice, GuideChoiceOption } from '@/data/guideDeck';
import { ScreenshotCard, type LightboxState } from '@/components/guide/screenshots';

/**
 * A screen whose teacher has to pick one of three or more real options
 * (REQ-GUIDE-012). Each option gets its own block: its name exactly as the
 * screen writes it, one short sentence on what choosing it gives, and the SAME
 * whole screen with the red focus on that option alone.
 *
 * This is what replaces one circle drawn around several options at once: the
 * teacher sees, option by option, which card is meant and what it does.
 */
function ChoiceOptionCard({
  option,
  slideTitle,
  onOpenScreenshot,
}: {
  option: GuideChoiceOption;
  slideTitle: string;
  onOpenScreenshot: (state: LightboxState) => void;
}) {
  return (
    <section aria-label={option.label} className="gb-lane gb-option">
      {/* The options are alternatives, not steps 1-2-3, so the header carries
          the option's own name and no step number (as in a two-path branch). */}
      <h4 className="gb-lane-head">
        <span aria-hidden="true" className="gb-lane-mark" />
        {option.label}
      </h4>

      <div className="gb-lane-body">
        <p className="gb-option-meaning">{option.meaning}</p>
        {/* The sentence above already labels the screen, so the caption is
            hidden here exactly as it is inside a flow step. */}
        <ScreenshotCard
          screenshot={option.screenshot}
          slideTitle={slideTitle}
          onOpen={onOpenScreenshot}
          hideCaption
        />
      </div>
    </section>
  );
}

export function ChoiceOptions({
  slideTitle,
  choice,
  onOpenScreenshot,
}: {
  slideTitle: string;
  choice: GuideChoice;
  onOpenScreenshot: (state: LightboxState) => void;
}) {
  if (choice.options.length === 0) return null;

  return (
    <section aria-label="האפשרויות שעל המסך" className="gb-choice">
      {choice.options.map((option) => (
        <ChoiceOptionCard
          key={option.label}
          option={option}
          slideTitle={slideTitle}
          onOpenScreenshot={onOpenScreenshot}
        />
      ))}
    </section>
  );
}
