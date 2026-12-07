import type { GuideBranch, GuideBranchPath } from '@/data/guideDeck';
import { FlowSteps, NumberedStepRow } from '@/components/guide/FlowSteps';
import { ScreenshotCard, type LightboxState } from '@/components/guide/screenshots';

/**
 * A genuine two-path split (REQ-GUIDE-004): two labeled lanes side by side
 * when the sheet is wide enough, a vertical stack joined by an "או" connector
 * when it is not — never "way A / way B" prose. Each lane renders its own real
 * steps/flow/screens through the same canonical primitives every procedure uses.
 */
function BranchPathCard({
  path,
  index,
  idPrefix,
  slideTitle,
  onOpenScreenshot,
}: {
  path: GuideBranchPath;
  index: 0 | 1;
  idPrefix: string;
  slideTitle: string;
  onOpenScreenshot: (state: LightboxState) => void;
}) {
  return (
    <section aria-label={path.label} className="gb-lane" data-lane={index}>
      {/* The two lanes are alternatives, not steps 1 and 2 — the colour tells
          them apart, so the header carries the label alone. */}
      <h4 className="gb-lane-head">
        <span aria-hidden="true" className="gb-lane-mark" />
        {path.label}
      </h4>

      <div className="gb-lane-body">
        {path.steps && path.steps.length > 0 && (
          <ol className="gb-steps">
            {path.steps.map((step, stepIndex) => (
              <li key={`${idPrefix}-path${index}-step-${stepIndex}`}>
                <NumberedStepRow index={stepIndex} showNumber={path.steps!.length > 1}>
                  {step}
                </NumberedStepRow>
              </li>
            ))}
          </ol>
        )}

        {path.flow && path.flow.length > 0 && (
          <FlowSteps
            idPrefix={`${idPrefix}-path${index}`}
            slideTitle={slideTitle}
            flow={path.flow}
            onOpenScreenshot={onOpenScreenshot}
            numbered={path.flow.length > 1}
          />
        )}

        {path.screenshots?.map((screenshot) => (
          <ScreenshotCard
            key={`${idPrefix}-path${index}-${screenshot.src}`}
            screenshot={screenshot}
            slideTitle={slideTitle}
            onOpen={onOpenScreenshot}
          />
        ))}
      </div>
    </section>
  );
}

export function TwoPathBranch({
  idPrefix,
  slideTitle,
  branch,
  onOpenScreenshot,
}: {
  idPrefix: string;
  slideTitle: string;
  branch: GuideBranch;
  onOpenScreenshot: (state: LightboxState) => void;
}) {
  return (
    <section aria-label="שתי דרכים לאותה מטרה" className="gb-branch">
      <div className="gb-branch-grid">
        <BranchPathCard
          path={branch.paths[0]}
          index={0}
          idPrefix={idPrefix}
          slideTitle={slideTitle}
          onOpenScreenshot={onOpenScreenshot}
        />

        {/* The connector keeps the two lanes visually one decision: a divider
            line through an "או" mark — vertical between the lanes when they sit
            side by side, horizontal between them when they stack. */}
        <div className="gb-branch-or" aria-hidden="true">
          <span className="gb-branch-or-line" />
          <span className="gb-branch-or-word">או</span>
        </div>

        <BranchPathCard
          path={branch.paths[1]}
          index={1}
          idPrefix={idPrefix}
          slideTitle={slideTitle}
          onOpenScreenshot={onOpenScreenshot}
        />
      </div>
    </section>
  );
}
