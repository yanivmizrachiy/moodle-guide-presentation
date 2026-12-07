import { useState, type CSSProperties } from 'react';
import { Expand } from 'lucide-react';
import screenshotSizes from 'virtual:guide-screenshot-sizes';
import type { GuideScreenshot, GuideSlide } from '@/data/guideDeck';
import { getVisibleGuideHotspots } from '@/data/hotspotPolicy';

/** The one thing a failed capture says, in the card and in the lightbox alike. */
const SHOT_FAILED_TEXT = 'הצילום לא נטען. אין מוצג תחליף.';

/** Lightbox request: which capture to show full-size, under which slide title. */
export type LightboxState = {
  screenshot: GuideScreenshot;
  slideTitle: string;
} | null;

export function imageUrl(src: string) {
  return `${import.meta.env.BASE_URL}guide/screenshots/${src}`;
}

/**
 * The deck normalizes every capture to .avif, but a WebP sibling ships for all of them
 * and the audit enforces that. Serving AVIF alone left every screenshot blank on a
 * browser without AVIF support, so offer the WebP as a real fallback.
 */
function screenshotSources(src: string) {
  const webp = src.replace(/\.[^.]+$/, '.webp');
  return { avif: imageUrl(src), webp: imageUrl(webp) };
}

/**
 * The capture's real pixel size, read from the file at build time. The guide is
 * one long document whose captures load lazily; a size on every <img> lets the
 * browser reserve the exact space before the image arrives, so nothing above the
 * reader grows and a deep link stays where it landed.
 */
function intrinsicSize(src: string): { width?: number; height?: number } {
  const name = src.replace(/\.[^.]+$/, '.webp').split('/').pop() ?? '';
  const size = screenshotSizes[name];
  return size ? { width: size[0], height: size[1] } : {};
}

/**
 * Every screenshot a slide can show, in one place. The deck owns it because the
 * deck owns the shapes that can carry a screenshot; this module and both test
 * files re-use that single definition instead of each keeping its own copy,
 * which is how the three drifted apart in the first place.
 */
export { collectSlideScreenshots } from '@/data/guideDeck';

/**
 * A capture is shown WHOLE by default, with the red circle and the arrow on the
 * control: the teacher has to see where on the page that control sits, which a
 * close-up destroys. A use may opt into a close-up with `zoom: true` — only for
 * a control that stands alone on an otherwise empty part of the screen.
 */
function focusHotspot(screenshot: GuideScreenshot) {
  if (screenshot.zoom !== true) return null;
  const hotspots = getVisibleGuideHotspots(screenshot.src, screenshot.hotspotIds);
  return hotspots.length === 1 ? hotspots[0] : null;
}

/**
 * How far to magnify a close-up. Deliberately moderate: the control has to be
 * big enough to read, while the surrounding screen stays visible so the teacher
 * still sees WHERE on the page the control sits.
 */
function focusScale(width: number) {
  return Math.min(3.4, Math.max(1.4, 14 / Math.max(width, 0.5)));
}

/**
 * The red arrow that points at the marked control, drawn in its own untilted,
 * fixed-size box so it never inherits the ellipse's non-uniform scaling. It
 * approaches from whichever side of the capture has room, and its tip stops on
 * the edge of the target instead of covering it.
 */
function HotspotArrow({
  x,
  y,
  width,
  height,
}: {
  x: number;
  y: number;
  width: number;
  height: number;
}) {
  const fromRight = x + width / 2 <= 55;
  const fromBelow = y + height / 2 <= 55;
  const tip = { x: fromRight ? 14 : 118, y: fromBelow ? 14 : 118 };
  const tail = { x: fromRight ? 124 : 8, y: fromBelow ? 124 : 8 };

  const dx = tip.x - tail.x;
  const dy = tip.y - tail.y;
  const len = Math.hypot(dx, dy);
  const ux = dx / len;
  const uy = dy / len;
  const base = { x: tip.x - ux * 34, y: tip.y - uy * 34 };
  const head = [
    `${tip.x},${tip.y}`,
    `${base.x - uy * 15},${base.y + ux * 15}`,
    `${base.x + uy * 15},${base.y - ux * 15}`,
  ].join(' ');

  return (
    <svg
      className="pointer-events-none absolute overflow-visible"
      style={{
        left: `${fromRight ? x + width : x}%`,
        top: `${fromBelow ? y + height : y}%`,
        marginLeft: `-${tip.x}px`,
        marginTop: `-${tip.y}px`,
      }}
      width="132"
      height="132"
      viewBox="0 0 132 132"
    >
      {/* White under-stroke so the arrow stays readable over dark UI too. */}
      <line x1={tail.x} y1={tail.y} x2={base.x} y2={base.y} stroke="#ffffff" strokeWidth="11" strokeLinecap="round" opacity="0.85" pathLength={100} className="guide-mark-draw guide-mark-draw--arrow" />
      <polygon points={head} fill="#ffffff" opacity="0.85" transform="scale(1.18)" transform-origin={`${tip.x} ${tip.y}`} className="guide-mark-head" />
      <line x1={tail.x} y1={tail.y} x2={base.x} y2={base.y} stroke="#dc2626" strokeWidth="6.5" strokeLinecap="round" pathLength={100} className="guide-mark-draw guide-mark-draw--arrow" />
      <polygon points={head} fill="#dc2626" className="guide-mark-head" />
    </svg>
  );
}

/* Red focus is deliberate, not automatic: no hotspotIds means a clean screenshot.
 * A use can request one verified target; the policy helper caps the visible result
 * at one so a page never gets covered in competing red circles. */
function HotspotLayer({
  src,
  only,
  strokeWidth = 2.8,
}: {
  src: string;
  only?: readonly string[];
  strokeWidth?: number;
}) {
  const hotspots = getVisibleGuideHotspots(src, only);
  if (hotspots.length === 0) return null;

  return (
    <span className="pointer-events-none absolute inset-0 z-20" aria-hidden="true">
      {hotspots.map((hotspot) => (
        <HotspotArrow
          key={`${hotspot.id}-arrow`}
          x={hotspot.x}
          y={hotspot.y}
          width={hotspot.width}
          height={hotspot.height}
        />
      ))}
      {hotspots.map((hotspot) => (
        <svg
          key={hotspot.id}
          className="absolute overflow-visible"
          style={{
            left: `${hotspot.x}%`,
            top: `${hotspot.y}%`,
            width: `${hotspot.width}%`,
            height: `${hotspot.height}%`,
          }}
          viewBox="0 0 100 100"
          preserveAspectRatio="none"
        >
          <title>{hotspot.label}</title>
          {/* The hotspot box is measured tight around the real control, so an
              ellipse INSCRIBED in it cuts straight through the ends of the word
              it is meant to point at — the owner could not read „עריכה” inside
              its own circle. An ellipse contains a rectangle only when its
              semi-axes are at least √2 larger than the half-sides, so it is drawn
              circumscribed at 74 (√2·50 ≈ 70.7, plus a little air).
              REQ-GUIDE-002: the mark surrounds the target, never covers it. */}
          <ellipse
            cx="50"
            cy="50"
            rx="74"
            ry="74"
            fill="none"
            stroke="#dc2626"
            strokeWidth={strokeWidth}
            // pathLength normalises the outline to 100 units, so the draw-on works
            // the same whatever shape the hotspot box stretches this ellipse into.
            pathLength={100}
            className="guide-mark-draw"
            strokeLinecap="round"
            vectorEffect="non-scaling-stroke"
            opacity="0.9"
          />
        </svg>
      ))}
    </span>
  );
}

/** Full-size capture with the same honest failure state as the card. */
export function LightboxImage({
  src,
  caption,
  hotspotIds,
}: {
  src: string;
  caption: string;
  hotspotIds?: readonly string[];
}) {
  const [failed, setFailed] = useState(false);

  if (failed) {
    return <span className="gb-shot-failed gb-shot-failed--lightbox">{SHOT_FAILED_TEXT}</span>;
  }

  return (
    <>
      <picture>
        <source type="image/avif" srcSet={screenshotSources(src).avif} />
        <img
          src={screenshotSources(src).webp}
          alt={caption}
          {...intrinsicSize(src)}
          decoding="async"
          onError={() => setFailed(true)}
          className="gb-lightbox-img"
        />
      </picture>
      <HotspotLayer src={src} only={hotspotIds} />
    </>
  );
}

export function ScreenshotCard({
  screenshot,
  slideTitle,
  onOpen,
  hideCaption = false,
  zoomable = false,
}: {
  screenshot: GuideScreenshot;
  slideTitle: string;
  onOpen: (state: LightboxState) => void;
  /** In a flow the step text already labels the screen; skip the caption. */
  hideCaption?: boolean;
  /** A flow step honours a capture that explicitly asks for a close-up. */
  zoomable?: boolean;
}) {
  const [failed, setFailed] = useState(false);
  const focus = zoomable ? focusHotspot(screenshot) : null;
  const sources = screenshotSources(screenshot.src);
  const size = intrinsicSize(screenshot.src);
  // The frame takes the size the painted image WILL have — the sheet's width, the
  // capture's own width, or what fits the screen's height, whichever is least — so
  // an image that has not arrived yet already holds exactly its place.
  const frameStyle: CSSProperties | undefined =
    size.width && size.height
      ? ({
          '--gb-shot-w': `min(100%, ${size.width}px, calc(var(--gb-shot-max-h) * ${(size.width / size.height).toFixed(4)}))`,
        } as CSSProperties)
      : undefined;

  // Lazy: the whole guide is one document, so only the captures near the reader
  // load, and the real size on the <img> keeps the page still while they do.
  // No 3D tilt and no resting transform: every card of the guide is in the
  // document at once, and a 3D transform on each would hold a GPU layer per
  // capture and soften its pixels (REQ-GUIDE-013). The hover lift is 2D CSS.
  const image = (
    <picture>
      <source type="image/avif" srcSet={sources.avif} />
      <img
        src={sources.webp}
        alt={screenshot.caption}
        {...intrinsicSize(screenshot.src)}
        loading="lazy"
        decoding="async"
        onError={() => setFailed(true)}
        className={focus ? 'gb-shot-img gb-shot-img--zoom' : 'gb-shot-img'}
      />
    </picture>
  );

  return (
    <div className="gb-shot">
      <button
        type="button"
        disabled={failed}
        aria-label={
          failed
            ? `הצילום לא נטען: ${screenshot.caption}`
            : `פתיחת הצילום בגודל מלא: ${screenshot.caption}`
        }
        onClick={() => {
          if (failed) return;
          onOpen({ screenshot, slideTitle });
        }}
        className="gb-shot-button"
      >
        {failed ? (
          <span className="gb-shot-failed">{SHOT_FAILED_TEXT}</span>
        ) : focus ? (
          // Close-up: the image is magnified and shifted so the marked control
          // sits in the middle of a short frame. The translate percentages are of
          // the image's own box, so this needs no pixel measurements and stays
          // correct at any sheet width.
          <span className="gb-shot-zoom-frame">
            <span
              className="gb-shot-zoom-inner"
              style={{
                width: `${focusScale(focus.width) * 100}%`,
                transform: `translate(-${focus.x + focus.width / 2}%, -${focus.y + focus.height / 2}%)`,
              }}
            >
              {image}
              <HotspotLayer src={screenshot.src} only={screenshot.hotspotIds} strokeWidth={4.2} />
            </span>
          </span>
        ) : (
          // The frame hugs the painted image, so hotspot percentages land on the
          // real control (a full-width box letterboxed the image and drifted them).
          <span className={frameStyle ? 'gb-shot-frame gb-shot-frame--sized' : 'gb-shot-frame'} style={frameStyle}>
            {image}
            <HotspotLayer src={screenshot.src} only={screenshot.hotspotIds} />
          </span>
        )}

        {(!hideCaption || !failed) && (
          <span className="gb-shot-bar">
            {!hideCaption && <span className="gb-shot-caption">{screenshot.caption}</span>}
            {!failed && (
              <span className="gb-shot-hint">
                <Expand aria-hidden="true" />
                לחצו להגדלה
              </span>
            )}
          </span>
        )}
      </button>
    </div>
  );
}

