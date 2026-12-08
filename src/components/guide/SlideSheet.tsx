import { useState } from 'react';
import { BookOpen, Check, ChevronLeft, ChevronsDown, Copy, ExternalLink, Facebook, List, ToggleRight } from 'lucide-react';
import { EditModeDependentGroup } from '@/components/guide/EditModeDependentGroup';
import { ChoiceOptions } from '@/components/guide/ChoiceOptions';
import { EditModeToggle } from '@/components/guide/EditModeToggle';
import { FlowSteps, NumberedStepRow } from '@/components/guide/FlowSteps';
import { TwoPathBranch } from '@/components/guide/TwoPathBranch';
import { ScreenshotCard, type LightboxState } from '@/components/guide/screenshots';
import { cn } from '@/lib/utils';
import {
  BOOKLET_LINK,
  EDIT_MODE_DEPENDENCY_LABEL,
  GUIDE_ATTRIBUTION,
  type GuideSlide,
} from '@/data/guideDeck';

/** A chapter's opening band: shown at the top of the first sheet of each chapter. */
export type ChapterStart = {
  number: number;
  title: string;
  /** The chapter's smaller headings, each with the first slide filed under it. */
  topics: readonly { id: string; title: string; firstSlideId: string }[];
};

async function copyText(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    // Clipboard API can be blocked (e.g. embedded views); fall back to the
    // selection-based copy, which works inside a user gesture.
    const helper = document.createElement('textarea');
    helper.value = text;
    helper.style.position = 'fixed';
    helper.style.opacity = '0';
    document.body.appendChild(helper);
    helper.select();
    let ok = false;
    try {
      ok = document.execCommand('copy');
    } catch {
      ok = false;
    }
    helper.remove();
    return ok;
  }
}

/**
 * The cover sheet — the guide's home page (REQ-CONTENT-012). It is as wide as
 * every other sheet, fills the first screen on its own with nothing of the next
 * sheet showing (REQ-PRESENTATION-001), and offers a single action, „התחל”,
 * which opens the table of contents (REQ-PRESENTATION-005).
 */
export function CoverSheet({
  slide,
  logoBase,
  onStart,
}: {
  slide: GuideSlide;
  /** import.meta.env.BASE_URL, handed in by the page that owns asset URLs. */
  logoBase: string;
  onStart: () => void;
}) {
  return (
    <div className="gb-cover-frame">
      <div className="gb-cover-credit">
        <p className="gb-cover-district">{GUIDE_ATTRIBUTION.district}</p>
        <p className="gb-cover-site">{GUIDE_ATTRIBUTION.site}</p>
        {/* The owner's page, in one source (REQ-CONTENT-010). */}
        <a
          href={GUIDE_ATTRIBUTION.follow.href}
          target="_blank"
          rel="noopener noreferrer"
          className="gb-follow"
        >
          <Facebook aria-hidden="true" />
          {GUIDE_ATTRIBUTION.follow.label}
        </a>
      </div>

      <div className="gb-cover-main">
        <picture className="gb-cover-logo">
          <source type="image/webp" srcSet={`${logoBase}guide/jerusalem-math-logo.webp`} />
          <img
            src={`${logoBase}guide/jerusalem-math-logo.png`}
            alt="יחידת מתמטיקה — מחוז ירושלים והעיר ירושלים"
            width={512}
            height={512}
          />
        </picture>

        {slide.eyebrow && <p className="gb-cover-eyebrow">{slide.eyebrow}</p>}
        <h1 className="gb-cover-title">{slide.title}</h1>
        {slide.summary && <p className="gb-cover-summary">{slide.summary}</p>}

        <button type="button" onClick={onStart} className="gb-start">
          <List aria-hidden="true" />
          התחל
        </button>
      </div>

      <ChevronsDown aria-hidden="true" className="gb-cover-cue" strokeWidth={2.2} />
    </div>
  );
}

/** Everything a content sheet teaches, in the order the owner authored it. */
export function SlideBody({
  slide,
  onOpenScreenshot,
  onJumpToSlide,
}: {
  slide: GuideSlide;
  onOpenScreenshot: (state: LightboxState) => void;
  onJumpToSlide: (slideId: string) => void;
}) {
  const [copied, setCopied] = useState(false);

  async function copyLink(href: string) {
    // Success feedback only when the copy really happened.
    if (await copyText(href)) {
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    }
  }

  const flow = slide.flow ?? [];
  const hasFlow = flow.length > 0;
  // Only a slide with an explicit, relevant link shows the link row — no generic
  // „פתיחת Moodle" button on concept slides that don't point anywhere specific.
  const link = slide.link;
  // When a flow step already carries the link inline, don't repeat it as a big CTA
  // button — keep only "copy", centered under the step so the row lines up with the
  // flow's centered down-arrow. The inline link is then the one the row copies.
  const inlineFlowLink = flow.find((step) => step.link)?.link;
  const flowHasInlineLink = Boolean(inlineFlowLink);
  const copyHref = link?.href ?? inlineFlowLink?.href;

  const linkRow = copyHref ? (
    <div className={cn('gb-link-row', flowHasInlineLink && 'gb-link-row--center')}>
      {link && !flowHasInlineLink && (
        <a href={link.href} target="_blank" rel="noopener noreferrer" className="gb-cta">
          {link.label}
          <ExternalLink aria-hidden="true" />
        </a>
      )}
      <button
        type="button"
        onClick={() => void copyLink(copyHref)}
        aria-label="העתקת הקישור"
        className="gb-cta"
      >
        {copied ? <Check aria-hidden="true" /> : <Copy aria-hidden="true" />}
        {copied ? 'הקישור הועתק' : 'העתקת הקישור'}
      </button>
    </div>
  ) : null;

  return (
    <div className="gb-body">
      {slide.steps && slide.steps.length > 0 && (
        <section aria-label="שלבי הפעולה">
          <ol className="gb-steps">
            {slide.steps.map((step, index) => (
              <li key={`${slide.id}-${index}`}>
                <NumberedStepRow index={index}>{step}</NumberedStepRow>
              </li>
            ))}
          </ol>
        </section>
      )}

      {slide.points && slide.points.length > 0 && (
        <section aria-label="נקודות חשובות">
          <ul className="gb-points">
            {slide.points.map((point) => (
              <li key={point} className="gb-point">
                <Check aria-hidden="true" />
                <span>{point}</span>
              </li>
            ))}
          </ul>
        </section>
      )}

      {slide.bookletCard && (
        // The booklet is its own site with its own permanent link: the guide
        // opens it in a new tab, never copies or frames it (REQ-SITES-005).
        <a href={BOOKLET_LINK.href} target="_blank" rel="noopener noreferrer" className="gb-booklet-card">
          <BookOpen aria-hidden="true" />
          <span>{BOOKLET_LINK.label}</span>
          <ExternalLink aria-hidden="true" />
        </a>
      )}

      {slide.indexCards && slide.indexCards.length > 0 && (
        // An index slide's cards are navigation: each one opens the slide
        // that teaches that button (REQ-GUIDE-011).
        <section aria-label="הכפתורים הראשיים">
          <ul className="gb-link-grid">
            {slide.indexCards.map((card) => (
              <li key={card.slideId}>
                <button type="button" onClick={() => onJumpToSlide(card.slideId)} className="gb-link-card">
                  <span>{card.label}</span>
                  <ChevronLeft aria-hidden="true" />
                </button>
              </li>
            ))}
          </ul>
        </section>
      )}

      {slide.tip && (
        <aside className="gb-note gb-note--tip">
          <span className="gb-note-label">טיפ:</span>
          {slide.tip}
        </aside>
      )}

      {slide.warning && (
        <aside className="gb-note gb-note--warning">
          <span className="gb-note-label">חשוב:</span>
          {slide.warning}
        </aside>
      )}

      {!hasFlow && linkRow}

      {hasFlow && (
        <section aria-label="רצף הפעולות">
          <FlowSteps
            idPrefix={slide.id}
            slideTitle={slide.title}
            flow={flow}
            onOpenScreenshot={onOpenScreenshot}
            afterFirstStep={linkRow}
            numbered={flow.length > 1}
          />
        </section>
      )}

      {slide.choice && (
        <ChoiceOptions slideTitle={slide.title} choice={slide.choice} onOpenScreenshot={onOpenScreenshot} />
      )}

      {slide.branch && (
        <TwoPathBranch
          idPrefix={slide.id}
          slideTitle={slide.title}
          branch={slide.branch}
          onOpenScreenshot={onOpenScreenshot}
        />
      )}

      {slide.editModeTeachingToggle && <EditModeToggle />}

      {slide.editModeGroup && <EditModeDependentGroup onSelect={onJumpToSlide} />}

      {slide.screenshots && slide.screenshots.length > 0 && (
        <div className="gb-shots">
          {slide.screenshots.map((screenshot) => (
            <ScreenshotCard
              key={screenshot.src}
              screenshot={screenshot}
              slideTitle={slide.title}
              onOpen={onOpenScreenshot}
            />
          ))}
        </div>
      )}
    </div>
  );
}

/**
 * The head of a content sheet: its number, the authored eyebrow, the edit-mode
 * badge, the question and its summary.
 */
export function SheetHead({ slide, number }: { slide: GuideSlide; number: number }) {
  return (
    <header className="gb-head">
      {/* The page number in a circle at the head's far corner, as in the booklet. */}
      <span className="gb-pno" aria-hidden="true">
        {number}
      </span>
      {(slide.eyebrow || slide.requiresEditMode) && (
        <div className="gb-meta">
          {slide.eyebrow && <span>{slide.eyebrow}</span>}
          {slide.requiresEditMode && (
            <span className="gb-badge-edit">
              <ToggleRight aria-hidden="true" />
              {EDIT_MODE_DEPENDENCY_LABEL}
            </span>
          )}
        </div>
      )}
      <h3 className="gb-title">{slide.title}</h3>
      {slide.summary && <p className="gb-summary">{slide.summary}</p>}
    </header>
  );
}

/** The opening band of a chapter: its number, its title and its smaller headings as direct links. */
export function ChapterBand({
  chapter,
  onJumpToSlide,
}: {
  chapter: ChapterStart;
  onJumpToSlide: (slideId: string) => void;
}) {
  return (
    <div className="gb-chapter">
      <span className="gb-chapter-number" aria-hidden="true">
        {chapter.number}
      </span>
      <h2 className="gb-chapter-title">{chapter.title}</h2>
      {chapter.topics.length > 1 && (
        <ul className="gb-chapter-topics">
          {chapter.topics.map((topic) => (
            <li key={topic.id}>
              <button type="button" onClick={() => onJumpToSlide(topic.firstSlideId)} className="gb-topic-link">
                {topic.title}
                <ChevronLeft aria-hidden="true" />
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
